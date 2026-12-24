// Read-only checks for the Slack agent. Nothing here writes. Each reader runs the
// same queries the matching admin screen runs (event roster page, attendance
// grid, allowlist, People tab, Sentinel) through the service client, then turns
// the rows into one short Slack message. Every answer names the brand and
// program it covers (programs.org), because the master tier sees both brands.
//
// Long lists: the first INLINE rows go in the reply, the rest come back as
// follow-up messages sent the same private way (never to a channel), capped at
// LIST_CAP rows. Past the cap the answer points at the admin export.

import { EVENT_COLUMNS, type EventRow } from "@/lib/events";
import { isOrg } from "@/lib/programs/org";
import { searchTokens } from "@/lib/people-search";
import { emailPattern, sameEmail } from "@/lib/email-match";
import { findCourse, pickOne, type CourseRef } from "./resolve";
import type { Intent, ReadKind, Svc } from "./types";

export const INLINE = 10;
export const CHUNK = 40;
export const LIST_CAP = 200;

export type ReadResult =
  | { ok: true; text: string; followUps?: string[]; programId: string | null; rows: number; resource: string }
  | { ok: false; text: string };

export const HELP_TEXT = [
  "I'm GFX. Everything below is read-only: nothing changes, and no confirm card is needed. Answers only you can see.",
  "*Courses*",
  "• \"Who is enrolled in Security+?\" (count and list)",
  "• \"Show the Security+ allowlist\" (who is on it and who has not joined)",
  "• \"When is the next Network+ session?\"",
  "• \"Who hasn't started Security+?\"",
  "*Events*",
  "• \"How many registered for the Roblox workshop?\" (count, seats left, waitlist)",
  "• \"Who is attending the Roblox workshop?\"",
  "• \"Show the waitlist for the Roblox workshop\"",
  "*Attendance*",
  "• \"Who attended session 3 of Security+?\"",
  "• \"Who missed session 3 of Security+?\"",
  "*People*",
  "• \"Look up dana@example.org\" or \"look up Dana Lee\" (programs, progress, last active, certificates)",
  "*Health*",
  "• \"Is anything broken?\" (Sentinel checks, events with no date, courses with no sessions)",
  "*Changes, with a confirm card*",
  "• Move a session date or time, post an announcement, add emails to an allowlist, edit landing page copy, edit a course description, professor or session topic.",
  "• Create a draft course (name, program, professor, session dates) or an event (draft unless you say open now). Publish or unpublish a course, open, draft or close an event.",
  "• Enroll or unenroll a learner, move them to another course or cohort. Each card says which emails go out (usually none).",
  "*Board and deploys*",
  "• \"What needs me?\", \"open PRs\", \"is prod green?\", or \"start work on ...\" to queue a board card.",
  "Long lists arrive as extra messages. Every read is logged. Course and event names that match more than one thing get a question back, never a guess.",
].join("\n");

// ── helpers ─────────────────────────────────────────────────────────────────

type ProgramInfo = { id: string; slug: string; name: string; org: string | null };

/** "BCC · Catalyst": the brand tag plus the program. */
export function scopeLabel(p: { name: string; org: string | null } | null | undefined): string {
  if (!p) return "no program";
  const brand = isOrg(p.org) ? p.org.toUpperCase() : "no brand";
  return `${brand} · ${p.name}`;
}

async function programsById(svc: Svc): Promise<Map<string, ProgramInfo>> {
  const { data, error } = await svc.from("programs").select("id, slug, name, org");
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as ProgramInfo[]).map((p) => [p.id, p]));
}

