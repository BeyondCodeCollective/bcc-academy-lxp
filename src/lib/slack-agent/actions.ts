// The fixed list of things the Slack agent can change. Each action is a thin
// adapter: resolve the target, show current vs new, and on Confirm call the SAME
// core function the admin screen calls (src/lib/admin-core). To add an action (or
// a Payload adapter, see docs/slack/setup.md) add an entry here; nothing else
// in the transport or confirm flow changes.

import { postAnnouncement } from "@/lib/admin-core/announcements";
import { addAllowedEmailsCore, readAllowlistMatches } from "@/lib/admin-core/allowlist";
import {
  LANDING_COPY_FIELDS,
  LANDING_COPY_MAX,
  readLandingCopy,
  updateLandingCopyCore,
  type LandingCopyField,
} from "@/lib/admin-core/landing-copy";
import { saveTrackOverviewCore, StaleWriteError } from "@/lib/admin-core/track-overview";
import { parseEmailList } from "@/app/dashboard/admin/allowlist/actions";
import { assertLandingPageInActorProgram, assertTrackInActorProgram } from "@/app/dashboard/admin/actions-shared";
import { truncate } from "@/lib/ta-changes";
import { hideCourseCore, showCourseCore } from "@/lib/admin-core/course-create";
import { courseCreate, enrollment, eventCreate, eventStatus } from "./actions-manage";
import { findCourse, findLandingPage, programLabelById, type WeekSummary } from "./resolve";
import type { ActionDef, ActionKind, Svc } from "./types";

const ANNOUNCEMENT_HOURS = 72; // the admin form's default
export const ANNOUNCEMENT_MAX = 1200;
export const ALLOWLIST_MAX_EMAILS = 30;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate(d: string): boolean {
  if (!DATE_RE.test(d)) return false;
  const dt = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === d;
}

async function readWeekSummaries(
  svc: Svc,
  programId: string,
  trackSlug: string,
): Promise<{ weeks: WeekSummary[]; updatedAt: string | null } | null> {
  const { data } = await svc
    .from("track_overrides")
    .select("week_summaries, updated_at")
    .eq("program_id", programId)
    .eq("track_slug", trackSlug)
    .maybeSingle();
  const row = data as { week_summaries: WeekSummary[] | null; updated_at: string | null } | null;
  return row && Array.isArray(row.week_summaries) ? { weeks: row.week_summaries, updatedAt: row.updated_at ?? null } : null;
}

const STALE_HINT = "someone edited this course";

const show = (v: string | null | undefined) => (v ? v : "(none)");

