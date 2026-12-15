"use server";

import { orgForProgram } from "@/lib/programs/brand";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getProgramBySlug } from "@/lib/programs";
import { sendSignInEmail } from "@/lib/email";
import { isPrivilegedEmail, isStaffEmail } from "@/lib/auth/admins";
import { getLinkOrigin } from "@/lib/link-origin";
import { captureMarketingConsent, type MarketingConsentInput } from "@/lib/marketing-consent";
import { CAPTCHA_FAILED_ERROR, isCaptchaEnforced, verifyCaptchaToken } from "@/lib/auth/hcaptcha";

// Result shape for join attempts:
//   ok        — magic-link email sent (Resend path when LOGIN_VIA_RESEND
//               is on, otherwise Supabase OTP server-side). Show the
//               generic "check your inbox" page.
//   rejected  — allowlist check failed. No magic link minted, no email
//               sent. The CLIENT should still show the same generic
//               "check your inbox" message to avoid revealing which
//               addresses are on the list (no enumeration).
//   error     — unexpected failure (DB error, rate-limit, etc). Surface
//               to user with a readable message.
export type JoinResult =
  | { ok: true }
  | { ok: false; rejected: true }
  | { ok: false; error: string };

type JoinInput = {
  email: string;
  programSlug: string;
  trackSlug: string | null;
  /** hCaptcha token; verified here on the Resend path, by Supabase on the OTP path. */
  captchaToken?: string;
  /** Ignored. Still accepted so cached clients that send it keep working. */
  origin?: string;
  /** The unticked marketing checkbox. Signing up alone is never consent. */
  marketing?: Omit<MarketingConsentInput, "source">;
};

export async function sendJoinLink(input: JoinInput): Promise<JoinResult> {
  const result = await sendJoinLinkImpl(input);
  // Record consent only for an allowed signup, so a rejected address is never stored.
  if (result.ok && input.marketing?.consent) {
    await captureMarketingConsent({
      email: input.email,
      programSlug: input.programSlug,
      role: "learner",
      source: { type: "signup", table: "join_form", ref: input.email.trim().toLowerCase() },
      marketing: { ...input.marketing, source: "join_form" },
    });
  }
  return result;
}

