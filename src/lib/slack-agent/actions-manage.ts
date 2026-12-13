// Step 2 actions: create and change things from Slack. Same shape as actions.ts
// (prepare builds the card, readCurrent feeds the stale check, execute calls the
// SAME admin-core function the admin screen calls). Nothing here writes through
// a path of its own. Every card names the brand and program it touches and states
// which emails go out, if any.

import { createCourseCore, hideCourseCore } from "@/lib/admin-core/course-create";
import { assignStudentTrackCore, removeStudentTrackCore, setStudentCohortCore } from "@/lib/admin-core/enrollment";
import { createEventCore, setEventStatusCore, validateEventInput, type EventStatus, type NewEventInput } from "@/lib/admin-core/events";
import { saveTrackOverviewCore } from "@/lib/admin-core/track-overview";
import { allowedProgramIdsForActor, assertStudentInActorProgram, assertTrackInActorProgram, resolveProgramForActor } from "@/app/dashboard/admin/actions-shared";
import { EVENT_TIMEZONES } from "@/lib/events";
import { toSlug } from "@/lib/programs/slug";
import { findCohort, findCourse, findEvent, findLearner, findProgram, programLabelById, type CourseRef } from "./resolve";
import type { ActionDef, Svc } from "./types";

export const DESCRIPTION_MAX = 500;
export const SESSIONS_MAX = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate(d: string): boolean {
  if (!DATE_RE.test(d)) return false;
  const dt = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === d;
}
const none = (v: string | null | undefined) => (v ? v : "(none)");
const NO_ACCESS_PROGRAM = "You don't have access to that program.";
const NO_ACCESS_COURSE = "You don't have access to that course.";

const niceDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const niceTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const tzShort: Record<string, string> = { "America/New_York": "ET", "America/Chicago": "CT", "America/Denver": "MT", "America/Los_Angeles": "PT", "America/Nassau": "ET (Nassau)" };

// ── 1. Create a DRAFT course ────────────────────────────────────────────────
const courseExists = async (svc: Svc, programId: string, trackSlug: string) => {
  const { data } = await svc.from("track_overrides").select("track_slug").eq("program_id", programId).eq("track_slug", trackSlug).limit(1);
  return ((data as unknown[] | null)?.length ?? 0) > 0;
};