// ── 1. Session date or time ─────────────────────────────────────────────────
const sessionSchedule: ActionDef = {
  kind: "session_schedule",
  capability: "access_admin_panel",
  async prepare(actor, intent, today) {
    if (!intent.course) return { ok: false, ask: "Which course's session should I change?" };
    if (!intent.week) return { ok: false, ask: "Which session number? (For example, session 3.)" };
    if (!intent.date && !intent.time) return { ok: false, ask: "What should the new date or time be?" };
    if (intent.date && !validDate(intent.date)) return { ok: false, ask: `I read the date as "${intent.date}", which isn't a real date. What date did you mean?` };
    if (intent.date && intent.date < today) return { ok: false, ask: `${intent.date} is in the past. Which date did you mean?` };
    if (intent.time && !TIME_RE.test(intent.time)) return { ok: false, ask: `I couldn't read "${intent.time}" as a time. What time (Eastern)?` };

    const course = await findCourse(actor.svc, intent.course);
    if (!course.ok) return course;
    const c = course.value;
    try {
      await assertTrackInActorProgram(actor, actor.svc, c.trackSlug);
    } catch {
      return { ok: false, ask: "You don't have access to that course." };
    }
    const entry = c.weekSummaries?.find((w) => w.week === intent.week);
    if (!entry) {
      return {
        ok: false,
        ask: `${c.name} has no session ${intent.week} in its saved schedule, so I won't guess. Change it in Admin → Manage Courses.`,
      };
    }
    const before = { date: entry.date ?? null, time: entry.time ?? null };
    return {
      ok: true,
      proposal: {
        kind: "session_schedule",
        target: { programId: c.programId, programSlug: c.programSlug, trackSlug: c.trackSlug, courseName: c.name, week: intent.week },
        proposed: { date: intent.date ?? undefined, time: intent.time ?? undefined },
        before,
        title: `${c.name}, session ${intent.week}`,
        rows: [
          ...(intent.date ? [{ label: "Date", current: show(before.date), next: intent.date }] : []),
          ...(intent.time ? [{ label: "Time (Eastern)", current: show(before.time), next: intent.time }] : []),
        ],
        note: "Learners see the new date on their calendar and course page. No email is sent.",
      },
    };
  },
  async readCurrent(actor, t) {
    const ws = (await readWeekSummaries(actor.svc, t.programId as string, t.trackSlug as string))?.weeks;
    const e = ws?.find((w) => w.week === t.week);
    return e ? { date: e.date ?? null, time: e.time ?? null } : null;
  },
  resourceFor: (t) => `track_overrides:${t.trackSlug}:session${t.week}`,
  describeValue(cur) {
    const c = cur as { date: string | null; time: string | null } | null;
    return c ? `date ${show(c.date)}, time ${show(c.time)}` : "the session no longer exists in the schedule";
  },
  async execute(actor, t, p) {
    const read = await readWeekSummaries(actor.svc, t.programId as string, t.trackSlug as string);
    const ws = read?.weeks;
    const idx = ws?.findIndex((w) => w.week === t.week) ?? -1;
    if (!read || !ws || idx < 0) return { ok: false, error: "That session is no longer in the schedule.", notWritten: true };
    const old = ws[idx];
    const next: WeekSummary = {
      ...old,
      ...(p.date ? { date: p.date as string } : {}),
      ...(p.time ? { time: p.time as string } : {}),
    };
    const week_summaries = ws.map((w, i) => (i === idx ? next : w));
    try {
      // Compare-and-swap on updated_at: a concurrent edit makes this write refuse.
      await saveTrackOverviewCore(actor, t.trackSlug as string, { week_summaries }, t.programSlug as string, {
        expectedUpdatedAt: read.updatedAt,
      });
    } catch (e) {
      if (e instanceof StaleWriteError) {
        return {
          ok: false,
          notWritten: true,
          error: `This changed after I showed you the card (${STALE_HINT}), so I didn't apply it. Ask me again to see the new state.`,
        };
      }
      throw e;
    }
    return {
      ok: true,
      summary: `${t.courseName}, session ${t.week} is now ${next.date ?? "undated"}${next.time ? ` at ${next.time} ET` : ""}.`,
      programId: t.programId as string,
      before: { date: old.date ?? null, time: old.time ?? null },
      after: { date: next.date ?? null, time: next.time ?? null },
      rowCount: 1,
    };
  },
};

// ── 2. Announcement ─────────────────────────────────────────────────────────
async function newestAnnouncement(svc: Svc, programId: string, trackSlug: string) {
  const { data } = await svc
    .from("announcements")
    .select("id, message")
    .eq("program_id", programId)
    .eq("track_slug", trackSlug)
    .order("created_at", { ascending: false })
    .limit(1);
  const row = (data as { id: string; message: string }[] | null)?.[0];
  return row ? { id: row.id, message: row.message } : null;
}

