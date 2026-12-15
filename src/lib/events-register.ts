import { ATTENDEE_FIELDS, ATTENDEE_SELECTS, type AttendeeInput, type AttendeeSelectField } from "@/lib/events";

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