export const courseCreate: ActionDef = {
  kind: "course_create",
  capability: "manage_students",
  async prepare(actor, intent, today) {
    const name = intent.title?.trim();
    if (!name) return { ok: false, ask: "What should the course be called?" };
    if (!intent.program) return { ok: false, ask: "Which program should the course go in?" };
    const professor = intent.professor?.trim();
    if (!professor) return { ok: false, ask: "Who is the professor?" };
    const dates = [...new Set(intent.sessionDates ?? [])].sort();
    if (dates.length === 0) return { ok: false, ask: "Which dates are the sessions? (For example, Jan 12, Jan 19, Jan 26.)" };
    if (dates.length > SESSIONS_MAX) return { ok: false, ask: `That's ${dates.length} sessions. I create at most ${SESSIONS_MAX}; add the rest in Admin.` };
    const bad = dates.find((d) => !validDate(d));
    if (bad) return { ok: false, ask: `I read "${bad}" as a session date, which isn't a real date. Which date did you mean?` };
    const past = dates.find((d) => d < today);
    if (past) return { ok: false, ask: `${past} is in the past. Which date did you mean?` };
    const description = intent.description?.trim() || null;
    if (description && description.length > DESCRIPTION_MAX) return { ok: false, ask: `Keep the description under ${DESCRIPTION_MAX} characters.` };

    const program = await findProgram(actor.svc, intent.program);
    if (!program.ok) return program;
    const p = program.value;
    try {
      await resolveProgramForActor(actor, actor.svc, p.slug);
    } catch {
      return { ok: false, ask: NO_ACCESS_PROGRAM };
    }
    const slug = toSlug(name);
    if (!slug) return { ok: false, ask: "I couldn't make a web address from that name. Try a name with letters in it." };
    if (await courseExists(actor.svc, p.id, slug)) return { ok: false, ask: `${p.name} already has a course named "${name}" (${slug}). Pick a different name.` };

    return {
      ok: true,
      proposal: {
        kind: "course_create",
        target: { programId: p.id, programSlug: p.slug, trackSlug: slug, courseName: name, scope: p.label },
        proposed: { professor, description, dates },
        before: null,
        title: `New draft course in ${p.label}`,
        rows: [
          { label: "Course", current: "(new)", next: name },
          { label: "Professor", current: "(new)", next: professor },
          { label: "Description", current: "(new)", next: none(description) },
          { label: "Sessions", current: "(new)", next: `${dates.length}: ${dates.map(niceDate).join("; ")}` },
        ],
        note: "Created hidden (a draft): learners cannot see it, and its landing page stays unpublished. Session topics start as Session 1, 2, ... until you change them. It is never published from here until you ask. No email is sent.",
      },
    };
  },
  async readCurrent(actor, t) {
    return (await courseExists(actor.svc, t.programId as string, t.trackSlug as string)) ? "exists" : null;
  },
  resourceFor: (t) => `track_overrides:${t.trackSlug}:create`,
  describeValue: () => "a course with that name now exists in this program",
  async execute(actor, t, p) {
    const dates = p.dates as string[];
    const slug = t.trackSlug as string;
    const programSlug = t.programSlug as string;
    const res = await createCourseCore(actor, { name: t.courseName as string, instructor: p.professor as string, totalWeeks: dates.length, sessionsPerWeek: 1, programSlug });
    if (!res.success) return { ok: false, error: res.error, notWritten: true };
    // Hide FIRST, so the course is never visible half-built.
    const hid = await hideCourseCore(actor, programSlug, slug);
    if (!hid.success) {
      return { ok: false, error: `The course was created but I could not hide it, so learners may see it. Hide it in Admin → Manage Courses (${slug}).` };
    }
    try {
      await saveTrackOverviewCore(
        actor,
        slug,
        {
          description: (p.description as string | null) ?? undefined,
          start_date: dates[0],
          week_summaries: dates.map((d, i) => ({ week: i + 1, topic: `Session ${i + 1}`, icon: "📅", date: d })),
        },
        programSlug,
      );
    } catch {
      return { ok: false, error: `The course was created and hidden, but I could not save its description and sessions. Finish it in Admin → Manage Courses (${slug}).` };
    }
    return {
      ok: true,
      summary: `Created the draft course ${t.courseName} in ${t.scope}. It is hidden until you publish it.`,
      programId: t.programId as string,
      before: null,
      after: { slug, hidden: true, sessions: dates.length },
      rowCount: 1,
    };
  },
};

// ── 2. Create an event ──────────────────────────────────────────────────────
const eventExists = async (svc: Svc, programId: string, slug: string) => {
  const { data } = await svc.from("events").select("id").eq("program_id", programId).eq("slug", slug).limit(1);
  return ((data as unknown[] | null)?.length ?? 0) > 0;
};

type EventProposed = {
  title: string;
  slug: string;
  description: string | null;
  date: string;
  startTime: string;
  endTime: string | null;
  timezone: string;
  location: string | null;
  joinUrl: string | null;
  capacity: number | null;
  format: "virtual" | "in_person" | "hybrid" | null;
  coverImageUrl: string | null;
  status: EventStatus;
};

/** The admin form's defaults for everything the message did not mention. */
const toEventInput = (e: EventProposed): NewEventInput => ({
  title: e.title,
  slug: e.slug,
  description: e.description ?? "",
  date: e.date,
  startTime: e.startTime,
  endTime: e.endTime ?? "",
  timezone: e.timezone,
  location: e.location ?? "",
  joinUrl: e.joinUrl ?? "",
  capacity: e.capacity == null ? "" : String(e.capacity),
  maxAttendees: "5",
  waitlistEnabled: true,
  showRemainingSeats: true,
  hiddenQuestions: [],
  status: e.status,
  coverImageUrl: e.coverImageUrl ?? "",
  organizerName: "",
  format: e.format ?? "",
  categories: "",
  ageMin: "",
  ageMax: "",
});

