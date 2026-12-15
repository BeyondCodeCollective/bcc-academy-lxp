"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { captureContact } from "@/lib/contacts";
import { captureMarketingConsent, type MarketingConsentInput } from "@/lib/marketing-consent";
import { rateLimit } from "@/lib/rate-limit";
import { sendEventRegistrationEmail, sendEventWaitlistEmail } from "@/lib/email";
import { linkEventHistory } from "@/lib/events-bridge";
import { currentProgramIdOrNull, dateTbcIds, getEventBySlug } from "@/lib/events-server";
import { emptyAttendee, type AttendeeInput } from "@/lib/events";
import { parseAttendees } from "@/lib/events-register";
import { getLinkOrigin } from "@/lib/link-origin";
import { isPrivilegedEmail, isStaffEmail } from "@/lib/auth/admins";
import { CAPTCHA_FAILED_ERROR, isCaptchaEnforced, verifyCaptchaToken } from "@/lib/auth/hcaptcha";

// Event registration for the BCC front door (learn.wearebcc.org), step one of two:
// the registrant (name, email, date of birth) and guests (name and date of birth),
// up to the event's attendee limit. The optional questions are step two, saved onto
// this same registration by quick-details-actions.ts. Attendee validation is shared with
// the full form (lib/events-register.ts); seats and waitlisting are the same
// database step. It finds or creates the learner account, records
// the registration under the event's own program, and sends ONE email that is
// both the confirmation and the sign-in (button plus typeable code).
//
// Security model. This action never issues a session. Anyone can type any email
// into the form, so a session here would let a stranger sign in as an existing
// learner, or squat a brand-new account before its owner arrives. Proof of the
// inbox is the emailed link or code, redeemed through the normal sign-in path
// (/auth/confirm or verifyLoginCode). The one exception is a browser that is
// already signed in as that same email: nothing new is granted.
//
// Enumeration. The response is identical whether the email had an account,
// already had a registration, or was brand new. The only differences are in
// the inbox of the person who owns the address.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_MAX = 80;

export type QuickRegisterResult =
  | { ok: true; waitlisted: boolean; email: string; alreadySignedIn: boolean; attendees: string[]; next: string; detailsTokens: string[] }
  | { ok: false; error: string };

type Placed = {
  outcome: "confirmed" | "waitlisted" | "full" | "not_found";
  seats_open: number | null;
  first_name: string | null;
  last_name: string | null;
  ticket_code: string | null;
  cancel_token: string | null;
};