async function sendJoinLinkImpl({
  email,
  programSlug,
  trackSlug,
  captchaToken,
}: JoinInput): Promise<JoinResult> {
  // Resend is the default path; it mints links via the admin API, which
  // Supabase's CAPTCHA check skips, so verify the token ourselves first. The
  // token is single-use, so a Resend failure later must not fall back to the
  // Supabase OTP path. Dark (no-op) when the keys are unset.
  const usesResend = process.env.LOGIN_VIA_RESEND !== "false" && !!process.env.RESEND_API_KEY;
  const captchaVerifiedHere = usesResend && isCaptchaEnforced();
  if (captchaVerifiedHere && !(await verifyCaptchaToken(captchaToken))) {
    return { ok: false, error: CAPTCHA_FAILED_ERROR };
  }

  const origin = await getLinkOrigin();
  const program = getProgramBySlug(programSlug);
  const normalized = email.trim().toLowerCase();

  // Allowlist gate (per-track). If the target track has any rows in
  // `allowed_signup_emails`, signups are restricted to those addresses.
  // If the track's list is empty, anyone can sign up.
  //
  // Joins without a `?track=` query param (ATG-style auto-enroll into
  // every program track) skip the gate — there's no specific track to
  // check, and a program-wide check would gate every track based on the
  // most restrictive one. Admins should distribute per-track invite
  // links (`/join/<program>?track=<slug>`) when they want gating.
  //
  // Perf: the two queries (overall count + targeted lookup) are fired
  // in parallel via Promise.all. Previously they ran sequentially,
  // which on a Portugal→US-Supabase request stacked two ~250-300ms
  // round-trips before the user saw any feedback. One RTT now.
  if (trackSlug) {
    // Archived check: block new enrollments into archived courses.
    const svcCheck = createServiceClient();
    const { data: programRow } = await svcCheck
      .from("programs")
      .select("id")
      .eq("slug", programSlug)
      .maybeSingle<{ id: string }>();
    if (programRow) {
      const { data: archivedRow } = await svcCheck
        .from("track_overrides")
        .select("archived_at")
        .eq("program_id", programRow.id)
        .eq("track_slug", trackSlug)
        .maybeSingle<{ archived_at: string | null }>();
      if (archivedRow?.archived_at) {
        return { ok: false, error: "This course is no longer accepting new students." };
      }
    }

    const svcAllow = createServiceClient();
    const [{ count: allowlistSize, error: countErr }, { data: allowed, error: lookupErr }] = await Promise.all([
      svcAllow
        .from("allowed_signup_emails")
        .select("email", { count: "exact", head: true })
        .eq("track_slug", trackSlug),
      svcAllow
        .from("allowed_signup_emails")
        .select("email")
        .eq("track_slug", trackSlug)
        .eq("email", normalized)
        .maybeSingle(),
    ]);
    if (countErr || lookupErr) {
      console.error("[join] allowlist gate failed:", countErr ?? lookupErr);
      return { ok: false, error: "Couldn't verify your email. Please try again." };
    }
    if ((allowlistSize ?? 0) > 0 && !allowed && !isPrivilegedEmail(normalized) && !isStaffEmail(normalized)) {
      console.warn("[join] blocked unallowlisted signup", {
        email: normalized,
        programSlug,
        trackSlug,
      });
      return { ok: false, rejected: true };
    }
  }

  // Allowlist passed. Now send the magic link.
  //
  // Resend is the default now that mail.bccacademy.io is verified (same env
  // flag as the apex login). Only when it's explicitly disabled, or there's no
  // Resend key, do we run signInWithOtp SERVER-SIDE here instead. From an EU
  // user that saves one Portugal→Supabase round-trip (now Portugal→
  // Vercel→Supabase server-to-server, which is one round-trip total
  // instead of two stacked).
  if (!usesResend) {
    const callbackParams = new URLSearchParams({ join: programSlug });
    if (trackSlug) callbackParams.set("track", trackSlug);
    const callbackUrl = `${origin}/auth/callback?${callbackParams}`;
    const anon = await createClient();
    const { error: otpErr } = await anon.auth.signInWithOtp({
      email: normalized,
      options: { emailRedirectTo: callbackUrl, captchaToken },
    });
    if (otpErr) {
      // Rate-limit and config errors land here; surface the message but
      // never leak whether the email is on the allowlist (the gate
      // already passed by the time we got here, so there's nothing to
      // hide except real config problems).
      console.error("[join] signInWithOtp failed:", otpErr);
      const rateLimited = /security purposes|only request this after/i.test(
        otpErr.message ?? "",
      );
      return {
        ok: false,
        error: rateLimited
          ? "We just sent a sign-in link to this email. Check your inbox — and your spam folder. Try again in a minute if it doesn't arrive."
          : otpErr.message || "Couldn't send the link. Please try again.",
      };
    }
    return { ok: true };
  }

  const callbackParams = new URLSearchParams({ join: programSlug });
  if (trackSlug) callbackParams.set("track", trackSlug);
  const redirectTo = `${origin}/auth/callback?${callbackParams}`;

  // Resend path. LOGIN_VIA_RESEND=true → mint via admin generateLink and
  // deliver through Resend with the BCC-branded template. If either step
  // fails we fall through to the server-side OTP path below so a single
  // bad config doesn't block everyone.
  const svc = createServiceClient();
  const { data, error } = await svc.auth.admin.generateLink({
    type: "magiclink",
    email: normalized,
    options: { redirectTo },
  });

  if (!error && data?.properties?.hashed_token) {
    // Build a direct callback URL with token_hash in the query string.
    // Using action_link instead would redirect through Supabase's server,
    // which sends the session back as a #hash fragment — unreadable server-side.
    const callbackUrl = new URL(redirectTo);
    callbackUrl.searchParams.set("token_hash", data.properties.hashed_token);
    callbackUrl.searchParams.set("type", "magiclink");
    try {
      await sendSignInEmail({
        to: normalized,
        magicLink: callbackUrl.toString(),
        programName: program.name,
        org: await orgForProgram(svc, { slug: program.slug }),
      });
      return { ok: true };
    } catch (emailErr) {
      console.error("[join] sendSignInEmail failed:", emailErr);
    }
  } else {
    console.error("[join] generateLink failed:", error);
  }
  // Spent token: Supabase would reject it, so ask for a retry (fresh challenge).
  if (captchaVerifiedHere) {
    return { ok: false, error: "Couldn't send the link. Please try again." };
  }

  // Fallback: server-side signInWithOtp. Same end-user experience —
  // Supabase sends the magic link, the auth callback handles the rest.
  const anon = await createClient();
  const { error: otpErr } = await anon.auth.signInWithOtp({
    email: normalized,
    options: {
      emailRedirectTo: `${origin}/auth/callback?join=${programSlug}${trackSlug ? `&track=${trackSlug}` : ""}`,
      captchaToken,
    },
  });
  if (otpErr) {
    console.error("[join] OTP fallback failed:", otpErr);
    const rateLimited = /security purposes|only request this after/i.test(
      otpErr.message ?? "",
    );
    return {
      ok: false,
      error: rateLimited
        ? "We just sent a sign-in link to this email. Check your inbox — and your spam folder. Try again in a minute if it doesn't arrive."
        : otpErr.message || "Couldn't send the link. Please try again.",
    };
  }
  return { ok: true };
}
