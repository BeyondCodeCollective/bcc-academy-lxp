"use client";

import { useEffect, useState } from "react";
import type { LandingSession } from "@/lib/landing-pages";
import { enrollInCourse } from "@/app/bcc/[slug]/enroll-action";
import { saveSeatDetails } from "@/app/bcc/[slug]/seat-details-action";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import {
  EMPTY_MARKETING_CONSENT,
  MarketingConsentFields,
  marketingPayload,
} from "@/components/marketing-consent-fields";
import { AGE_RANGES } from "@/lib/age-ranges";
import { seatRedirectTo } from "@/lib/auth/seat-google";
import { HEARD_ABOUT_OPTIONS } from "./camp-enroll-form";

const FIELD = "w-full border border-black bg-white px-3.5 py-2.5 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

/**
 * The BCC free-seat form in two short steps. Step one needs only an email (or a
 * Google account) and saves the seat on the spot, confirmation email included.
 * Step two asks the planning questions, all optional, and saves them onto the
 * same registration.
 */
export function SeatForm({
  slug,
  sessions,
  ctaLabel,
  hideAgeZip = false,
  googleEnabled = false,
}: {
  slug: string;
  sessions: LandingSession[];
  ctaLabel: string | null;
  hideAgeZip?: boolean;
  googleEnabled?: boolean;
}) {
  const [email, setEmail] = useState("");
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? "");
  const [seatId, setSeatId] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [zip, setZip] = useState("");
  const [ageRange, setAgeRange] = useState("");
  const [heardAbout, setHeardAbout] = useState("");
  const [marketing, setMarketing] = useState(EMPTY_MARKETING_CONSENT);

  // Coming back from Google: the callback has already saved the seat and put its id
  // in the URL. Take it, then clear the query so a refresh doesn't replay it.
  /* eslint-disable react-hooks/set-state-in-effect -- reads the URL once after mount; state from the URL would break hydration */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const seat = q.get("seat");
    const failed = q.get("seat_error");
    if (!seat && !failed) return;
    if (seat) {
      setSeatId(seat);
      setEmail(q.get("seat_email") ?? "");
    } else if (failed === "save") {
      setError(q.get("seat_msg") || "Something went wrong. Please try again.");
    } else {
      setError("Google sign-in didn't finish. Use your email below.");
    }
    for (const k of ["seat", "seat_email", "seat_error", "seat_msg"]) q.delete(k);
    const qs = q.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function saveSeat(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await enrollInCourse({ slug, email: email.trim(), sessionId: sessions.length > 0 ? sessionId : null });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Meta Pixel: count Catalyst Labs registrations for the ad campaign. Fired
    // here because the form confirms inline, with no thank-you page.
    if (slug.startsWith("catalyst-labs")) {
      (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.("track", "CompleteRegistration", {
        content_name: "Catalyst Labs Nov 19",
      });
    }
    setEmail(email.trim());
    if (result.signupId) setSeatId(result.signupId);
    else setDone(true);
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !seatId) return;
    setBusy(true);
    setError("");
    const result = await saveSeatDetails({
      signupId: seatId,
      zipCode: hideAgeZip ? "" : zip.trim(),
      ageRange: hideAgeZip ? "" : ageRange,
      heardAbout,
      marketing: marketingPayload(marketing, "landing_enroll"),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDone(true);
  }

  const inbox = (
    <p className="text-sm text-black/70">
      {email ? (
        <>
          We sent a link to <strong className="text-black">{email}</strong>{" "}
          to open your course. It comes from BCC Academy (noreply@mail.bccacademy.io) with the subject &ldquo;You&apos;re registered&rdquo;. Not there in a few minutes? Check spam.
        </>
      ) : (
        <>We sent a link to your email to open your course. Not there in a few minutes? Check spam.</>
      )}
    </p>
  );

  if (done) {
    return (
      <div className="space-y-2" role="status">
        <p className="text-base font-semibold text-black">You&apos;re in. See you there.</p>
        {inbox}
      </div>
    );
  }

  if (seatId) {
    return (
      <form onSubmit={saveDetails} className="space-y-2.5">
        <div>
          <p className="text-base font-semibold text-black">You&apos;re in. A few quick questions so we can plan.</p>
          <p className="mt-1 text-sm text-black/70">All optional.</p>
        </div>
        {!hideAgeZip && (
          <input
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            pattern="\d{5}(-\d{4})?"
            title="5-digit ZIP code"
            placeholder="ZIP code"
            aria-label="ZIP code"
            value={zip}
            onChange={(e) => setZip(e.target.value)}
            disabled={busy}
            className={FIELD}
          />
        )}
        {!hideAgeZip && (
          <select
            aria-label="Age range"
            value={ageRange}
            onChange={(e) => setAgeRange(e.target.value)}
            disabled={busy}
            className={`${FIELD} ${ageRange ? "" : "text-black/50"}`}
          >
            <option value="">Age range</option>
            {AGE_RANGES.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="How did you hear about us?"
          value={heardAbout}
          onChange={(e) => setHeardAbout(e.target.value)}
          disabled={busy}
          className={`${FIELD} ${heardAbout ? "" : "text-black/50"}`}
        >
          <option value="">How did you hear about us?</option>
          {HEARD_ABOUT_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <MarketingConsentFields org="bcc" value={marketing} onChange={setMarketing} />
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className="w-full px-4 py-2.5 text-sm font-semibold disabled:opacity-60">
          {busy ? "Saving..." : "Save answers"}
        </button>
        <button
          type="button"
          onClick={() => setDone(true)}
          disabled={busy}
          className="w-full min-h-11 text-sm text-black/70 underline underline-offset-4 hover:text-black"
        >
          Skip
        </button>
        {inbox}
      </form>
    );
  }

  const single = sessions.length === 1 ? sessions[0] : null;
  return (
    <form onSubmit={saveSeat} className="space-y-2.5">
      {sessions.length > 1 && (
        <select
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
          aria-label="Choose a date"
          disabled={busy}
          className={FIELD}
        >
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      )}
      {single && <p className="text-sm font-semibold text-black">{single.label}</p>}
      {googleEnabled && (
        <>
          <GoogleSignInButton
            skin="bcc"
            onError={setError}
            redirectTo={() =>
              seatRedirectTo(window.location.origin, window.location.pathname, sessions.length > 0 ? sessionId : null)
            }
          />
          <p className="text-center text-xs uppercase tracking-wider text-black/60" aria-hidden="true">
            or use your email
          </p>
        </>
      )}
      <input
        type="email"
        required
        autoComplete="email"
        placeholder="Email address"
        aria-label="Email address"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        disabled={busy}
        className={FIELD}
      />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="w-full px-4 py-2.5 text-sm font-semibold disabled:opacity-60">
        {busy ? "Saving your seat..." : (ctaLabel ?? "Save my free seat")}
      </button>
    </form>
  );
}