/** `.in()` in chunks: a few hundred uuids in one URL can overflow it. */
async function inChunks<T>(
  ids: string[],
  run: (chunk: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await run(ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

/** First INLINE rows in the reply, the rest as follow-up messages, capped. */
export function listReply(head: string, lines: string[], tail = ""): { text: string; followUps?: string[] } {
  const shown = lines.slice(0, INLINE).map((l) => `• ${l}`);
  const rest = lines.slice(INLINE, LIST_CAP);
  let text = [head, ...shown].join("\n");
  const followUps: string[] = [];
  if (rest.length) {
    text += `\n…and ${lines.length - INLINE} more, in the next message${rest.length > CHUNK ? "s" : ""}.`;
    for (let i = 0; i < rest.length; i += CHUNK) followUps.push(rest.slice(i, i + CHUNK).map((l) => `• ${l}`).join("\n"));
  }
  if (lines.length > LIST_CAP) {
    followUps.push(`That is the first ${LIST_CAP} of ${lines.length}. For the full list use the admin export.`);
  }
  if (tail) text += `\n${tail}`;
  return { text, ...(followUps.length ? { followUps } : {}) };
}

const fullName = (r: { first_name: string | null; last_name: string | null }) =>
  `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || "(no name)";
const byName = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
const shortDate = (iso: string) =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? "UTC" : "America/New_York",
  });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Learner = { id: string; first_name: string | null; last_name: string | null; email: string };

async function resolveCourse(svc: Svc, intent: Intent): Promise<{ ok: true; c: CourseRef; scope: string } | { ok: false; text: string }> {
  if (!intent.course) return { ok: false, text: intent.clarification || "Which course?" };
  const m = await findCourse(svc, intent.course);
  if (!m.ok) return { ok: false, text: m.ask };
  const programs = await programsById(svc);
  return { ok: true, c: m.value, scope: `*${m.value.name}* (${scopeLabel(programs.get(m.value.programId))})` };
}

/** Enrolled real learners, the same people the Attendance grid roster shows. */
async function enrolledLearners(svc: Svc, c: CourseRef): Promise<Learner[]> {
  const { data, error } = await svc
    .from("student_tracks")
    .select("student_id")
    .eq("track_slug", c.trackSlug)
    .eq("program_id", c.programId);
  if (error) throw new Error(error.message);
  const ids = [...new Set(((data ?? []) as { student_id: string }[]).map((r) => r.student_id))];
  const rows = await inChunks<Learner & { is_test: boolean; is_staff: boolean; role: string }>(ids, (chunk) =>
    svc.from("students").select("id, first_name, last_name, email, is_test, is_staff, role").in("id", chunk),
  );
  return rows
    .filter((r) => !r.is_test && !r.is_staff && r.role === "student")
    .sort((a, b) => byName(`${a.last_name} ${a.first_name}`, `${b.last_name} ${b.first_name}`));
}

const learnerLine = (l: Learner) => `${fullName(l)} (${l.email})`;

// ── course ──────────────────────────────────────────────────────────────────

async function courseEnrollments(svc: Svc, intent: Intent): Promise<ReadResult> {
  const r = await resolveCourse(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  const learners = await enrolledLearners(svc, r.c);
  const head = `${r.scope}: ${plural(learners.length, "learner")} enrolled.`;
  const out = learners.length ? listReply(head, learners.map(learnerLine)) : { text: head };
  return { ok: true, ...out, programId: r.c.programId, rows: learners.length, resource: `slack:read:course_enrollments:${r.c.trackSlug}` };
}

async function courseAllowlist(svc: Svc, intent: Intent): Promise<ReadResult> {
  const r = await resolveCourse(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  const { data, error } = await svc.from("allowed_signup_emails").select("email").eq("track_slug", r.c.trackSlug);
  if (error) throw new Error(error.message);
  const emails = [...new Set(((data ?? []) as { email: string }[]).map((x) => x.email.toLowerCase()))].sort();
  if (!emails.length) {
    return { ok: true, text: `${r.scope}: the allowlist is empty.`, programId: r.c.programId, rows: 0, resource: `slack:read:course_allowlist:${r.c.trackSlug}` };
  }
  const accounts = await inChunks<{ email: string }>(emails, (chunk) => svc.from("students").select("email").in("email", chunk));
  const joined = new Set(accounts.map((a) => a.email.toLowerCase()));
  const waiting = emails.filter((e) => !joined.has(e));
  const head = `${r.scope}: ${plural(emails.length, "email")} on the allowlist, ${emails.length - waiting.length} with an account, ${waiting.length} not joined yet.`;
  const out = waiting.length ? listReply(`${head}\nNot joined yet:`, waiting) : { text: head };
  return { ok: true, ...out, programId: r.c.programId, rows: emails.length, resource: `slack:read:course_allowlist:${r.c.trackSlug}` };
}

async function courseNextSession(svc: Svc, intent: Intent, today: string): Promise<ReadResult> {
  const r = await resolveCourse(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  const resource = `slack:read:course_next_session:${r.c.trackSlug}`;
  const base = { ok: true as const, programId: r.c.programId, rows: 0, resource };
  const weeks = r.c.weekSummaries ?? [];
  if (!weeks.length) return { ...base, text: `${r.scope}: no sessions are in the saved schedule.` };
  const upcoming = weeks.filter((w) => w.date && w.date >= today).sort((a, b) => (a.date! < b.date! ? -1 : 1));
  if (!upcoming.length) {
    const undated = weeks.filter((w) => !w.date).length;
    return { ...base, text: `${r.scope}: no upcoming session with a date.${undated ? ` ${plural(undated, "session")} ${undated === 1 ? "has" : "have"} no date set.` : ""}` };
  }
  const n = upcoming[0];
  return { ...base, rows: 1, text: `${r.scope}: next is session ${n.week}${n.topic ? `, ${n.topic}` : ""}, ${shortDate(n.date!)}${n.time ? ` at ${n.time} Eastern` : ""}.` };
}

async function courseNotStarted(svc: Svc, intent: Intent): Promise<ReadResult> {
  const r = await resolveCourse(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  const learners = await enrolledLearners(svc, r.c);
  const ids = learners.map((l) => l.id);
  const [progress, attended] = await Promise.all([
    inChunks<{ user_id: string }>(ids, (chunk) => svc.from("week_progress").select("user_id").eq("track_slug", r.c.trackSlug).in("user_id", chunk)),
    inChunks<{ student_id: string }>(ids, (chunk) => svc.from("attendance").select("student_id").eq("track", r.c.trackSlug).in("student_id", chunk)),
  ]);
  const started = new Set([...progress.map((p) => p.user_id), ...attended.map((a) => a.student_id)]);
  const not = learners.filter((l) => !started.has(l.id));
  const head = `${r.scope}: ${not.length} of ${plural(learners.length, "learner")} ${not.length === 1 ? "has" : "have"} not started (no watched video and no attendance).`;
  const out = not.length ? listReply(head, not.map(learnerLine)) : { text: head };
  return { ok: true, ...out, programId: r.c.programId, rows: not.length, resource: `slack:read:course_not_started:${r.c.trackSlug}` };
}

// ── attendance ──────────────────────────────────────────────────────────────

async function sessionAttendance(svc: Svc, intent: Intent, today: string, want: "attended" | "missed"): Promise<ReadResult> {
  const r = await resolveCourse(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  if (!intent.week) return { ok: false, text: `Which session of ${r.c.name}? (For example, session 3.)` };
  const kind = want === "attended" ? "session_attended" : "session_missed";
  const entry = r.c.weekSummaries?.find((w) => w.week === intent.week);
  if (!entry) return { ok: false, text: `${r.c.name} has no session ${intent.week} in its saved schedule.` };
  if (entry.date && entry.date > today) {
    return { ok: false, text: `Session ${intent.week} of ${r.c.name} is on ${shortDate(entry.date)}, so nobody has attended yet.` };
  }
  const learners = await enrolledLearners(svc, r.c);
  const rows = await inChunks<{ student_id: string; checked_in_at: string | null }>(
    learners.map((l) => l.id),
    (chunk) => svc.from("attendance").select("student_id, checked_in_at").eq("track", r.c.trackSlug).eq("week_number", intent.week).in("student_id", chunk),
  );
  const present = new Set(rows.filter((x) => x.checked_in_at).map((x) => x.student_id));
  const yes = learners.filter((l) => present.has(l.id));
  const no = learners.filter((l) => !present.has(l.id));
  const list = want === "attended" ? yes : no;
  const head = `${r.scope}, session ${intent.week}: ${yes.length} attended, ${no.length} missed (of ${learners.length} enrolled).`;
  const out = list.length ? listReply(`${head}\n${want === "attended" ? "Attended:" : "Missed:"}`, list.map(learnerLine)) : { text: head };
  return { ok: true, ...out, programId: r.c.programId, rows: list.length, resource: `slack:read:${kind}:${r.c.trackSlug}:session${intent.week}` };
}

// ── events ──────────────────────────────────────────────────────────────────

const ACTIVE_STATUS = ["confirmed", "offered", "attended"];
type Attendee = { id: string; first_name: string; last_name: string; grade: string | null; status: string; created_at: string; registration_id: string };

async function resolveEvent(svc: Svc, intent: Intent): Promise<{ ok: true; ev: EventRow; scope: string } | { ok: false; text: string }> {
  if (!intent.event) return { ok: false, text: intent.clarification || "Which event?" };
  const { data, error } = await svc.from("events").select(EVENT_COLUMNS).is("archived_at", null);
  if (error) throw new Error(error.message);
  const programs = await programsById(svc);
  const items = ((data ?? []) as unknown as EventRow[]).map((e) => ({
    ...e,
    key: [e.slug, e.title],
    label: `${e.title} (${scopeLabel(programs.get(e.program_id))})`,
  }));
  const m = pickOne(intent.event, items, "event");
  if (!m.ok) return { ok: false, text: m.ask };
  return { ok: true, ev: m.value, scope: `*${m.value.title}* (${scopeLabel(programs.get(m.value.program_id))})` };
}

async function attendeesOf(svc: Svc, eventId: string): Promise<Attendee[]> {
  const { data, error } = await svc
    .from("event_attendees")
    .select("id, first_name, last_name, grade, status, created_at, registration_id")
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Attendee[];
}

async function eventSummary(svc: Svc, intent: Intent): Promise<ReadResult> {
  const r = await resolveEvent(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  const rows = await attendeesOf(svc, r.ev.id);
  const seated = rows.filter((a) => ACTIVE_STATUS.includes(a.status)).length;
  const waiting = rows.filter((a) => a.status === "waitlisted").length;
  const checkedIn = rows.filter((a) => a.status === "attended").length;
  const families = new Set(rows.filter((a) => a.status !== "cancelled").map((a) => a.registration_id)).size;
  const cap = r.ev.capacity;
  const seats = cap === null ? "no seat limit" : cap === 0 ? "waitlist only (0 seats)" : `${Math.max(cap - seated, 0)} of ${cap} seats left`;
  const text = `${r.scope}: ${plural(seated, "attendee")} seated from ${plural(families, "registration")}, ${seats}, ${waiting} waitlisted${checkedIn ? `, ${checkedIn} checked in` : ""}. Status: ${r.ev.status}.`;
  return { ok: true, text, programId: r.ev.program_id, rows: rows.length, resource: `slack:read:event_summary:${r.ev.slug}` };
}

async function eventList(svc: Svc, intent: Intent, which: "attendees" | "waitlist"): Promise<ReadResult> {
  const r = await resolveEvent(svc, intent);
  if (!r.ok) return { ok: false, text: r.text };
  const all = await attendeesOf(svc, r.ev.id);
  const picked = all.filter((a) => (which === "waitlist" ? a.status === "waitlisted" : ACTIVE_STATUS.includes(a.status)));
  // Children's names and grade only. Parent contact stays in the admin roster.
  const lines = (which === "waitlist" ? picked : [...picked].sort((a, b) => byName(a.last_name + a.first_name, b.last_name + b.first_name))).map(
    (a) => `${which === "waitlist" ? `${picked.indexOf(a) + 1}. ` : ""}${fullName(a)}${a.grade ? `, grade ${a.grade}` : ""}${a.status === "attended" ? " (checked in)" : a.status === "offered" ? " (seat offered)" : ""}`,
  );
  const head = which === "waitlist" ? `${r.scope}: ${plural(picked.length, "person", "people")} on the waitlist, in order.` : `${r.scope}: ${plural(picked.length, "attendee")}.`;
  const out = lines.length ? listReply(head, lines) : { text: head };
  return { ok: true, ...out, programId: r.ev.program_id, rows: picked.length, resource: `slack:read:event_${which}:${r.ev.slug}` };
}

// ── learner lookup ──────────────────────────────────────────────────────────

type Student = Learner & { role: string; is_staff: boolean; last_seen_at: string | null; last_activity_at: string | null };

async function learnerLookup(svc: Svc, intent: Intent): Promise<ReadResult> {
  const q = (intent.person ?? "").trim();
  if (!q) return { ok: false, text: intent.clarification || "Whose email or name should I look up?" };
  const cols = "id, first_name, last_name, email, role, is_staff, last_seen_at, last_activity_at";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let b: any = svc.from("students").select(cols).eq("is_test", false);
  if (q.includes("@")) {
    b = b.ilike("email", emailPattern(q.toLowerCase()));
  } else {
    const tokens = searchTokens(q);
    if (!tokens.length) return { ok: false, text: "Whose email or name should I look up?" };
    for (const t of tokens) b = b.or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%,email.ilike.%${t}%`);
  }
  // No limit on an email: the pattern can match others, and the exact row must not be cut off.
  const { data, error } = await (q.includes("@") ? b : b.limit(7));
  if (error) throw new Error(error.message);
  const found = q.includes("@") ? sameEmail(data as Student[] | null, q) : ((data ?? []) as Student[]);
  if (!found.length) return { ok: true, text: `I found nobody matching "${q}".`, programId: null, rows: 0, resource: "slack:read:learner_lookup:none" };
  if (found.length > 1) {
    const list = found.slice(0, 6).map((s) => `• ${learnerLine(s)}`).join("\n");
    return { ok: true, text: `More than one person matches "${q}":\n${list}${found.length > 6 ? "\n• …and more" : ""}\nWhich one? Ask again with the email.`, programId: null, rows: found.length, resource: "slack:read:learner_lookup:ambiguous" };
  }
  const s = found[0];
  const [tracks, progress, attendance, done, programs] = await Promise.all([
    svc.from("student_tracks").select("track_slug, program_id").eq("student_id", s.id),
    svc.from("week_progress").select("track_slug, program_id, week_number, video_watched_at").eq("user_id", s.id),
    svc.from("attendance").select("track, week_number").eq("student_id", s.id),
    svc.from("track_completions").select("track_slug, program_id, completed_at").eq("student_id", s.id),
    programsById(svc),
  ]);
  for (const res of [tracks, progress, attendance, done]) if (res.error) throw new Error(res.error.message);
  type T = { track_slug: string; program_id: string };
  const enrolled = (tracks.data ?? []) as T[];
  const progressRows = (progress.data ?? []) as (T & { video_watched_at: string | null })[];
  const attendRows = (attendance.data ?? []) as { track: string; week_number: number }[];
  const doneRows = (done.data ?? []) as (T & { completed_at: string })[];
  const programIds = [...new Set(enrolled.map((e) => e.program_id))];
  const overrides = programIds.length
    ? await inChunks<{ program_id: string; track_slug: string; name: string | null; week_summaries: unknown[] | null }>(programIds, (chunk) =>
        svc.from("track_overrides").select("program_id, track_slug, name, week_summaries").in("program_id", chunk),
      )
    : [];
  const courseOf = (t: T) => overrides.find((o) => o.program_id === t.program_id && o.track_slug === t.track_slug);

  const lines = enrolled.map((t) => {
    const o = courseOf(t);
    const total = Array.isArray(o?.week_summaries) ? o!.week_summaries!.length : 0;
    const watched = progressRows.filter((p) => p.track_slug === t.track_slug && p.video_watched_at).length;
    const attended = new Set(attendRows.filter((a) => a.track === t.track_slug).map((a) => a.week_number)).size;
    const cert = doneRows.find((d) => d.track_slug === t.track_slug && d.program_id === t.program_id);
    return `${o?.name ?? t.track_slug} (${scopeLabel(programs.get(t.program_id))}): watched ${watched}${total ? ` of ${total}` : ""}, attended ${attended}${cert ? `, certificate ${shortDate(cert.completed_at)}` : ""}`;
  });
  const lastTs = [s.last_activity_at, s.last_seen_at].filter((x): x is string => !!x).sort().pop();
  const head = `*${fullName(s)}* (${s.email}), ${s.is_staff ? "staff" : s.role}. Last active ${lastTs ? shortDate(lastTs) : "never"}.`;
  const certs = doneRows.length ? `Certificates: ${doneRows.map((d) => `${courseOf(d)?.name ?? d.track_slug} ${shortDate(d.completed_at)}`).join(", ")}.` : "Certificates: none.";
  const body = lines.length ? `Enrolled in ${plural(lines.length, "course")}:\n${lines.map((l) => `• ${l}`).join("\n")}` : "Not enrolled in any course.";
  return { ok: true, text: `${head}\n${body}\n${certs}`, programId: null, rows: 1, resource: `slack:read:learner_lookup:${s.id}` };
}