export async function quickRegisterForEvent(input: {
  eventSlug: string;
  firstName: string;
  lastName: string;
  email: string;
  /** The registrant's date of birth. */
  registrant?: Partial<AttendeeInput>;
  /** People registered alongside (name and date of birth), up to the event's limit minus the registrant. */
  guests?: Partial<AttendeeInput>[];
  /** Honeypot: a real visitor never sees or fills this field. */
  website?: string;
  captchaToken?: string;
  /** The unticked marketing checkbox. Age comes from the registrant's date of birth, not from here. */
  marketing?: Omit<MarketingConsentInput, "source" | "dateOfBirth">;
}): Promise<QuickRegisterResult> {
  const firstName = String(input.firstName ?? "").trim().slice(0, NAME_MAX);
  const lastName = String(input.lastName ?? "").trim().slice(0, NAME_MAX);
  const email = String(input.email ?? "").trim().toLowerCase();

  // Bots fill every field. Pretend it worked, write nothing, send nothing.
  if (input.website) return { ok: true, waitlisted: false, email, alreadySignedIn: false, attendees: [], next: "/dashboard", detailsTokens: [] };

  if (!firstName || !lastName) return { ok: false, error: "Enter your first and last name." };
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, error: "Enter a valid email address." };

  const hdrs = await headers();
  const ip = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || hdrs.get("x-real-ip") || "unknown";
  // Two limits: per network (scripted sign-ups) and per address (mail-bombing
  // one inbox with confirmation and sign-in emails).
  if (!rateLimit({ key: ip, scope: "event-quick-register", max: 10, windowMs: 10 * 60_000 }).ok) {
    return { ok: false, error: "Too many registrations from this network. Try again in a few minutes." };
  }
  if (!rateLimit({ key: email, scope: "event-quick-register-email", max: 3, windowMs: 60 * 60_000 }).ok) {
    return { ok: false, error: "We already emailed that address a few times. Check your inbox and spam folder." };
  }
  if (isCaptchaEnforced() && !(await verifyCaptchaToken(input.captchaToken))) {
    return { ok: false, error: CAPTCHA_FAILED_ERROR };
  }

  const event = await getEventBySlug(input.eventSlug, await currentProgramIdOrNull());
  if (!event) return { ok: false, error: "This event could not be found." };
  if (event.status !== "open") return { ok: false, error: "Registration for this event is closed." };

  const parsed = parseAttendees(
    [{ ...emptyAttendee(), ...input.registrant, first_name: firstName, last_name: lastName }, ...(input.guests ?? []).map((g) => ({ ...emptyAttendee(), ...g }))],
    event.max_attendees_per_registration,
  );
  if (!parsed.ok) return parsed;
  const attendeeRows = parsed.attendees;
  const next = `/events/${event.slug}`;

  const svc = createServiceClient();

  // Same address already registered for this event: no second row, no second
  // seat. Re-send the original confirmation so the visitor still gets what they
  // came for, and answer exactly as for a first registration.
  const { data: existingReg } = await svc
    .from("event_registrations")
    .select("id, event_attendees(first_name, last_name, ticket_code, cancel_token, status)")
    .eq("event_id", event.id)
    .eq("parent_email", email)
    .neq("status", "canceled")
    .limit(1)
    .maybeSingle<{ id: string; event_attendees: { first_name: string; last_name: string; ticket_code: string; cancel_token: string; status: string }[] }>();

  let waitlisted = false;
  let tickets: { first_name: string; last_name: string; ticket_code: string; cancel_token: string }[] = [];
  // One secret per person, handed only to the browser that just registered them. Step two
  // proves it owns the registration with these, since no session exists yet.
  let detailsTokens: string[] = [];

  if (existingReg) {
    const att = existingReg.event_attendees ?? [];
    waitlisted = att.length > 0 && att.every((a) => a.status === "waitlisted");
    tickets = att.filter((a) => a.status !== "canceled");
    // An existing registration belongs to whoever owns the inbox, not to whoever typed the
    // address. Hand back look-alike tokens so the answer is the same and nothing matches.
    detailsTokens = tickets.map(() => crypto.randomUUID());
  } else {
    const studentId = await ensureAccount(svc, email, firstName, lastName, event.program_id);
    const { data: reg, error: regError } = await svc
      .from("event_registrations")
      .insert({
        event_id: event.id,
        program_id: event.program_id,
        parent_first_name: firstName,
        parent_last_name: lastName,
        parent_email: email,
        ...(studentId ? { student_id: studentId } : {}),
      })
      .select("id")
      .single<{ id: string }>();
    if (regError || !reg) {
      console.error("[quickRegister] registration insert failed:", regError);
      return { ok: false, error: "Could not save your registration. Please try again." };
    }
    // The registrant is the first attendee. Seat counting, waitlisting and the lock on
    // the last seat are the same database step the full form uses.
    const { data: placed, error: attError } = await svc.rpc("register_event_attendees", {
      p_registration_id: reg.id,
      p_event_id: event.id,
      p_attendees: attendeeRows,
    });
    const rows = (placed ?? []) as Placed[];
    const outcome = rows[0]?.outcome;
    if (attError || !outcome || outcome === "not_found") {
      console.error("[quickRegister] attendee insert failed:", attError);
      await svc.from("event_registrations").delete().eq("id", reg.id);
      return { ok: false, error: "Could not save your registration. Please try again." };
    }
    if (outcome === "full") {
      await svc.from("event_registrations").delete().eq("id", reg.id);
      const open = rows[0].seats_open ?? 0;
      return { ok: false, error: open <= 0 ? "This event is full." : `Only ${open} spot${open === 1 ? "" : "s"} left.` };
    }
    waitlisted = outcome === "waitlisted";
    tickets = rows as { first_name: string; last_name: string; ticket_code: string; cancel_token: string }[];
    detailsTokens = tickets.map((t) => t.cancel_token);
    after(async () => {
      await captureContact(svc, {
        email,
        role: "registrant",
        programId: event.program_id,
        firstName,
        lastName,
        studentId: studentId ?? null,
        source: { type: "event_registration", table: "event_registrations", ref: reg.id },
      });
      await captureMarketingConsent({
        email,
        programId: event.program_id,
        role: "registrant",
        firstName,
        lastName,
        source: { type: "event_registration", table: "event_registrations", ref: reg.id },
        marketing: input.marketing ? { ...input.marketing, dateOfBirth: input.registrant?.date_of_birth ?? null, source: "event_registration" } : null,
      });
    });
    after(() => linkEventHistory(reg.id).catch((e) => console.error("[quickRegister] link pass failed:", e)));
  }

  const origin = await getLinkOrigin();
  const attendees = tickets.map((t) => ({
    name: `${t.first_name} ${t.last_name}`,
    ticketCode: t.ticket_code,
    cancelUrl: `${origin}/events/cancel/${t.cancel_token}`,
  }));
  const tbc = (await dateTbcIds(svc, [event.id])).has(event.id);

  after(async () => {
    try {
      const signIn = await mintSignIn(svc, email, origin, next);
      if (waitlisted) {
        await sendEventWaitlistEmail({
          to: email,
          parentFirstName: firstName,
          programName: event.programName,
          org: event.programOrg,
          eventTitle: event.title,
          eventStartUtc: event.starts_at,
          eventTimezone: event.timezone,
          attendees,
          dateTbc: tbc,
          signIn,
        });
        return;
      }
      await sendEventRegistrationEmail({
        to: email,
        parentFirstName: firstName,
        programName: event.programName,
          org: event.programOrg,
        eventTitle: event.title,
        eventStartUtc: event.starts_at,
        eventEndUtc: event.ends_at,
        eventTimezone: event.timezone,
        location: event.location,
        joinUrl: event.join_url,
        attendees,
        origin,
        dateTbc: tbc,
        signIn,
      });
    } catch (e) {
      console.error("[quickRegister] confirmation email failed:", e);
    }
  });

  // Only a browser already signed in as this same email may go straight to the
  // dashboard; everyone else proves the inbox first.
  const { data: claims } = await (await createClient()).auth.getClaims();
  const sessionEmail = typeof claims?.claims?.email === "string" ? claims.claims.email.toLowerCase() : null;
  return { ok: true, waitlisted, email, alreadySignedIn: sessionEmail === email, attendees: attendees.map((a) => a.name), next, detailsTokens };
}