const announcement: ActionDef = {
  kind: "announcement",
  capability: "access_admin_panel",
  async prepare(actor, intent) {
    if (!intent.course) return { ok: false, ask: "Which course should get the announcement?" };
    const message = intent.message?.trim();
    if (!message) return { ok: false, ask: "What should the announcement say?" };
    if (message.length > ANNOUNCEMENT_MAX) return { ok: false, ask: `That's ${message.length} characters. Keep announcements under ${ANNOUNCEMENT_MAX}.` };
    const course = await findCourse(actor.svc, intent.course);
    if (!course.ok) return course;
    const c = course.value;
    try {
      await assertTrackInActorProgram(actor, actor.svc, c.trackSlug);
    } catch {
      return { ok: false, ask: "You don't have access to that course." };
    }
    const latest = await newestAnnouncement(actor.svc, c.programId, c.trackSlug);
    return {
      ok: true,
      proposal: {
        kind: "announcement",
        target: { programId: c.programId, programSlug: c.programSlug, trackSlug: c.trackSlug, courseName: c.name },
        proposed: { message },
        before: latest?.id ?? null,
        title: `Announcement to ${c.name}`,
        rows: [{ label: "Announcement", current: latest ? `Latest: "${truncate(latest.message, 200)}"` : "(none yet)", next: message }],
        note: `Visible for ${ANNOUNCEMENT_HOURS} hours. This also emails and pushes to enrolled learners who haven't opted out, same as posting it in Admin.`,
      },
    };
  },
  async readCurrent(actor, t) {
    return (await newestAnnouncement(actor.svc, t.programId as string, t.trackSlug as string))?.id ?? null;
  },
  resourceFor: (t) => `announcements:${t.trackSlug}`,
  describeValue(cur) {
    return cur ? "a newer announcement has been posted to this course" : "no announcements";
  },
  async execute(actor, t, p) {
    const before = await newestAnnouncement(actor.svc, t.programId as string, t.trackSlug as string);
    await postAnnouncement(actor, {
      programSlug: t.programSlug as string,
      trackSlug: t.trackSlug as string,
      message: p.message as string,
      expiresAt: new Date(Date.now() + ANNOUNCEMENT_HOURS * 3600_000).toISOString(),
    });
    return {
      ok: true,
      summary: `Announcement posted to ${t.courseName}.`,
      programId: t.programId as string,
      before: before ? { id: before.id } : null,
      after: { message: p.message },
      rowCount: 1,
    };
  },
};

// ── 3. Allowlist add ────────────────────────────────────────────────────────
const allowlistAdd: ActionDef = {
  kind: "allowlist_add",
  capability: "manage_students",
  async prepare(actor, intent) {
    if (!intent.course) return { ok: false, ask: "Which course should these emails be added to?" };
    const emails = await parseEmailList((intent.emails ?? []).join("\n"));
    if (emails.length === 0) return { ok: false, ask: "I didn't find any email addresses. Which emails should I add?" };
    if (emails.length > ALLOWLIST_MAX_EMAILS) return { ok: false, ask: `That's ${emails.length} emails. I add at most ${ALLOWLIST_MAX_EMAILS} at a time; use Admin → Allowlist for bigger lists.` };
    const course = await findCourse(actor.svc, intent.course);
    if (!course.ok) return course;
    const c = course.value;
    try {
      await assertTrackInActorProgram(actor, actor.svc, c.trackSlug);
    } catch {
      return { ok: false, ask: "You don't have access to that course." };
    }
    const already = await readAllowlistMatches(actor.svc, c.trackSlug, emails);
    const toAdd = emails.filter((e) => !already.includes(e));
    if (toAdd.length === 0) return { ok: false, ask: `Everyone you listed is already on the ${c.name} allowlist. Nothing to change.` };
    return {
      ok: true,
      proposal: {
        kind: "allowlist_add",
        target: { programId: c.programId, trackSlug: c.trackSlug, courseName: c.name },
        proposed: { emails: toAdd, watched: emails },
        before: already,
        title: `Allowlist for ${c.name}`,
        rows: [
          {
            label: "Emails",
            current: already.length ? `Already on the list: ${already.join(", ")}` : "(none of these are on the list)",
            next: `Add ${toAdd.length}: ${toAdd.join(", ")}`,
          },
        ],
        note: "They can sign up and join this course. No invitation email is sent.",
      },
    };
  },
  async readCurrent(actor, t, p) {
    // Watch every email the card mentioned, so a change to any of them is "stale".
    return readAllowlistMatches(actor.svc, t.trackSlug as string, p.watched as string[]);
  },
  resourceFor: (t) => `allowed_signup_emails:${t.trackSlug}`,
  describeValue(cur) {
    const l = cur as string[];
    return l.length ? `${l.join(", ")} already on the allowlist` : "none of these emails on the allowlist";
  },
  async execute(actor, t, p) {
    const res = await addAllowedEmailsCore(actor, t.trackSlug as string, p.emails as string[]);
    return {
      ok: true,
      summary: `Added ${res.added.length} email${res.added.length === 1 ? "" : "s"} to the ${t.courseName} allowlist.`,
      programId: t.programId as string,
      before: { alreadyOnList: res.alreadyThere },
      after: { added: res.added },
      rowCount: res.added.length,
    };
  },
};

