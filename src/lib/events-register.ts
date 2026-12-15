import { ATTENDEE_FIELDS, ATTENDEE_SELECTS, type AttendeeField, type AttendeeInput, type AttendeeSelectField } from "@/lib/events";

// Attendee validation shared by both public registration actions (the full form
// and the BCC one), so the two can never disagree about what a valid attendee is.

const DOB_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ParsedAttendees = { ok: true; attendees: AttendeeInput[] } | { ok: false; error: string };

/** Trim, cap and validate raw attendee input against the event's per-registration limit. */
export function parseAttendees(raw: AttendeeInput[], max: number): ParsedAttendees {
  if (!Array.isArray(raw) || raw.length < 1) return { ok: false, error: "Add at least one attendee." };
  if (raw.length > max) return { ok: false, error: `You can register up to ${max} attendees at a time.` };

  const attendees: AttendeeInput[] = [];
  for (const [i, row] of raw.entries()) {
    const a = Object.fromEntries(
      ATTENDEE_FIELDS.map((f) => [f, String(row?.[f] ?? "").trim().slice(0, 200)]),
    ) as AttendeeInput;
    const n = i + 1;
    if (!a.first_name || !a.last_name) return { ok: false, error: `Attendee ${n}: enter a first and last name.` };
    if (!DOB_RE.test(a.date_of_birth) || Number.isNaN(Date.parse(a.date_of_birth)) || a.date_of_birth > new Date().toISOString().slice(0, 10)) {
      return { ok: false, error: `Attendee ${n}: enter a date of birth.` };
    }
    for (const field of Object.keys(ATTENDEE_SELECTS) as AttendeeSelectField[]) {
      const allowed: readonly string[] = ATTENDEE_SELECTS[field];
      if (a[field] && !allowed.includes(a[field])) return { ok: false, error: `Attendee ${n}: pick an option from the list.` };
    }
    attendees.push(a);
  }
  return { ok: true, attendees };
}

// Step two of the BCC form ("Help us get to know you") saves the optional answers onto
// the registration made in step one. Which questions exist, and how they are grouped
// for display, lives here so the form, the action and the tests agree.

export type QuestionGroup = {
  key: string;
  title: string;
  /** Question keys from EVENT_OPTIONAL_QUESTIONS that belong to this group. */
  questions: string[];
};

export const QUESTION_GROUPS: QuestionGroup[] = [
  { key: "contact", title: "How to reach you", questions: ["phone", "city_state", "zip"] },
  { key: "about", title: "About you", questions: ["gender", "race_ethnicity", "tshirt_size", "experience_level"] },
  { key: "school", title: "School", questions: ["grade", "school_name", "school_type"] },
  { key: "safety", title: "Emergency and allergies", questions: ["emergency_contact", "allergies"] },
  { key: "support", title: "Support", questions: ["eligibility"] },
];

/** Questions stored on the registration (asked once, of the registrant). */
export const REGISTRATION_QUESTIONS = ["phone", "city_state", "zip"] as const;

/** Attendee columns a question writes to. */
const QUESTION_FIELDS: Record<string, AttendeeField[]> = {
  grade: ["grade"],
  school_name: ["school_name"],
  school_type: ["school_type"],
  gender: ["gender"],
  race_ethnicity: ["race_ethnicity"],
  tshirt_size: ["tshirt_size"],
  experience_level: ["experience_level"],
  emergency_contact: ["emergency_contact_name", "emergency_contact_phone"],
  allergies: ["allergies"],
  eligibility: ["eligibility"],
};

/** The groups that still have at least one question ticked in admin. */
export function visibleGroups(hidden: string[]): QuestionGroup[] {
  return QUESTION_GROUPS.map((g) => ({ ...g, questions: g.questions.filter((q) => !hidden.includes(q)) })).filter(
    (g) => g.questions.length > 0,
  );
}

/** Attendee columns the admin left on. */
export function allowedAttendeeFields(hidden: string[]): AttendeeField[] {
  return Object.entries(QUESTION_FIELDS)
    .filter(([q]) => !hidden.includes(q))
    .flatMap(([, fields]) => fields);
}

/** Trim, cap and validate one person's answers, keeping only the allowed, non-empty fields. */
export function parseAnswers(
  raw: Partial<AttendeeInput> | undefined,
  allowed: AttendeeField[],
): { ok: true; answers: Partial<AttendeeInput> } | { ok: false; error: string } {
  const answers: Partial<AttendeeInput> = {};
  for (const f of allowed) {
    const v = String(raw?.[f] ?? "").trim().slice(0, 200);
    if (!v) continue;
    if (f in ATTENDEE_SELECTS && !(ATTENDEE_SELECTS[f as AttendeeSelectField] as readonly string[]).includes(v)) {
      return { ok: false, error: "Pick an option from the list." };
    }
    answers[f] = v;
  }
  return { ok: true, answers };
}