export const eventCreate: ActionDef = {
  kind: "event_create",
  capability: "manage_students",
  async prepare(actor, intent, today) {
    const title = intent.title?.trim();
    if (!title) return { ok: false, ask: "What is the event called?" };
    if (!intent.program) return { ok: false, ask: "Which program is the event for?" };
    if (!intent.date) return { ok: false, ask: "What date is the event?" };
    if (!validDate(intent.date)) return { ok: false, ask: `I read the date as "${intent.date}", which isn't a real date. What date did you mean?` };
    if (intent.date < today) return { ok: false, ask: `${intent.date} is in the past. Which date did you mean?` };
    if (!intent.time) return { ok: false, ask: "What time does it start?" };
    if (!TIME_RE.test(intent.time)) return { ok: false, ask: `I couldn't read "${intent.time}" as a time. What time?` };
    if (intent.endTime && !TIME_RE.test(intent.endTime)) return { ok: false, ask: `I couldn't read "${intent.endTime}" as an end time. What time does it end?` };
    const location = intent.location?.trim() || null;
    const joinUrl = intent.joinUrl?.trim() || null;
    if (!location && !joinUrl && intent.format !== "virtual") return { ok: false, ask: "Where is it, or is it virtual?" };
    const timezone = intent.timezone ?? "America/New_York";
    if (!(EVENT_TIMEZONES as readonly string[]).includes(timezone)) return { ok: false, ask: "Which timezone? I can use Eastern, Central, Mountain, Pacific or Nassau." };
    const description = intent.description?.trim() || null;
    if (description && description.length > DESCRIPTION_MAX) return { ok: false, ask: `Keep the description under ${DESCRIPTION_MAX} characters.` };
    const coverImageUrl = intent.coverUrl?.trim() || null;
    if (coverImageUrl && coverImageUrl.length > 300) return { ok: false, ask: "That cover link is too long to confirm here. Add the cover in Admin instead." };

    const program = await findProgram(actor.svc, intent.program);
    if (!program.ok) return program;
    const p = program.value;
    try {
      await resolveProgramForActor(actor, actor.svc, p.slug);
    } catch {
      return { ok: false, ask: NO_ACCESS_PROGRAM };
    }
    const slug = toSlug(title).slice(0, 64).replace(/-$/, "");
    const proposed: EventProposed = {
      title,
      slug,
      description,
      date: intent.date,
      startTime: intent.time,
      endTime: intent.endTime ?? null,
      timezone,
      location,
      joinUrl,
      capacity: intent.capacity ?? null,
      format: intent.format ?? (location ? null : "virtual"),
      coverImageUrl,
      status: intent.openNow === true ? "open" : "draft",
    };
    // Same validation the admin form runs, so a bad value is a question here and not a failure later.
    const v = validateEventInput(toEventInput(proposed));
    if (!v.ok) return { ok: false, ask: v.error };
    if (await eventExists(actor.svc, p.id, slug)) return { ok: false, ask: `${p.name} already has an event with the address "${slug}". Use a different title.` };

    const open = proposed.status === "open";
    const when = `${niceDate(proposed.date)}, ${niceTime(proposed.startTime)}${proposed.endTime ? ` to ${niceTime(proposed.endTime)}` : ""} ${tzShort[timezone] ?? timezone}`;
    return {
      ok: true,
      proposal: {
        kind: "event_create",
        target: { programId: p.id, programSlug: p.slug, scope: p.label },
        proposed: proposed as unknown as Record<string, unknown>,
        before: null,
        title: `New event in ${p.label}`,
        rows: [
          { label: "Event", current: "(new)", next: title },
          { label: "When", current: "(new)", next: when },
          { label: "Where", current: "(new)", next: location ?? (joinUrl ? `Virtual (${joinUrl})` : "Virtual") },
          { label: "Seats", current: "(new)", next: proposed.capacity ? String(proposed.capacity) : "Unlimited" },
          { label: "Status", current: "(new)", next: open ? "Open for registration" : "Draft" },
        ],
        note: open
          ? "Registration is open to the public as soon as you confirm. No email is sent."
          : "Created as a draft: families cannot register until you open it (ask me to open the event). No email is sent.",
      },
    };
  },
  async readCurrent(actor, t, p) {
    return (await eventExists(actor.svc, t.programId as string, p.slug as string)) ? "exists" : null;
  },
  resourceFor: (t) => `events:${t.programSlug}:create`,
  describeValue: () => "an event with that address now exists in this program",
  async execute(actor, t, p) {
    const res = await createEventCore(actor, t.programSlug as string, toEventInput(p as unknown as EventProposed));
    if (!res.ok) return { ok: false, error: res.error, notWritten: true };
    return {
      ok: true,
      summary: `Created the event ${p.title} in ${t.scope} as ${p.status === "open" ? "open for registration" : "a draft"}.`,
      programId: t.programId as string,
      before: null,
      after: { id: res.id, status: p.status },
      rowCount: 1,
    };
  },
};