// ── 4. Landing page copy ────────────────────────────────────────────────────
const landingCopy: ActionDef = {
  kind: "landing_copy",
  capability: "manage_students",
  async prepare(actor, intent) {
    if (!intent.landingPage) return { ok: false, ask: "Which landing page?" };
    const fields = Object.keys(LANDING_COPY_FIELDS).join(", ");
    if (!intent.field || !(intent.field in LANDING_COPY_FIELDS)) return { ok: false, ask: `Which line should I change? I can edit: ${fields}.` };
    if (intent.value == null) return { ok: false, ask: "What should the new text be?" };
    const field = intent.field as LandingCopyField;
    const spec = LANDING_COPY_FIELDS[field];
    const value = intent.value.trim();
    if (spec.required && !value) return { ok: false, ask: `The ${spec.label} can't be empty. What should it say?` };
    if (value.length > LANDING_COPY_MAX) return { ok: false, ask: `Keep the ${spec.label} under ${LANDING_COPY_MAX} characters.` };
    const page = await findLandingPage(actor.svc, intent.landingPage);
    if (!page.ok) return page;
    const cur = await readLandingCopy(actor.svc, page.value.slug, field);
    if (!cur) return { ok: false, ask: "I couldn't load that landing page." };
    try {
      assertLandingPageInActorProgram(actor, cur.page);
    } catch {
      return { ok: false, ask: "You don't have access to that landing page." };
    }
    return {
      ok: true,
      proposal: {
        kind: "landing_copy",
        target: { slug: page.value.slug, programId: cur.page.program_id, field, pageName: page.value.headline },
        proposed: { value },
        before: cur.value,
        title: `Landing page: ${page.value.headline}`,
        rows: [{ label: spec.label, current: show(cur.value), next: value || "(cleared)" }],
        note: "Live on the public page as soon as you confirm.",
      },
    };
  },
  async readCurrent(actor, t) {
    return (await readLandingCopy(actor.svc, t.slug as string, t.field as LandingCopyField))?.value ?? null;
  },
  resourceFor: (t) => `landing_pages:${t.slug}:${t.field}`,
  describeValue(cur) {
    return `the text is now "${show(cur as string | null)}"`;
  },
  async execute(actor, t, p) {
    const field = t.field as LandingCopyField;
    const before = (await readLandingCopy(actor.svc, t.slug as string, field))?.value ?? null;
    const res = await updateLandingCopyCore(actor, t.slug as string, field, p.value as string);
    if (!res.ok) return { ok: false, error: res.error };
    return {
      ok: true,
      summary: `Updated the ${LANDING_COPY_FIELDS[field].label} on ${t.pageName}.`,
      programId: (t.programId as string | null) ?? null,
      before,
      after: (p.value as string).trim() || null,
      rowCount: 1,
    };
  },
};

// ── 6. Course name, description, professor or a session topic (web edit chat) ──
export const COURSE_FIELDS = { name: "Course name", description: "Description", instructor: "Professor", week_topic: "Session topic" } as const;
type CourseField = keyof typeof COURSE_FIELDS;
export const COURSE_FIELD_MAX = 600;

