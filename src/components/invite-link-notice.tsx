"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Shown on /login when an invite link couldn't be redeemed
// (/invite/<token> redirects here with ?error=invite — dead token, or the
// magic link was consumed by an email scanner before the student's browser
// verified it). Families arriving from one-click emails have no password, so
// without this banner the bare login form is a dead end. Reads the query
// param client-side to keep the login page fully static.

function Notice({ light }: { light: boolean }) {
  const box = light
    ? "mb-6 border border-ink bg-[var(--paper-tint)] px-4 py-3 text-sm text-ink"
    : "mb-6 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100";
  const params = useSearchParams();
  const error = params.get("error");

  // A sign-in link is SINGLE USE. Clicking yesterday's email again lands here
  // with ?error=auth, which used to render the bare login form and nothing
  // else — indistinguishable from "the site is broken". Two learners in the
  // 55+ Wisdom Leaders cohort hit exactly this on the morning of their
  // session. Say plainly what happened and what to do next.
  if (error === "auth") {
    return (
      <div role="alert" className={box}>
        <p className="font-semibold mb-1">That link has already been used.</p>
        <p>
          Sign-in links work one time only, so an older email won&apos;t open
          again. Enter your email below and we&apos;ll send you a fresh link
          right away.
        </p>
      </div>
    );
  }

  // The link worked, but this email isn't on the list for the program it points
  // at. Telling them to "tap the link again" (the error=invite copy) would just
  // loop them — name the real cause and give a human to reach.
  if (error === "not-invited") {
    return (
      <div role="alert" className={box}>
        <p className="font-semibold mb-1">We couldn&apos;t find your spot.</p>
        <p>
          Your sign-in worked, but this email isn&apos;t on the list for that
          course yet. Double-check you used the same email you registered with.
          Still stuck? Reach out to your instructor or{" "}
          {light ? (
            <a href="https://www.wearebcc.org/en/partners#contact" className="underline">contact the BCC team</a>
          ) : (
            <>email <a href="mailto:info@bccacademy.io" className="underline">info@bccacademy.io</a></>
          )}{" "}
          and we&apos;ll get you added.
        </p>
      </div>
    );
  }

  // /invite/<token> belongs to a specific person and signs in as them. Someone
  // already signed in as a different account is stopped here rather than
  // switched, so a forwarded or test click can't land in the invitee's account.
  if (error === "invite-mismatch") {
    const invite = params.get("invite");
    // Sign out, then reopen the same link: it now signs in as the invitee.
    const signOutAndContinue = async () => {
      await createClient().auth.signOut();
      window.location.href = `/invite/${encodeURIComponent(invite ?? "")}`;
    };
    return (
      <div role="alert" className={box}>
        <p className="font-semibold mb-1">This link is for a different account.</p>
        <p>
          You&apos;re already signed in as someone else, so we didn&apos;t switch
          you. To use this link, sign out first or open it in a private window.
        </p>
        {invite && (
          <button
            type="button"
            onClick={signOutAndContinue}
            className={light ? "mt-3 bg-[var(--primary)] px-3 py-2 font-mono text-sm font-bold text-[var(--on-primary)]" : "mt-3 rounded-md bg-amber-100 px-3 py-1.5 text-sm font-semibold text-black"}
          >
            Sign out and continue
          </button>
        )}
      </div>
    );
  }

  if (error !== "invite") return null;
  return (
    <div role="alert" className={box}>
      <p className="font-semibold mb-1">That sign-in link didn&apos;t work.</p>
      <p>
        {/* Explicit {" "} — the compiler dropped the plain space after the
           inline element in this multi-line text node, rendering
           "newestemail" in prod. */}
        No worries — open the <strong>newest</strong>{" "}
        email from us and tap the button again. It creates a fresh link every
        time. Still stuck? Enter your email below and we&apos;ll send you a
        new sign-in link.
      </p>
    </div>
  );
}

export function InviteLinkNotice({ light = false }: { light?: boolean }) {
  // useSearchParams requires a Suspense boundary on statically rendered pages.
  return (
    <Suspense fallback={null}>
      <Notice light={light} />
    </Suspense>
  );
}
