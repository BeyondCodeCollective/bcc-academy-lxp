// Event management (phase 1). Shared constants, types, and formatting only:
// this file is imported by client components, so no server imports here.
// An event registration is one parent/guardian plus one attendee row per child.
// Attendees are NOT accounts: nothing here touches the students table.

export type EventRow = {
  id: string;
  program_id: string;
  slug: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  location: string | null;
  join_url: string | null;
  capacity: number | null;
  max_attendees_per_registration: number;
  status: "draft" | "open" | "closed";
  waitlist_enabled: boolean;
  show_remaining_seats: boolean;
  hidden_questions: string[];
  offer_window_hours: number;
  cover_image_url: string | null;
  organizer_name: string | null;
  format: EventFormat | null;
  categories: string[];
  age_min: number | null;
  age_max: number | null;
  /** Optional outside button: label and URL (https or mailto). When set, the event takes no registrations here. */
  cta_label?: string | null;
  cta_url?: string | null;
};

/** Button text for an event's own call to action: its label when set (with or without an outside link), else null. */
export function eventCtaLabel(e: { cta_label?: string | null; cta_url?: string | null }): string | null {
  return e.cta_label?.trim() || (e.cta_url ? "Learn more" : null);
}

/** True when the label sounds like a list ("Join the waitlist", "Express interest"), so copy should not promise a seat. */
export function isListCta(label: string | null | undefined): boolean {
  return /wait ?list|interest|notify|\blist\b/i.test(label ?? "");
}

export type EventFormat = "virtual" | "in_person" | "hybrid";
export const EVENT_FORMATS: { value: EventFormat; label: string }[] = [
  { value: "virtual", label: "Virtual" },
  { value: "in_person", label: "In person" },
  { value: "hybrid", label: "Hybrid" },
];

export const EVENT_COLUMNS =
  "id, program_id, slug, title, description, starts_at, ends_at, timezone, location, join_url, capacity, max_attendees_per_registration, status, waitlist_enabled, show_remaining_seats, hidden_questions, offer_window_hours, cover_image_url, organizer_name, format, categories, age_min, age_max, cta_label, cta_url";

/** Optional registration questions an admin can switch off per event. Names,
 *  email and date of birth are not listed: they are always asked. */
export const EVENT_OPTIONAL_QUESTIONS = [
  { key: "phone", label: "Parent cell phone" },
  { key: "city_state", label: "City, state" },
  { key: "zip", label: "Zip code" },
  { key: "grade", label: "Current grade" },
  { key: "school_name", label: "School name" },
  { key: "school_type", label: "School type" },
  { key: "gender", label: "Gender" },
  { key: "race_ethnicity", label: "Race / ethnicity" },
  { key: "tshirt_size", label: "T-shirt size" },
  { key: "experience_level", label: "Coding experience" },
  { key: "emergency_contact", label: "Emergency contact (name and phone)" },
  { key: "allergies", label: "Food allergies or restrictions" },
  { key: "eligibility", label: "Support eligibility (BGC)" },
] as const;

/** Questions only the Black Girls Code program asks. Hidden for every other program. */
const BGC_ONLY_QUESTIONS: readonly string[] = ["eligibility"];

/** The optional questions an admin can toggle for a program of this org. */
export function optionalQuestionsFor(isBgc: boolean) {
  return EVENT_OPTIONAL_QUESTIONS.filter((q) => isBgc || !BGC_ONLY_QUESTIONS.includes(q.key));
}

/** hidden_questions plus the program-restricted ones, so an old row with a
 *  restricted question still enabled never shows it on a non-BGC event. */
export function effectiveHiddenQuestions(hidden: string[] | null | undefined, isBgc: boolean): string[] {
  const base = hidden ?? [];
  return isBgc ? base : [...new Set([...base, ...BGC_ONLY_QUESTIONS])];
}

export const EVENT_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Nassau",
] as const;

export const ATTENDEE_STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmed",
  waitlisted: "Waitlisted",
  offered: "Seat offered",
  expired: "Offer expired",
  cancelled: "Cancelled",
  attended: "Attended",
};