type CourseRow = { name: string | null; description: string | null; instructor: string | null; week_summaries: WeekSummary[] | null; updated_at: string | null };
async function readCourseRow(svc: Svc, programId: string, trackSlug: string): Promise<CourseRow | null> {
  const { data } = await svc
    .from("track_overrides")
    .select("name, description, instructor, week_summaries, updated_at")
    .eq("program_id", programId)
    .eq("track_slug", trackSlug)
    .maybeSingle();
  return (data as CourseRow | null) ?? null;
}
const courseValue = (r: CourseRow | null, field: CourseField, week?: number): string | null => {
  if (!r) return null;
  if (field === "week_topic") return r.week_summaries?.find((w) => w.week === week)?.topic ?? null;
  return r[field] ?? null;
};

const courseField: ActionDef = {
  kind: "course_field",
  capability: "access_admin_panel",
  async prepare(actor, intent) {
    if (!intent.course) return { ok: false, ask: "Which course?" };
    const field = intent.field as CourseField;
    if (!(field in COURSE_FIELDS)) return { ok: false, ask: `Which one should I change? I can edit: ${Object.values(COURSE_FIELDS).join(", ")}.` };
    const value = intent.value?.trim();
    if (!value) return { ok: false, ask: `What should the new ${COURSE_FIELDS[field].toLowerCase()} be?` };
    if (value.length > COURSE_FIELD_MAX) return { ok: false, ask: `Keep it under ${COURSE_FIELD_MAX} characters.` };
    if (field === "week_topic" && !intent.week) return { ok: false, ask: "Which session number?" };
    const course = await findCourse(actor.svc, intent.course);
    if (!course.ok) return course;
    const c = course.value;
    try {
      await assertTrackInActorProgram(actor, actor.svc, c.trackSlug);
    } catch {
      return { ok: false, ask: "You don't have access to that course." };
    }
    const row = await readCourseRow(actor.svc, c.programId, c.trackSlug);
    if (field === "week_topic" && !row?.week_summaries?.some((w) => w.week === intent.week)) {
      return { ok: false, ask: `${c.name} has no session ${intent.week} in its saved schedule, so I won't guess.` };
    }
    const before = courseValue(row, field, intent.week ?? undefined);
    return {
      ok: true,
      proposal: {
        kind: "course_field",
        target: { programId: c.programId, programSlug: c.programSlug, trackSlug: c.trackSlug, courseName: c.name, field, week: intent.week ?? null },
        proposed: { value },
        before,
        title: field === "week_topic" ? `${c.name}, session ${intent.week}` : c.name,
        rows: [{ label: COURSE_FIELDS[field], current: show(before), next: value }],
        note: "Learners see this on the course page as soon as you confirm.",
      },
    };
  },
  async readCurrent(actor, t) {
    return courseValue(await readCourseRow(actor.svc, t.programId as string, t.trackSlug as string), t.field as CourseField, (t.week as number | null) ?? undefined);
  },
  resourceFor: (t) => `track_overrides:${t.trackSlug}:${t.field}`,
  describeValue: (cur) => `it now reads "${show(cur as string | null)}"`,
  async execute(actor, t, p) {
    const field = t.field as CourseField;
    const week = (t.week as number | null) ?? undefined;
    const row = await readCourseRow(actor.svc, t.programId as string, t.trackSlug as string);
    if (!row) return { ok: false, error: "That course is no longer there.", notWritten: true };
    let patch: Parameters<typeof saveTrackOverviewCore>[2];
    if (field === "week_topic") {
      if (!row.week_summaries?.some((w) => w.week === week)) return { ok: false, error: "That session is no longer in the schedule.", notWritten: true };
      patch = { week_summaries: row.week_summaries.map((w) => (w.week === week ? { ...w, topic: p.value as string } : w)) };
    } else {
      patch = { [field]: p.value as string };
    }
    try {
      await saveTrackOverviewCore(actor, t.trackSlug as string, patch, t.programSlug as string, { expectedUpdatedAt: row.updated_at });
    } catch (e) {
      if (e instanceof StaleWriteError) {
        return { ok: false, notWritten: true, error: `This changed after I showed you the card (${STALE_HINT}), so I didn't apply it. Ask me again to see the new state.` };
      }
      throw e;
    }
    return {
      ok: true,
      summary: `Updated the ${COURSE_FIELDS[field].toLowerCase()} on ${t.courseName}.`,
      programId: t.programId as string,
      before: courseValue(row, field, week),
      after: p.value,
      rowCount: 1,
    };
  },
};