// ── 3. Publish, unpublish or close an event ─────────────────────────────────
const STATUS_WORDS: Record<string, EventStatus> = { open: "open", publish: "open", draft: "draft", unpublish: "draft", closed: "closed", close: "closed" };
const STATUS_EFFECT: Record<EventStatus, string> = {
  open: "Families can register on the public event page as soon as you confirm. If it has a waitlist and open seats, waitlist offers go out on the next hourly run. No other email is sent.",
  draft: "Families can no longer register. Existing registrations are kept. No email is sent.",
  closed: "Registration closes. Existing registrations are kept. No email is sent.",
};
const STATUS_LABEL: Record<EventStatus, string> = { open: "Open", draft: "Draft", closed: "Closed" };

const eventStatusOf = async (svc: Svc, id: string): Promise<EventStatus | null> => {
  const { data } = await svc.from("events").select("status").eq("id", id).maybeSingle();
  return ((data as { status: EventStatus } | null)?.status) ?? null;
};

export const eventStatus: ActionDef = {
  kind: "event_status",
  capability: "manage_students",
  async prepare(actor, intent) {
    if (!intent.event) return { ok: false, ask: "Which event?" };
    const want = STATUS_WORDS[(intent.value ?? "").toLowerCase()];
    if (!want) return { ok: false, ask: "Should I open it, set it back to draft, or close registration?" };
    const ev = await findEvent(actor.svc, intent.event);
    if (!ev.ok) return ev;
    const e = ev.value;
    const allowed = allowedProgramIdsForActor(actor);
    if (allowed && !allowed.includes(e.program_id)) return { ok: false, ask: "You don't have access to that event." };
    if (e.status === want) return { ok: false, ask: `${e.title} is already ${STATUS_LABEL[want].toLowerCase()}. Nothing to change.` };
    return {
      ok: true,
      proposal: {
        kind: "event_status",
        target: { programId: e.program_id, eventId: e.id, eventTitle: e.title, scope: e.label },
        proposed: { status: want },
        before: e.status,
        title: `${e.title} (${e.label})`,
        rows: [{ label: "Status", current: STATUS_LABEL[e.status], next: STATUS_LABEL[want] }],
        note: STATUS_EFFECT[want],
      },
    };
  },
  readCurrent: (actor, t) => eventStatusOf(actor.svc, t.eventId as string),
  resourceFor: (t) => `events:${t.eventId}:status`,
  describeValue: (cur) => (cur ? `the event is now ${STATUS_LABEL[cur as EventStatus].toLowerCase()}` : "the event no longer exists"),
  async execute(actor, t, p) {
    const before = await eventStatusOf(actor.svc, t.eventId as string);
    const res = await setEventStatusCore(actor, t.eventId as string, p.status as EventStatus);
    if (!res.ok) return { ok: false, error: res.error ?? "Could not change the event.", notWritten: true };
    return {
      ok: true,
      summary: `${t.eventTitle} is now ${STATUS_LABEL[p.status as EventStatus].toLowerCase()}.`,
      programId: t.programId as string,
      before,
      after: p.status,
      rowCount: 1,
    };
  },
};

// ── 4. Enroll, unenroll, move between courses or cohorts ────────────────────
type Op = "enroll" | "unenroll" | "move" | "cohort";
type CourseT = { programId: string; programSlug: string; trackSlug: string; name: string; scope: string };

