"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle, Plus } from "@phosphor-icons/react";
import { ATTENDEE_SELECTS, emptyAttendee, type AttendeeField, type AttendeeInput, type AttendeeSelectField } from "@/lib/events";
import { verifyLoginCode } from "@/app/login/actions";
import { CAPTCHA_ERROR, useCaptcha } from "@/components/hcaptcha";
import { quickRegisterForEvent, type QuickRegisterResult } from "./quick-actions";

// BCC front door: one form in the event's right column, one email. See quick-actions.ts for the
// security model (no session is issued by the registration itself).

const FIELD =
  "h-12 w-full border border-black bg-white px-3 text-base text-ink placeholder:text-ink-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";
const LABEL = "mb-1.5 block text-sm font-medium text-ink";
const CTA = "flex h-12 w-full items-center justify-center px-6 text-sm font-bold disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";

const SELECT_LABELS: Record<AttendeeSelectField, string> = {
  grade: "Current grade",
  school_type: "School type",
  gender: "Gender",
  race_ethnicity: "Race / ethnicity",
  tshirt_size: "T-shirt size",
  experience_level: "Coding experience",
  eligibility: "Support eligibility",
};
const SELECT_KEYS: AttendeeSelectField[] = ["grade", "school_type", "gender", "race_ethnicity", "tshirt_size", "experience_level", "eligibility"];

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
}) {
  const show = (key: string) => !hiddenQuestions.includes(key);
  const captcha = useCaptcha();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<QuickRegisterResult, { ok: true }> | null>(null);
  // The registrant is person one; guests are the extra people, up to the event's limit.
  const [people, setPeople] = useState<AttendeeInput[]>([emptyAttendee()]);
  const [parent, setParent] = useState({ phone: "", cityState: "", zip: "" });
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
        ...parent,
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

  const first = people[0];
  const extras = (i: number) => {
    const p = people[i];
    return (
      <>
        {show("grade") && <Select i={i} field="grade" value={p.grade} onChange={setField} />}
        {show("school_name") && <Text id={`p${i}-school`} label="School name" value={p.school_name} onChange={(v) => setField(i, "school_name", v)} />}
        {SELECT_KEYS.filter((k) => k !== "grade" && k !== "eligibility" && show(k)).map((k) => (
          <Select key={k} i={i} field={k} value={p[k]} onChange={setField} />
        ))}
        {show("emergency_contact") && (
          <>
            <Text id={`p${i}-ecn`} label="Emergency contact name" value={p.emergency_contact_name} onChange={(v) => setField(i, "emergency_contact_name", v)} />
            <Text id={`p${i}-ecp`} label="Emergency contact phone" type="tel" value={p.emergency_contact_phone} onChange={(v) => setField(i, "emergency_contact_phone", v)} />
          </>
        )}
        {show("allergies") && <Text id={`p${i}-all`} label="Food allergies or restrictions" value={p.allergies} onChange={(v) => setField(i, "allergies", v)} />}
        {show("eligibility") && <Select i={i} field="eligibility" value={p.eligibility} onChange={setField} />}
      </>
    );
  };
  const parentQuestions = show("phone") || show("city_state") || show("zip");
  const hasPerPerson = ["grade", "school_name", "emergency_contact", "allergies", ...SELECT_KEYS].some(show);
  const hasExtras = parentQuestions || ["grade", "school_name", "emergency_contact", "allergies", ...SELECT_KEYS].some(show);

  return (
    <form onSubmit={onSubmit} aria-labelledby="qr-heading">
      <h2 id="qr-heading" className="font-display text-2xl">
        {willWaitlist ? "Join the waitlist" : "Save your spot"}
      </h2>
      <p className="mt-2 text-base text-ink-soft">
        {hasExtras ? "Start with the basics. A few optional details follow." : "Your name, email and date of birth. That is all we need."}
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

      {hasExtras && (
        <More label="More about you (optional)">
          {show("phone") && <Text id="qr-phone" label="Cell phone" type="tel" value={parent.phone} onChange={(v) => setParent((p) => ({ ...p, phone: v }))} autoComplete="tel" />}
          {show("city_state") && <Text id="qr-city" label="City, state" value={parent.cityState} onChange={(v) => setParent((p) => ({ ...p, cityState: v }))} autoComplete="address-level2" />}
          {show("zip") && <Text id="qr-zip" label="Zip code" value={parent.zip} onChange={(v) => setParent((p) => ({ ...p, zip: v }))} autoComplete="postal-code" />}
          {extras(0)}
        </More>
      )}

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
            {hasPerPerson && <More label="More about this guest (optional)" bare>{extras(i)}</More>}
          </fieldset>
        );
      })}

      {people.length < maxAttendees && (
        <button type="button" onClick={() => setPeople((l) => [...l, emptyAttendee()])} className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]">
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

      <button type="submit" disabled={pending} data-bcc-cta className={`${CTA} mt-5`}>
        {pending ? "Saving..." : willWaitlist ? "Join the waitlist" : "Register"}
      </button>
      <p className="mt-3 text-xs text-ink-faint">We email you the confirmation and a button that opens this event, signed in.</p>
      {captcha.widget}
    </form>
  );
}

/** Optional questions behind an inline disclosure, so the form opens short. */
function More({ label, children, bare }: { label: string; children: React.ReactNode; bare?: boolean }) {
  return (
    <details className={bare ? "" : "mt-6 border-t border-black pt-4"}>
      <summary className="flex min-h-11 cursor-pointer items-center font-mono text-xs font-semibold tracking-[0.15em] uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]">{label}</summary>
      <div className="mt-3 grid gap-4">{children}</div>
    </details>
  );
}

function Text({ id, label, value, onChange, type = "text", required, autoComplete }: { id: string; label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; autoComplete?: string }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} type={type} required={required} autoComplete={autoComplete} maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </div>
  );
}

function Select({ i, field, value, onChange }: { i: number; field: AttendeeSelectField; value: string; onChange: (i: number, key: AttendeeField, value: string) => void }) {
  const id = `p${i}-${field}`;
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{SELECT_LABELS[field]}</label>
      <select id={id} value={value} onChange={(e) => onChange(i, field, e.target.value)} className={FIELD}>
        <option value="">Select one</option>
        {ATTENDEE_SELECTS[field].map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </div>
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
      <h2 className="mt-3 font-display text-3xl">{result.waitlisted ? "You're on the waitlist." : "You're in."}</h2>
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