// ── 7. Hide or show a course (web edit chat) ────────────────────────────────
const isHidden = async (svc: Svc, programSlug: string, trackSlug: string) => {
  const { data } = await svc.from("hidden_courses").select("track_slug").eq("program_slug", programSlug).eq("track_slug", trackSlug).limit(1);
  return ((data as unknown[] | null)?.length ?? 0) > 0;
};

const courseVisibility: ActionDef = {
  kind: "course_visibility",
  capability: "manage_students",
  async prepare(actor, intent) {
    if (!intent.course) return { ok: false, ask: "Which course?" };
    const word = { hide: "hide", unpublish: "hide", show: "show", publish: "show" }[intent.value ?? ""];
    if (!word) return { ok: false, ask: "Should I publish it (show it) or unpublish it (hide it)?" };
    const course = await findCourse(actor.svc, intent.course);
    if (!course.ok) return course;
    const c = course.value;
    try {
      await assertTrackInActorProgram(actor, actor.svc, c.trackSlug);
    } catch {
      return { ok: false, ask: "You don't have access to that course." };
    }
    const hidden = await isHidden(actor.svc, c.programSlug, c.trackSlug);
    if (hidden === (word === "hide")) return { ok: false, ask: `${c.name} is already ${hidden ? "hidden" : "visible"}. Nothing to change.` };
    return {
      ok: true,
      proposal: {
        kind: "course_visibility",
        target: { programId: c.programId, programSlug: c.programSlug, trackSlug: c.trackSlug, courseName: c.name },
        proposed: { value: word },
        before: hidden,
        title: `${c.name} (${await programLabelById(actor.svc, c.programId)})`,
        rows: [{ label: "Visibility", current: hidden ? "Hidden" : "Visible", next: hidden ? "Visible" : "Hidden" }],
        note: hidden
          ? "Publishes the course: it returns to the admin home and the catalog for everyone with access. It does not publish the landing page or send any email."
          : "Unpublishes the course: it disappears from the admin home and the catalog. Enrolled learners keep their data. Reversible, nothing is deleted. No email is sent.",
      },
    };
  },
  readCurrent: (actor, t) => isHidden(actor.svc, t.programSlug as string, t.trackSlug as string),
  resourceFor: (t) => `hidden_courses:${t.trackSlug}`,
  describeValue: (cur) => `the course is now ${cur ? "hidden" : "visible"}`,
  async execute(actor, t, p) {
    const hide = p.value === "hide";
    const res = hide ? await hideCourseCore(actor, t.programSlug as string, t.trackSlug as string) : await showCourseCore(actor, t.trackSlug as string);
    if (!res.success) return { ok: false, error: hide ? "Failed to hide the course." : "Failed to show the course.", notWritten: true };
    return { ok: true, summary: `${t.courseName} is now ${hide ? "hidden" : "visible"}.`, programId: t.programId as string, before: !hide, after: hide, rowCount: 1 };
  },
};

// ── 5. Cloud task (relay to a Claude cloud routine) ─────────────────────────
// Fires the routine configured by CLOUD_ROUTINE_FIRE_URL / CLOUD_ROUTINE_FIRE_TOKEN.
// The token is read only inside fire() and never logged, audited or shown.
export const CLOUD_TASK_MAX = 600; // the Confirm token must fit Slack's 2000-char button value
export const CLOUD_TASK_PER_HOUR = 5;
const CLOUD_NOT_SET_UP = "Cloud tasks are not set up yet. An owner needs to add the routine settings in Vercel first.";
const CLOUD_LIMIT = `I've already started ${CLOUD_TASK_PER_HOUR} cloud tasks in the last hour, which is the limit. Try again later.`;