// ── health ──────────────────────────────────────────────────────────────────

/** Failed crons (24h), bounces and complaints (7d) and the latest errors. The
 *  tables ship in an additive migration: until it is applied the reads error
 *  and we say so instead of implying all is well. */
async function failureLines(svc: Svc): Promise<string[]> {
  const out: string[] = [];
  const now = Date.now();
  const dayAgo = new Date(now - 24 * 3600_000).toISOString();
  const weekAgo = new Date(now - 7 * 24 * 3600_000).toISOString();

  const cron = await svc.from("cron_runs").select("name, started_at, ok, message").gte("started_at", dayAgo).order("started_at", { ascending: false }).limit(200);
  if (cron.error) {
    out.push("Cron runs: not recorded yet (the cron_runs migration is not applied).");
  } else {
    const runs = (cron.data ?? []) as { name: string; started_at: string; ok: boolean | null; message: string | null }[];
    // ok=null with an old start means the run never finished (crashed or timed out).
    const stuck = (r: { ok: boolean | null; started_at: string }) => r.ok === null && now - new Date(r.started_at).getTime() > 15 * 60_000;
    const failed = runs.filter((r) => r.ok === false || stuck(r));
    if (failed.length) {
      const byName = new Map<string, number>();
      for (const r of failed) byName.set(r.name, (byName.get(r.name) ?? 0) + 1);
      out.push(`Failed crons in the last 24 hours: ${[...byName].map(([n, c]) => `${n} (${c}x)`).join(", ")}.`);
      const recent = failed.slice(0, 3).map((r) => `${r.name} ${shortDate(r.started_at)}: ${r.message ?? (r.ok === null ? "never finished" : "failed")}`);
      out.push(`Recent errors: ${recent.join("; ")}.`);
    } else {
      out.push(`Crons: ${runs.length} runs in the last 24 hours, none failed.`);
    }
  }

  const mail = await svc.from("email_events").select("type, email, reason, occurred_at").gte("occurred_at", weekAgo).order("occurred_at", { ascending: false }).limit(200);
  if (mail.error) {
    out.push("Email bounces: not recorded yet (the email_events migration is not applied).");
  } else {
    const ev = (mail.data ?? []) as { type: string; email: string | null; reason: string | null; occurred_at: string }[];
    if (ev.length) {
      const count = (t: string) => ev.filter((e) => e.type === t).length;
      const parts = [["bounced", "bounced"], ["complained", "complaints"], ["failed", "failed"], ["suppressed", "suppressed"]].filter(([t]) => count(t)).map(([t, l]) => `${count(t)} ${l}`);
      out.push(`Email problems in the last 7 days: ${parts.join(", ")}. Latest: ${ev.slice(0, 3).map((e) => `${e.email ?? "unknown"} (${e.type}${e.reason ? `: ${e.reason}` : ""})`).join("; ")}.`);
    } else {
      out.push("Email: no bounces or complaints in the last 7 days.");
    }
  }
  return out;
}

