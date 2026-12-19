"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle, Plus } from "@phosphor-icons/react";
import { emptyAttendee, isListCta, type AttendeeField, type AttendeeInput } from "@/lib/events";
import { visibleGroups } from "@/lib/events-register";
import { verifyLoginCode } from "@/app/login/actions";
import { CAPTCHA_ERROR, useCaptcha } from "@/components/hcaptcha";
import { quickRegisterForEvent, type QuickRegisterResult } from "./quick-actions";
import { QuickDetails } from "./quick-details";
import { EMPTY_MARKETING_CONSENT, MarketingConsentFields, marketingPayload, type MarketingConsentValue } from "@/components/marketing-consent-fields";
import { CTA, FIELD, FOCUS, LABEL, Text } from "./quick-ui";

// BCC front door: one form in the event's right column, one email. See quick-actions.ts for the
// security model (no session is issued by the registration itself).

export function QuickRegisterForm({
  eventSlug,
  eventTitle,
  when,
  waitlist,
  spotsLeft,
  showSeats,
  maxAttendees,
  hiddenQuestions,
  signedInEmail,
  initialOpen,
  ctaLabel,
}: {
  eventSlug: string;
  eventTitle: string;
  when: string;
  waitlist: boolean;
  /** null when the event has no capacity limit. */
  spotsLeft: number | null;
  showSeats: boolean;
  maxAttendees: number;
  /** Optional question keys the admin turned off for this event. */
  hiddenQuestions: string[];
  signedInEmail: string | null;
  /** Step two group to show open first (screenshots and tests). */
  initialOpen?: string | null;
  /** The event's own button text ("Join the waitlist", "Express interest"); null keeps the default. */
  ctaLabel?: string | null;
}) {
  const captcha = useCaptcha();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<QuickRegisterResult, { ok: true }> | null>(null);
  // The registrant is person one; guests are the extra people, up to the event's limit.
  const [people, setPeople] = useState<AttendeeInput[]>([emptyAttendee()]);
  // After step one: ask the ticked questions (step two) if there are any, else go straight to the success state.
  const [stage, setStage] = useState<"details" | "done">("done");
  const [saved, setSaved] = useState(false);
  const [consent, setConsent] = useState<MarketingConsentValue>(EMPTY_MARKETING_CONSENT);
  const hasQuestions = visibleGroups(hiddenQuestions).length > 0;
  const setField = (i: number, key: AttendeeField, value: string) =>
    setPeople((list) => list.map((p, idx) => (idx === i ? { ...p, [key]: value } : p)));
  const willWaitlist = waitlist || (spotsLeft != null && people.length > spotsLeft);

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
        registrant: people[0],
        guests: people.slice(1),
        website: String(f.get("website") ?? ""),
        captchaToken,
        marketing: marketingPayload({ ...consent, dateOfBirth: people[0].date_of_birth }, "event_registration"),
      });
      if (res.ok) {
        setStage(hasQuestions && res.detailsTokens.length > 0 ? "details" : "done");
        setDone(res);
      }
      else setError(res.error);
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  }

  if (done && stage === "details") {
    return (
      <QuickDetails
        eventSlug={eventSlug}
        hiddenQuestions={hiddenQuestions}
        names={done.attendees}
        tokens={done.detailsTokens}
        initialOpen={initialOpen}
        onFinish={(didSave) => {
          setSaved(didSave);
          setStage("done");
        }}
      />
    );
  }
  if (done) return <Done result={done} eventTitle={eventTitle} when={when} saved={saved} onList={isListCta(ctaLabel)} />;

  const first = people[0];

  return (
    <form onSubmit={onSubmit} aria-labelledby="qr-heading">
      {hasQuestions && <p className="mb-2 font-mono text-xs font-semibold tracking-[0.15em] uppercase text-ink-soft">Step 1 of 2</p>}
      <h2 id="qr-heading" className="font-display text-2xl">
        {willWaitlist ? "Join the waitlist" : "Save your spot"}
      </h2>
      <p className="mt-2 text-base text-ink-soft">
        {hasQuestions ? "Your name, email and date of birth. Next, a few optional details." : "Your name, email and date of birth. That is all we need."}
      </p>

      <div className="mt-5 grid gap-4">
        <div>
          <label htmlFor="qr-first" className={LABEL}>First name</label>
          <input id="qr-first" name="firstName" autoComplete="given-name" required maxLength={80} className={FIELD} onChange={(e) => setField(0, "first_name", e.target.value)} />
        </div>
        <div>
          <label htmlFor="qr-last" className={LABEL}>Last name</label>
          <input id="qr-last" name="lastName" autoComplete="family-name" required maxLength={80} className={FIELD} onChange={(e) => setField(0, "last_name", e.target.value)} />
        </div>
        <div>
          <label htmlFor="qr-email" className={LABEL}>Email</label>
          <input id="qr-email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} defaultValue={signedInEmail ?? ""} className={FIELD} />
        </div>
        <div>
          <label htmlFor="qr-dob" className={LABEL}>Date of birth</label>
          <input id="qr-dob" name="dob" type="date" autoComplete="bday" required max={new Date().toISOString().slice(0, 10)} value={first.date_of_birth} onChange={(e) => setField(0, "date_of_birth", e.target.value)} className={FIELD} />
        </div>
        {/* Honeypot: hidden from people and assistive tech, bots fill it. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="qr-website">Website</label>
          <input id="qr-website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
      </div>

      {people.slice(1).map((p, k) => {
        const i = k + 1;
        return (
          <fieldset key={i} className="mt-6 grid gap-4 border-t border-black pt-5">
            <legend className="float-left mb-1 flex w-full items-center justify-between font-mono text-xs font-semibold tracking-[0.15em] uppercase">
              Guest {i}
              <button type="button" onClick={() => setPeople((l) => l.filter((_, idx) => idx !== i))} className="inline-flex min-h-11 items-center px-1 normal-case tracking-normal underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]" aria-label={`Remove guest ${i}`}>
                Remove
              </button>
            </legend>
            <Text id={`p${i}-first`} label="First name" required value={p.first_name} onChange={(v) => setField(i, "first_name", v)} />
            <Text id={`p${i}-last`} label="Last name" required value={p.last_name} onChange={(v) => setField(i, "last_name", v)} />
            <Text id={`p${i}-dob`} label="Date of birth" type="date" required value={p.date_of_birth} onChange={(v) => setField(i, "date_of_birth", v)} />
          </fieldset>
        );
      })}

      {people.length < maxAttendees && (
        <button type="button" onClick={() => setPeople((l) => [...l, emptyAttendee()])} className={`mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4 ${FOCUS}`}>
          <Plus size={16} weight="bold" aria-hidden="true" />
          Add a guest ({people.length} of {maxAttendees})
        </button>
      )}

      {error && (
        <p role="alert" className="mt-4 border border-black bg-[#fff1ee] px-4 py-3 text-sm font-medium text-ink">
          {error}
        </p>
      )}

      {willWaitlist && !waitlist && (
        <p className="mt-4 border border-black px-4 py-3 text-sm text-ink">
          {showSeats ? `Only ${spotsLeft} spot${spotsLeft === 1 ? "" : "s"} left.` : "There are not enough spots for everyone."} Registering {people.length} people puts all of you on the waitlist so you stay together.
        </p>
      )}

      <div className="mt-5">
        <MarketingConsentFields
          org="bcc"
          value={{ ...consent, dateOfBirth: first.date_of_birth }}
          onChange={(next) => setConsent({ ...consent, consent: next.consent, guardian: next.guardian })}
          dobFromForm
        />
      </div>

      <button type="submit" disabled={pending} data-bcc-cta className={`${CTA} mt-5`}>
        {pending ? "Saving..." : (ctaLabel ?? (hasQuestions ? "Continue" : willWaitlist ? "Join the waitlist" : "Register"))}
      </button>
      <p className="mt-3 text-xs text-ink-faint">{hasQuestions ? "Your confirmation email is sent as soon as you continue, so you can close this tab any time." : "We email you the confirmation and a button that opens this event, signed in."}</p>
      {captcha.widget}
    </form>
  );
}

function Done({ result, eventTitle, when, saved, onList }: { result: Extract<QuickRegisterResult, { ok: true }>; eventTitle: string; when: string; saved: boolean; onList: boolean }) {
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await verifyLoginCode({ email: result.email, code, next: result.next });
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
    <div role="status" aria-live="polite">
      <CheckCircle size={40} weight="fill" aria-hidden="true" className="text-[#1d59ff]" />
      <h2 className="mt-3 font-display text-3xl">{result.waitlisted ? "You're on the waitlist." : onList ? "You're on the list." : "You're in."}</h2>
      <p className="mt-3 text-base text-ink">
        {eventTitle}
        {when ? `, ${when}` : ""}.
      </p>
      {saved && <p className="mt-2 text-base text-ink-soft">Thanks, your details are saved.</p>}
      {result.alreadySignedIn ? (
        <p className="mt-2 text-base text-ink-soft">
          We sent your confirmation to <strong className="text-ink">{result.email}</strong>.
        </p>
      ) : (
        <div className="mt-5 border border-black p-4">
          <p className={LABEL}>Next step</p>
          <p className="mt-1 text-base text-ink">
            Open the email we just sent to <strong>{result.email}</strong> and tap <strong>View my registration</strong>. That signs you in, no password needed.
          </p>
          <p className="mt-2 text-sm text-ink-soft">Not there in a minute? Check spam.</p>
        </div>
      )}

      <div className="mt-6">
        {result.alreadySignedIn ? (
          <Link href={result.next} data-bcc-cta className={CTA}>
            View my registration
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
              {busy ? "Signing in..." : "View my registration"}
            </button>
            <p className="text-xs text-ink-faint">The email also has a View my registration button that does the same thing in one tap.</p>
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
