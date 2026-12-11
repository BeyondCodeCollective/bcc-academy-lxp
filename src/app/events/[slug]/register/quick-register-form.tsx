"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle } from "@phosphor-icons/react";
import { verifyLoginCode } from "@/app/login/actions";
import { CAPTCHA_ERROR, useCaptcha } from "@/components/hcaptcha";
import { quickRegisterForEvent, type QuickRegisterResult } from "./quick-actions";

// BCC front door: one short form, one email. See quick-actions.ts for the
// security model (no session is issued by the registration itself).

const FIELD =
  "h-12 w-full border border-black bg-white px-3 text-base text-ink placeholder:text-ink-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";
const LABEL = "mb-1.5 block text-sm font-medium text-ink";
const CTA = "flex h-12 w-full items-center justify-center px-6 text-sm font-bold disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";

export function QuickRegisterForm({
  eventSlug,
  eventTitle,
  when,
  waitlist,
  signedInEmail,
}: {
  eventSlug: string;
  eventTitle: string;
  when: string;
  waitlist: boolean;
  signedInEmail: string | null;
}) {
  const captcha = useCaptcha();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<QuickRegisterResult, { ok: true }> | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const captchaToken = await captcha.getToken();
    if (captchaToken === null) {
      setError(CAPTCHA_ERROR);
      setPending(false);
      return;
    }
    try {
      const res = await quickRegisterForEvent({
        eventSlug,
        firstName: String(f.get("firstName") ?? ""),
        lastName: String(f.get("lastName") ?? ""),
        email: String(f.get("email") ?? ""),
        website: String(f.get("website") ?? ""),
        captchaToken,
      });
      if (res.ok) setDone(res);
      else setError(res.error);
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  }

  if (done) return <Done result={done} eventTitle={eventTitle} when={when} />;

  return (
    <form onSubmit={onSubmit} className="max-w-xl py-8" aria-labelledby="qr-heading">
      <h2 id="qr-heading" className="font-display text-3xl">
        {waitlist ? "Join the waitlist" : "Save your spot"}
      </h2>
      <p className="mt-2 text-base text-ink-soft">Your name and email. That is all we need.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="qr-first" className={LABEL}>First name</label>
          <input id="qr-first" name="firstName" autoComplete="given-name" required maxLength={80} className={FIELD} />
        </div>
        <div>
          <label htmlFor="qr-last" className={LABEL}>Last name</label>
          <input id="qr-last" name="lastName" autoComplete="family-name" required maxLength={80} className={FIELD} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="qr-email" className={LABEL}>Email</label>
          <input id="qr-email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} defaultValue={signedInEmail ?? ""} className={FIELD} />
        </div>
        {/* Honeypot: hidden from people and assistive tech, bots fill it. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="qr-website">Website</label>
          <input id="qr-website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 border border-black bg-[#fff1ee] px-4 py-3 text-sm font-medium text-ink">
          {error}
        </p>
      )}

      <button type="submit" disabled={pending} data-bcc-cta className={`${CTA} mt-6 sm:w-auto sm:min-w-56`}>
        {pending ? "Saving..." : waitlist ? "Join the waitlist" : "Register"}
      </button>
      <p className="mt-3 text-xs text-ink-faint">We email you the confirmation and a button that signs you in to your dashboard.</p>
      {captcha.widget}
    </form>
  );
}

function Done({ result, eventTitle, when }: { result: Extract<QuickRegisterResult, { ok: true }>; eventTitle: string; when: string }) {
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await verifyLoginCode({ email: result.email, code, next: "/dashboard" });
      if (res.ok) {
        // Full navigation so the session cookies set by the action ride along.
        window.location.href = res.redirectTo;
        return;
      }
      setErr(res.error);
    } catch {
      setErr("Something went wrong. Please try again.");
    }
    setBusy(false);
  }

  return (
    <div className="max-w-xl py-8" role="status" aria-live="polite">
      <CheckCircle size={40} weight="fill" aria-hidden="true" className="text-[#1d59ff]" />
      <h2 className="mt-3 font-display text-4xl">{result.waitlisted ? "You're on the waitlist." : "You're in."}</h2>
      <p className="mt-3 text-base text-ink">
        {eventTitle}
        {when ? `, ${when}` : ""}.
      </p>
      {result.alreadySignedIn ? (
        <p className="mt-2 text-base text-ink-soft">
          We sent your confirmation to <strong className="text-ink">{result.email}</strong>.
        </p>
      ) : (
        <div className="mt-5 border border-black p-4">
          <p className={LABEL}>Next step</p>
          <p className="mt-1 text-base text-ink">
            Open the email we just sent to <strong>{result.email}</strong> and tap <strong>Go to my dashboard</strong>. That signs you in, no password needed.
          </p>
          <p className="mt-2 text-sm text-ink-soft">Not there in a minute? Check spam.</p>
        </div>
      )}

      <div className="mt-6">
        {result.alreadySignedIn ? (
          <Link href="/dashboard" data-bcc-cta className={CTA}>
            Go to my dashboard
          </Link>
        ) : codeOpen ? (
          <form onSubmit={submitCode} className="space-y-3 border border-black p-4">
            <label htmlFor="qr-code" className={LABEL}>
              Code from your email
            </label>
            <input
              id="qr-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${FIELD} font-mono text-lg tracking-[0.2em]`}
            />
            {err && (
              <p role="alert" className="text-sm font-medium text-ink">
                {err}
              </p>
            )}
            <button type="submit" disabled={busy || code.replace(/\D/g, "").length < 6} data-bcc-cta className={CTA}>
              {busy ? "Signing in..." : "Go to my dashboard"}
            </button>
            <p className="text-xs text-ink-faint">The email also has a Go to my dashboard button that does the same thing in one tap.</p>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCodeOpen(true)}
            className="inline-flex min-h-11 items-center font-mono text-sm underline underline-offset-4 hover:text-[#0048ff] focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Email on another device? Enter the code instead
          </button>
        )}
      </div>
    </div>
  );
}
