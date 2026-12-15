"use client";

import { useState } from "react";
import { CaretDown, CheckCircle } from "@phosphor-icons/react";
import type { AttendeeField, AttendeeInput, AttendeeSelectField } from "@/lib/events";
import { REGISTRATION_QUESTIONS, visibleGroups } from "@/lib/events-register";
import { saveRegistrationDetails } from "./quick-details-actions";
import { CTA, FOCUS, Select, Text } from "./quick-ui";

// Step two, in the same right-column spot as step one: the spot is already saved, so
// everything here is optional. Questions come in small labeled groups, one open at a
// time, so it never reads as a wall of fields. Saving updates the same registration.

const SELECTS: AttendeeSelectField[] = ["grade", "school_type", "gender", "race_ethnicity", "tshirt_size", "experience_level", "eligibility"];
const isSelect = (q: string): q is AttendeeSelectField => (SELECTS as string[]).includes(q);

export type Parent = { phone: string; cityState: string; zip: string };

export function QuickDetails({
  eventSlug,
  eventTitle,
  when,
  waitlisted,
  email,
  hiddenQuestions,
  names,
  tokens,
  initialOpen,
  onFinish,
}: {
  eventSlug: string;
  eventTitle: string;
  when: string;
  waitlisted: boolean;
  email: string;
  hiddenQuestions: string[];
  /** Display names, registrant first. */
  names: string[];
  /** One secret per person from step one, same order as names. */
  tokens: string[];
  /** Group to show open on first render (the first one stays shut by default). */
  initialOpen?: string | null;
  onFinish: (saved: boolean) => void;
}) {
  const groups = visibleGroups(hiddenQuestions);
  const [open, setOpen] = useState<string | null>(initialOpen ?? null);
  const [answers, setAnswers] = useState<Partial<AttendeeInput>[]>(() => names.map(() => ({})));
  const [parent, setParent] = useState<Parent>({ phone: "", cityState: "", zip: "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setAnswer = (i: number, key: AttendeeField, value: string) =>
    setAnswers((list) => list.map((a, idx) => (idx === i ? { ...a, [key]: value } : a)));
  const filled = (keys: string[]) =>
    keys.reduce((n, q) => {
      if ((REGISTRATION_QUESTIONS as readonly string[]).includes(q)) return n + (parent[q === "city_state" ? "cityState" : (q as "phone" | "zip")] ? 1 : 0);
      if (q === "emergency_contact") return n + answers.filter((a) => a.emergency_contact_name || a.emergency_contact_phone).length;
      return n + answers.filter((a) => a[q as AttendeeField]).length;
    }, 0);

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await saveRegistrationDetails({
        eventSlug,
        registration: parent,
        people: tokens.map((token, i) => ({ token, answers: answers[i] as Partial<AttendeeInput> })),
      });
      if (res.ok) {
        onFinish(true);
        return;
      }
      setError(res.error);
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  }

  const person = (i: number, q: string) => {
    const id = `qd-${i}-${q}`;
    const a = answers[i];
    if (isSelect(q)) return <Select key={id} id={id} field={q} value={a[q] ?? ""} onChange={(k, v) => setAnswer(i, k, v)} />;
    if (q === "school_name") return <Text key={id} id={id} label="School name" value={a.school_name ?? ""} onChange={(v) => setAnswer(i, "school_name", v)} />;
    if (q === "allergies") return <Text key={id} id={id} label="Food allergies or restrictions" value={a.allergies ?? ""} onChange={(v) => setAnswer(i, "allergies", v)} />;
    if (q === "emergency_contact") {
      return (
        <div key={id} className="grid gap-4">
          <Text id={`${id}-n`} label="Emergency contact name" value={a.emergency_contact_name ?? ""} onChange={(v) => setAnswer(i, "emergency_contact_name", v)} />
          <Text id={`${id}-p`} label="Emergency contact phone" type="tel" value={a.emergency_contact_phone ?? ""} onChange={(v) => setAnswer(i, "emergency_contact_phone", v)} />
        </div>
      );
    }
    return null;
  };

  return (
    <div>
      <div role="status" aria-live="polite" className="flex items-start gap-3">
        <CheckCircle size={32} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-[#1d59ff]" />
        <div>
          <h2 className="font-display text-2xl">{waitlisted ? "You're on the waitlist." : "You're in."}</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {eventTitle}
            {when ? `, ${when}` : ""}. Confirmation on its way to {email}.
          </p>
        </div>
      </div>

      <form onSubmit={onSave} className="mt-6 border-t border-black pt-5" aria-labelledby="qd-heading">
        <h3 id="qd-heading" className="font-display text-xl">Help us get to know you</h3>
        <p className="mt-1 text-sm text-ink-soft">Optional, and you can come back to it. Open a section to answer.</p>

        <div className="mt-4 border-y border-black">
          {groups.map((g, gi) => {
            const isOpen = open === g.key;
            const n = filled(g.questions);
            const panelId = `qd-panel-${g.key}`;
            const perPerson = g.questions.filter((q) => !(REGISTRATION_QUESTIONS as readonly string[]).includes(q));
            const forParent = g.questions.filter((q) => (REGISTRATION_QUESTIONS as readonly string[]).includes(q));
            return (
              <section key={g.key} className={gi > 0 ? "border-t border-black/20" : ""}>
                <h4>
                  <button type="button" aria-expanded={isOpen} aria-controls={panelId} onClick={() => setOpen(isOpen ? null : g.key)} className={`flex min-h-12 w-full items-center justify-between gap-3 text-left text-base font-semibold ${FOCUS}`}>
                    <span>{g.title}</span>
                    <span className="flex items-center gap-2 text-sm font-normal text-ink-soft">
                      {n > 0 && <span>{n} answered</span>}
                      <CaretDown size={16} weight="bold" aria-hidden="true" className={isOpen ? "rotate-180" : ""} />
                    </span>
                  </button>
                </h4>
                {isOpen && (
                  <div id={panelId} className="grid gap-4 pt-1 pb-5">
                    {forParent.includes("phone") && <Text id="qd-phone" label="Cell phone" type="tel" autoComplete="tel" value={parent.phone} onChange={(v) => setParent((p) => ({ ...p, phone: v }))} />}
                    {forParent.includes("city_state") && <Text id="qd-city" label="City, state" autoComplete="address-level2" value={parent.cityState} onChange={(v) => setParent((p) => ({ ...p, cityState: v }))} />}
                    {forParent.includes("zip") && <Text id="qd-zip" label="Zip code" autoComplete="postal-code" value={parent.zip} onChange={(v) => setParent((p) => ({ ...p, zip: v }))} />}
                    {perPerson.length > 0 &&
                      names.map((name, i) => (
                        <fieldset key={i} className={names.length > 1 ? "grid gap-4 border-t border-black/20 pt-4 first:border-t-0 first:pt-0" : "grid gap-4"}>
                          {names.length > 1 && <legend className="mb-3 font-mono text-xs font-semibold tracking-[0.15em] uppercase">{name}</legend>}
                          {perPerson.map((q) => person(i, q))}
                        </fieldset>
                      ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {error && (
          <p role="alert" className="mt-4 border border-black bg-[#fff1ee] px-4 py-3 text-sm font-medium text-ink">{error}</p>
        )}

        <button type="submit" disabled={pending} data-bcc-cta className={`${CTA} mt-5`}>
          {pending ? "Saving..." : "Save"}
        </button>
        <button type="button" onClick={() => onFinish(false)} className={`mt-1 flex min-h-11 w-full items-center justify-center text-sm font-semibold underline underline-offset-4 ${FOCUS}`}>
          Skip for now
        </button>
      </form>
    </div>
  );
}