async function health(svc: Svc, sentinel: () => Promise<string>): Promise<ReadResult> {
  const lines: string[] = [];
  lines.push(await sentinel());

  const programs = await programsById(svc);
  const { data: evs, error: evErr } = await svc.from("events").select("title, status, program_id, date_tbc").is("archived_at", null).eq("date_tbc", true);
  // date_tbc ships in an additive migration; before it is applied the read errors and the check is skipped.
  if (!evErr) {
    const open = ((evs ?? []) as { title: string; status: string; program_id: string }[]).filter((e) => e.status !== "closed");
    if (open.length) lines.push(`Events with no date: ${open.slice(0, 5).map((e) => `${e.title} (${scopeLabel(programs.get(e.program_id))})`).join("; ")}.`);
  }

  const { data: courses, error: cErr } = await svc.from("track_overrides").select("program_id, track_slug, name, week_summaries");
  if (cErr) throw new Error(cErr.message);
  const [content, hidden] = await Promise.all([svc.from("session_content").select("program_id, track"), svc.from("hidden_courses").select("program_slug, track_slug")]);
  const hasContent = new Set(((content.data ?? []) as { program_id: string; track: string }[]).map((c) => `${c.program_id}:${c.track}`));
  const hiddenSet = new Set(((hidden.data ?? []) as { program_slug: string; track_slug: string }[]).map((h) => `${h.program_slug}:${h.track_slug}`));
  const empty = ((courses ?? []) as { program_id: string; track_slug: string; name: string | null; week_summaries: unknown[] | null }[]).filter((c) => {
    const slug = programs.get(c.program_id)?.slug ?? "";
    const noWeeks = !Array.isArray(c.week_summaries) || c.week_summaries.length === 0;
    return noWeeks && !hasContent.has(`${c.program_id}:${c.track_slug}`) && !hiddenSet.has(`${slug}:${c.track_slug}`);
  });
  if (empty.length) lines.push(`Courses with no sessions: ${empty.slice(0, 5).map((c) => `${c.name ?? c.track_slug} (${scopeLabel(programs.get(c.program_id))})`).join("; ")}${empty.length > 5 ? `, and ${empty.length - 5} more` : ""}.`);

  if (lines.length === 1 && /nothing wrong/i.test(lines[0])) lines.push("No events without a date and no courses without sessions.");
  lines.push(...(await failureLines(svc)));
  lines.push("Covers all brands.");
  return { ok: true, text: lines.join("\n"), programId: null, rows: lines.length - 1, resource: "slack:read:health" };
}

// ── entry ───────────────────────────────────────────────────────────────────

export async function runRead(svc: Svc, intent: Intent, today: string, sentinel: () => Promise<string>): Promise<ReadResult> {
  const kind: ReadKind | null | undefined = intent.read;
  switch (kind) {
    case "help":
      return { ok: true, text: HELP_TEXT, programId: null, rows: 0, resource: "slack:read:help" };
    case "course_enrollments":
      return courseEnrollments(svc, intent);
    case "course_allowlist":
      return courseAllowlist(svc, intent);
    case "course_next_session":
      return courseNextSession(svc, intent, today);
    case "course_not_started":
      return courseNotStarted(svc, intent);
    case "event_summary":
      return eventSummary(svc, intent);
    case "event_attendees":
      return eventList(svc, intent, "attendees");
    case "event_waitlist":
      return eventList(svc, intent, "waitlist");
    case "session_attended":
      return sessionAttendance(svc, intent, today, "attended");
    case "session_missed":
      return sessionAttendance(svc, intent, today, "missed");
    case "learner_lookup":
      return learnerLookup(svc, intent);
    case "health":
      return health(svc, sentinel);
    default:
      return { ok: true, text: HELP_TEXT, programId: null, rows: 0, resource: "slack:read:help" };
  }
}