const cloudConfig = () => {
  const url = process.env.CLOUD_ROUTINE_FIRE_URL;
  const token = process.env.CLOUD_ROUTINE_FIRE_TOKEN;
  return url && token && /^https:\/\//.test(url) ? { url, token } : null;
};

async function cloudFiresLastHour(svc: Svc, now = Date.now()): Promise<number> {
  const { data } = await svc
    .from("admin_access_log")
    .select("id")
    .eq("action", "slack_change")
    .like("resource", "slack:cloud_task:%")
    .gte("created_at", new Date(now - 3600_000).toISOString());
  return (data as unknown[] | null)?.length ?? 0;
}

const cloudTask: ActionDef = {
  kind: "cloud_task",
  capability: "manage_students",
  async prepare(actor, intent) {
    if (!actor.isMaster) return { ok: false, ask: "Only the BCC Academy owners can start cloud tasks." };
    if (!cloudConfig()) return { ok: false, ask: CLOUD_NOT_SET_UP };
    const text = (intent.message ?? "").trim();
    if (!text) return { ok: false, ask: "What should the cloud task do?" };
    if (text.length > CLOUD_TASK_MAX) return { ok: false, ask: `Keep the request under ${CLOUD_TASK_MAX} characters.` };
    if ((await cloudFiresLastHour(actor.svc)) >= CLOUD_TASK_PER_HOUR) return { ok: false, ask: CLOUD_LIMIT };
    return {
      ok: true,
      proposal: {
        kind: "cloud_task",
        target: {},
        proposed: { text },
        before: null,
        title: "Start a cloud task",
        rows: [{ label: "Request", current: "(none)", next: text }],
        note: "Runs in the cloud on the owner's Claude plan, so it counts toward the hourly run limit.",
      },
    };
  },
  async readCurrent() {
    return null;
  },
  resourceFor: () => "routine",
  describeValue: () => "nothing has changed",
  async execute(actor, _t, p) {
    if (!actor.isMaster) return { ok: false, error: "Only the owners can start cloud tasks.", notWritten: true };
    const cfg = cloudConfig();
    if (!cfg) return { ok: false, error: CLOUD_NOT_SET_UP, notWritten: true };
    // The audit claim for this card is already inserted, so it counts itself.
    if ((await cloudFiresLastHour(actor.svc)) > CLOUD_TASK_PER_HOUR) return { ok: false, error: CLOUD_LIMIT, notWritten: true };
    let res: Response;
    try {
      res = await fetch(cfg.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json",
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "experimental-cc-routine-2026-04-01",
        },
        body: JSON.stringify({ text: p.text as string }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      // Generic on purpose: the request may have gone out, and nothing here may echo the URL or token.
      return { ok: false, error: "The cloud routine did not answer, so I can't tell whether it started." };
    }
    if (!res.ok) {
      return { ok: false, error: `The cloud routine refused it (HTTP ${res.status}).`, notWritten: res.status >= 400 && res.status < 500 };
    }
    const body = (await res.json().catch(() => null)) as { claude_code_session_url?: unknown } | null;
    const link = typeof body?.claude_code_session_url === "string" && /^https:\/\//.test(body.claude_code_session_url) ? body.claude_code_session_url : null;
    return {
      ok: true,
      summary: link ? `Started the cloud task: ${link}` : "Started the cloud task. I don't have a run link for it.",
      programId: null,
      before: null,
      after: { started: true, hasLink: !!link },
      rowCount: 1,
    };
  },
};

export const ACTIONS: Record<ActionKind, ActionDef> = {
  session_schedule: sessionSchedule,
  announcement,
  allowlist_add: allowlistAdd,
  landing_copy: landingCopy,
  cloud_task: cloudTask,
  course_field: courseField,
  course_visibility: courseVisibility,
  course_create: courseCreate,
  event_create: eventCreate,
  event_status: eventStatus,
  enrollment,
};