/**
 * Find or create the learner account for an email. Never changes an existing
 * account: an existing students row is only read. A brand-new auth user is
 * created with the email pre-confirmed (the same trick /login uses before it
 * mints a link) so the emailed link verifies; it has no session until its owner
 * redeems that link. Staff and admin addresses are left for the sign-in callback,
 * which assigns their role, so this form can never create one with the wrong role.
 */
async function ensureAccount(
  svc: ReturnType<typeof createServiceClient>,
  email: string,
  firstName: string,
  lastName: string,
  programId: string,
): Promise<string | null> {
  const { data: existing } = await svc.from("students").select("id").eq("email", email).maybeSingle<{ id: string }>();
  if (existing) return existing.id;
  if (isPrivilegedEmail(email) || isStaffEmail(email)) return null;
  const { data: created, error } = await svc.auth.admin.createUser({ email, email_confirm: true });
  const authId = created?.user?.id;
  if (error || !authId) return null; // an auth user already exists with no students row: the callback creates it on sign-in
  const { error: insErr } = await svc.from("students").upsert(
    { id: authId, email, first_name: firstName, last_name: lastName, role: "student", is_staff: false, cohort_id: null, program_id: programId },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (insErr) {
    console.error("[quickRegister] students upsert failed:", insErr);
    return null;
  }
  return authId;
}

/** Magic link (through the /auth/confirm interstitial) plus the same OTP as a typeable code. */
async function mintSignIn(
  svc: ReturnType<typeof createServiceClient>,
  email: string,
  origin: string,
  next: string,
): Promise<{ url: string; code: string | null } | undefined> {
  const callback = new URL(`${origin}/auth/confirm`);
  callback.searchParams.set("email", email);
  callback.searchParams.set("next", next);
  const { data, error } = await svc.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: `${origin}/auth/callback?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}` },
  });
  const hash = data?.properties?.hashed_token;
  if (error || !hash) {
    console.error("[quickRegister] generateLink failed:", error?.message);
    return undefined;
  }
  callback.searchParams.set("token_hash", hash);
  callback.searchParams.set("type", "magiclink");
  return { url: callback.toString(), code: data.properties.email_otp ?? null };
}