// Per-attendee fields, mirroring the participant block BGC already asks for on
// Hivebrite so the roster carries the same information on day one.
export const ATTENDEE_SELECTS = {
  grade: ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "Not in school"],
  school_type: ["Public", "Charter", "Private", "Homeschool", "Other"],
  gender: ["Girl / Woman", "Boy / Man", "Non-binary", "Prefer to self-describe", "Prefer not to say"],
  race_ethnicity: [
    "Black or African American",
    "Hispanic or Latino/a",
    "Asian",
    "Native American or Alaska Native",
    "Native Hawaiian or Pacific Islander",
    "White",
    "Two or more races",
    "Prefer not to say",
  ],
  tshirt_size: ["Youth S", "Youth M", "Youth L", "Adult S", "Adult M", "Adult L", "Adult XL", "Adult 2XL"],
  experience_level: ["No experience yet", "A little (tried a few lessons)", "Some (built a small project)", "A lot (codes regularly)"],
  eligibility: [
    "Free or reduced-price lunch",
    "SNAP, TANF, or WIC",
    "Title I school",
    "None of these",
    "Prefer not to say",
  ],
} as const;

export type AttendeeSelectField = keyof typeof ATTENDEE_SELECTS;

export const ATTENDEE_TEXT_FIELDS = [
  "first_name",
  "last_name",
  "date_of_birth",
  "school_name",
  "allergies",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const;

export type AttendeeField = (typeof ATTENDEE_TEXT_FIELDS)[number] | AttendeeSelectField;

export type AttendeeInput = Record<AttendeeField, string>;

export const ATTENDEE_FIELDS: AttendeeField[] = [
  ...ATTENDEE_TEXT_FIELDS,
  ...(Object.keys(ATTENDEE_SELECTS) as AttendeeSelectField[]),
];

export function emptyAttendee(): AttendeeInput {
  return Object.fromEntries(ATTENDEE_FIELDS.map((f) => [f, ""])) as AttendeeInput;
}

const DAY_MS = 86_400_000;

/**
 * Date-only rule: an event is date-only when it starts at exactly 12:00 AM in its own timezone and
 * runs at least one full day (a month-long program, a week). A time of day means nothing for those.
 */
export function isDateOnlyEvent(startsAt: string, endsAt: string | null, timezone: string): boolean {
  if (!endsAt) return false;
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const midnight = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  }).format(start);
  return midnight === "00:00:00" && end.getTime() - start.getTime() >= DAY_MS - 3_600_000;
}

/** "Jan 1 to Feb 1", "Week of Jan 18" or "Friday, January 1" for a date-only event, in its own timezone. */
function formatDateOnlyWhen(startsAt: string, endsAt: string, timezone: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const short = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: timezone });
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (days <= 1) {
    return start.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: timezone });
  }
  if (days === 7) return `Week of ${short(start)}`;
  return `${short(start)} to ${short(end)}`;
}

/** "Saturday, November 7 · 9:00 AM – 11:00 AM PST", in the event's own timezone. Date-only events show dates, never a time. */
export function formatEventWhen(startsAt: string, endsAt: string | null, timezone: string): string {
  if (isDateOnlyEvent(startsAt, endsAt, timezone)) return formatDateOnlyWhen(startsAt, endsAt as string, timezone);
  const start = new Date(startsAt);
  const date = start.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: timezone,
  });
  const time = (d: Date, withZone: boolean) =>
    d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
      ...(withZone ? { timeZoneName: "short" } : {}),
    });
  if (!endsAt) return `${date} · ${time(start, true)}`;
  const end = new Date(endsAt);
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: timezone });
  if (day(start) !== day(end)) {
    // Camps and series span days, and DST can change the zone label between start and end.
    const endDate = end.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: timezone });
    return `${date} · ${time(start, true)} – ${endDate} · ${time(end, true)}`;
  }
  return `${date} · ${time(start, false)} – ${time(end, true)}`;
}