const enrolledIn = async (svc: Svc, studentId: string, trackSlug: string) => {
  const { data } = await svc.from("student_tracks").select("track_slug").eq("student_id", studentId).eq("track_slug", trackSlug).limit(1);
  return ((data as unknown[] | null)?.length ?? 0) > 0;
};
const cohortOf = async (svc: Svc, studentId: string): Promise<string | null> => {
  const { data } = await svc.from("students").select("cohort_id").eq("id", studentId).maybeSingle();
  return ((data as { cohort_id: string | null } | null)?.cohort_id) ?? null;
};

async function courseTarget(svc: Svc, c: CourseRef): Promise<CourseT> {
  return { programId: c.programId, programSlug: c.programSlug, trackSlug: c.trackSlug, name: c.name, scope: await programLabelById(svc, c.programId) };
}

export const enrollment: ActionDef = {
  kind: "enrollment",
  capability: "manage_students",
  async prepare(actor, intent) {
    const op = intent.op as Op | null | undefined;
    if (!op || !["enroll", "unenroll", "move", "cohort"].includes(op)) return { ok: false, ask: "Should I enroll them, remove them, move them to another course, or move them to another cohort?" };
    if (!intent.person) return { ok: false, ask: "Which learner? An email is best." };
    if (!intent.course) return { ok: false, ask: op === "move" ? "Which course are they in now?" : "Which course?" };
    if (op === "move" && !intent.toCourse) return { ok: false, ask: "Which course should they move to?" };
    if (op === "cohort" && !intent.cohort) return { ok: false, ask: "Which cohort should they move to?" };

    const who = await findLearner(actor.svc, intent.person);
    if (!who.ok) return who;
    const learner = who.value;
    try {
      await assertStudentInActorProgram(actor, actor.svc, learner.id);
    } catch {
      return { ok: false, ask: "You don't have access to that learner." };
    }
    const from = await findCourse(actor.svc, intent.course);
    if (!from.ok) return from;
    let to: CourseRef | null = null;
    if (op === "move") {
      const r = await findCourse(actor.svc, intent.toCourse as string);
      if (!r.ok) return r;
      to = r.value;
      if (to.trackSlug === from.value.trackSlug) return { ok: false, ask: "Those are the same course. Which course should they move to?" };
    }
    try {
      await assertTrackInActorProgram(actor, actor.svc, from.value.trackSlug);
      if (to) await assertTrackInActorProgram(actor, actor.svc, to.trackSlug);
    } catch {
      return { ok: false, ask: NO_ACCESS_COURSE };
    }
    const f = await courseTarget(actor.svc, from.value);
    const t2 = to ? await courseTarget(actor.svc, to) : null;
    const inFrom = await enrolledIn(actor.svc, learner.id, f.trackSlug);
    const inTo = t2 ? await enrolledIn(actor.svc, learner.id, t2.trackSlug) : false;
    const label = (c: CourseT) => `${c.name} (${c.scope})`;
    const target = { studentId: learner.id, learnerName: learner.name, email: learner.email, from: f, to: t2 };

    if (op === "enroll") {
      if (inFrom) return { ok: false, ask: `${learner.name} is already enrolled in ${f.name}. Nothing to change.` };
      return {
        ok: true,
        proposal: {
          kind: "enrollment",
          target,
          proposed: { op },
          before: { from: false, to: false },
          title: `Enroll ${learner.name}`,
          rows: [{ label: learner.email, current: `Not in ${label(f)}`, next: `Enrolled in ${label(f)}` }],
          note: "No email is sent: they see the course the next time they open their dashboard. This does not touch the signup allowlist.",
        },
      };
    }
    if (op === "unenroll") {
      if (!inFrom) return { ok: false, ask: `${learner.name} is not enrolled in ${f.name}. Nothing to change.` };
      return {
        ok: true,
        proposal: {
          kind: "enrollment",
          target,
          proposed: { op },
          before: { from: true, to: false },
          title: `Unenroll ${learner.name}`,
          rows: [{ label: learner.email, current: `Enrolled in ${label(f)}`, next: `Not in ${label(f)}` }],
          note: "Removes the enrollment and their signup allowlist entry for this course, so signing in does not re-add them. Their progress and attendance records stay. No email is sent.",
        },
      };
    }
    if (op === "move" && t2) {
      if (!inFrom) return { ok: false, ask: `${learner.name} is not enrolled in ${f.name}, so there is nothing to move.` };
      if (inTo) return { ok: false, ask: `${learner.name} is already enrolled in ${t2.name}. Nothing to move.` };
      return {
        ok: true,
        proposal: {
          kind: "enrollment",
          target,
          proposed: { op },
          before: { from: true, to: false },
          title: `Move ${learner.name}`,
          rows: [{ label: learner.email, current: `In ${label(f)}`, next: `In ${label(t2)}` }],
          note: "Enrolls them in the new course, then removes them from the old one, including their signup allowlist entry for it. Their progress and attendance records stay with the old course. No email is sent.",
        },
      };
    }
    // cohort
    if (!inFrom) return { ok: false, ask: `${learner.name} is not enrolled in ${f.name}, so I can't place them in one of its cohorts.` };
    const cohort = await findCohort(actor.svc, f.programId, f.trackSlug, intent.cohort as string);
    if (!cohort.ok) return cohort;
    const current = await cohortOf(actor.svc, learner.id);
    if (current === cohort.value.id) return { ok: false, ask: `${learner.name} is already in ${cohort.value.name}. Nothing to change.` };
    return {
      ok: true,
      proposal: {
        kind: "enrollment",
        target: { ...target, cohortId: cohort.value.id, cohortName: cohort.value.name },
        proposed: { op },
        before: current,
        title: `Move ${learner.name} to ${cohort.value.name}`,
        rows: [{ label: `${learner.email}, ${label(f)}`, current: current ? "Another cohort" : "No cohort", next: cohort.value.name }],
        note: "Changes their cohort only. No email is sent.",
      },
    };
  },
  async readCurrent(actor, t, p) {
    const sid = t.studentId as string;
    if (p.op === "cohort") return cohortOf(actor.svc, sid);
    const from = t.from as CourseT;
    const to = t.to as CourseT | null;
    return { from: await enrolledIn(actor.svc, sid, from.trackSlug), to: to ? await enrolledIn(actor.svc, sid, to.trackSlug) : false };
  },
  resourceFor: (t) => `student_tracks:${t.studentId}`,
  describeValue(cur) {
    if (cur && typeof cur === "object") {
      const c = cur as { from: boolean; to: boolean };
      return `their enrollment changed (${c.from ? "enrolled" : "not enrolled"} in the first course, ${c.to ? "enrolled" : "not enrolled"} in the second)`;
    }
    return cur ? "their cohort changed" : "they have no cohort now";
  },
  async execute(actor, t, p) {
    const sid = t.studentId as string;
    const from = t.from as CourseT;
    const to = t.to as CourseT | null;
    const name = t.learnerName as string;
    const op = p.op as Op;
    if (op === "enroll") await assignStudentTrackCore(actor, sid, from.trackSlug, from.programSlug);
    else if (op === "unenroll") await removeStudentTrackCore(actor, sid, from.trackSlug, from.programSlug);
    else if (op === "move" && to) {
      // Add first, remove second: a failure between them leaves them enrolled in both, never in neither.
      await assignStudentTrackCore(actor, sid, to.trackSlug, to.programSlug);
      await removeStudentTrackCore(actor, sid, from.trackSlug, from.programSlug);
    } else if (op === "cohort") await setStudentCohortCore(actor, sid, t.cohortId as string);
    const summary = {
      enroll: `Enrolled ${name} in ${from.name}.`,
      unenroll: `Removed ${name} from ${from.name}.`,
      move: `Moved ${name} from ${from.name} to ${to?.name}.`,
      cohort: `Moved ${name} to ${t.cohortName} in ${from.name}.`,
    }[op];
    return {
      ok: true,
      summary,
      programId: from.programId,
      before: { op, course: from.trackSlug },
      after: { op, course: (op === "move" ? to?.trackSlug : from.trackSlug) ?? null },
      rowCount: op === "move" ? 2 : 1,
    };
  },
};
