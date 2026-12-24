import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

// Read-only intents, end to end through handleMessage with an in-memory service
// client. No network, no Slack, no email, no database.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  writes: [] as { table: string; payload: Row }[],
  failInsert: false,
}));

const like = (v: unknown, pat: string) => new RegExp(`^${pat.replace(/\\(.)/g, "$1").replace(/\*/g, "%").replace(/[.*+?^${}()|[\]]/g, "\\$&").replace(/%/g, ".*")}$`, "i").test(String(v ?? ""));

function makeSvc() {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let insert: Row | undefined;
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), q);
      q.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q);
      q.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q);
      q.ilike = (c: string, v: string) => (filters.push((r) => like(r[c], v)), q);
      q.or = (expr: string) => {
        const parts = expr.split(",").map((p) => p.split(".ilike."));
        filters.push((r) => parts.some(([c, pat]) => like(r[c], pat)));
        return q;
      };
      q.gte = (c: string, v: string) => (filters.push((r) => String(r[c] ?? "") >= v), q);
      q.order = () => q;
      q.limit = () => q;
      q.insert = (p: Row) => ((insert = p), q);
      const run = () => {
        if (insert) {
          if (db.failInsert) return { data: null, error: { code: "XX", message: "nope" } };
          db.writes.push({ table, payload: insert });
          return { data: null, error: null };
        }
        return { data: (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null };
      };
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok);
      return q;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => makeSvc(), createClient: vi.fn() }));
vi.mock("@/lib/slack", () => ({ slackCall: vi.fn(async () => ({ ok: true })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({}));
vi.mock("@/app/dashboard/admin/allowlist/actions", () => ({ parseEmailList: async () => [] }));
vi.mock("@/lib/auth/program-access", () => ({ getProgramGrants: async () => [] }));

import { handleMessage, postReply, type Deps } from "./handler";
import { slackCall } from "@/lib/slack";
import type { Intent, SlackActor } from "./types";

const NOW = Date.UTC(2026, 11, 12, 15, 0, 0); // Dec 12 2026, Eastern
const base: Intent = { action: "read", course: null, week: null, date: null, time: null, message: null, emails: null, landingPage: null, field: null, value: null, clarification: null };

const actorOf = (isMaster: boolean) =>
  ({ svc: makeSvc(), userId: "admin-1", email: "fonz@wearebgc.org", role: "super_admin", programId: null, isMaster, grants: [] }) as unknown as SlackActor;

const deps = (intent: Partial<Intent>, master = true): Deps => ({
  resolveActor: async () => ({ ok: true, actor: actorOf(master) }),
  understand: async () => ({ ...base, ...intent }),
  now: () => NOW,
  sources: { board: async () => "", prs: async () => "", deploy: async () => "", health: async () => "Platform health: Sentinel found nothing wrong on its latest checks.", capture: async () => "" },
});
const ask = (intent: Partial<Intent>, master = true) => handleMessage({ slackUser: "U1", text: "q" }, deps(intent, master));

const student = (n: number, extra: Row = {}): Row => ({ id: `s${n}`, first_name: `First${n}`, last_name: `Last${String(n).padStart(2, "0")}`, email: `l${n}@x.org`, role: "student", is_staff: false, is_test: false, last_seen_at: null, last_activity_at: null, ...extra });

beforeEach(() => {
  db.writes = [];
  db.failInsert = false;
  vi.mocked(slackCall).mockClear();
  db.tables = {
    programs: [
      { id: "p-cat", slug: "catalyst", name: "Catalyst", org: "bcc" },
      { id: "p-bgc", slug: "bgc", name: "Black Girls Code", org: "bgc" },
    ],
    track_overrides: [
      { program_id: "p-cat", track_slug: "sec-plus", name: "Security+", short_name: null, week_summaries: [
        { week: 1, topic: "Threats", icon: "x", date: "2026-12-01", time: "18:00" },
        { week: 2, topic: "Crypto", icon: "x", date: "2026-12-15", time: "18:30" },
      ] },
      { program_id: "p-cat", track_slug: "net-plus", name: "Network+", short_name: null, week_summaries: [] },
      { program_id: "p-bgc", track_slug: "roblox", name: "Roblox Basics", short_name: null, week_summaries: [{ week: 1, topic: "Hi", icon: "x" }] },
      { program_id: "p-bgc", track_slug: "sec-plus-teens", name: "Security+ Teens", short_name: null, week_summaries: [{ week: 1, topic: "t", icon: "x" }] },
    ],
    students: [student(1), student(2), student(3), student(4, { is_staff: true }), student(5, { is_test: true })],
    student_tracks: [1, 2, 3, 4, 5].map((n) => ({ student_id: `s${n}`, track_slug: "sec-plus", program_id: "p-cat" })),
    allowed_signup_emails: [{ track_slug: "sec-plus", email: "l1@x.org" }, { track_slug: "sec-plus", email: "new@x.org" }],
    week_progress: [{ user_id: "s1", track_slug: "sec-plus", program_id: "p-cat", week_number: 1, video_watched_at: "2026-12-02T10:00:00Z" }],
    attendance: [{ student_id: "s1", track: "sec-plus", week_number: 1, checked_in_at: "2026-12-01T23:00:00Z" }],
    track_completions: [],
    events: [
      { id: "e1", program_id: "p-bgc", slug: "roblox-day", title: "Roblox Workshop", starts_at: "2026-12-20T15:00:00Z", capacity: 3, status: "open", date_tbc: false, archived_at: null },
      { id: "e2", program_id: "p-cat", slug: "field-ready", title: "Field Ready", starts_at: "2027-01-01T15:00:00Z", capacity: 0, status: "open", date_tbc: true, archived_at: null },
    ],
    event_attendees: [
      { id: "a1", event_id: "e1", registration_id: "r1", first_name: "Zoe", last_name: "Kim", grade: "6", status: "confirmed", created_at: "1" },
      { id: "a2", event_id: "e1", registration_id: "r1", first_name: "Ann", last_name: "Kim", grade: "8", status: "attended", created_at: "2" },
      { id: "a3", event_id: "e1", registration_id: "r2", first_name: "Bo", last_name: "Lee", grade: null, status: "waitlisted", created_at: "3" },
      { id: "a4", event_id: "e1", registration_id: "r3", first_name: "Cy", last_name: "Ray", grade: null, status: "cancelled", created_at: "4" },
    ],
    session_content: [],
    hidden_courses: [],
    admin_access_log: [],
  };
});

describe("who can read", () => {
  it("refuses a non-master and reads nothing", async () => {
    const r = await ask({ read: "course_enrollments", course: "Security+" }, false);
    expect(r.text).toMatch(/only make changes|owners/i);
    expect(db.writes).toEqual([]);
  });
  it("answers privately (ephemeral)", async () => {
    expect((await ask({ read: "course_enrollments", course: "sec-plus" })).ephemeral).toBe(true);
  });
});

describe("course reads", () => {
  it("enrollments: count and list, staff and test accounts left out, brand named", async () => {
    const r = await ask({ read: "course_enrollments", course: "sec-plus" });
    expect(r.text).toContain("3 learners enrolled");
    expect(r.text).toContain("BCC · Catalyst");
    expect(r.text).toContain("First1 Last01 (l1@x.org)");
    expect(r.text).not.toContain("l4@x.org");
    expect(r.text).not.toContain("l5@x.org");
  });
  it("asks which course when the name matches two, never guesses", async () => {
    const r = await ask({ read: "course_enrollments", course: "Security" });
    expect(r.text).toMatch(/More than one course/);
    expect(r.text).toContain("Security+ Teens");
    expect(db.writes).toEqual([]);
  });
  it("asks which course when none was named", async () => {
    expect((await ask({ read: "course_allowlist" })).text).toBe("Which course?");
  });
  it("allowlist: who is on it and who has not joined", async () => {
    const r = await ask({ read: "course_allowlist", course: "sec-plus" });
    expect(r.text).toContain("2 emails on the allowlist, 1 with an account, 1 not joined yet");
    expect(r.text).toContain("new@x.org");
    expect(r.text).not.toContain("l1@x.org");
  });
  it("next session: the first dated session from today on", async () => {
    const r = await ask({ read: "course_next_session", course: "sec-plus" });
    expect(r.text).toContain("session 2, Crypto, Tue, Dec 15 at 18:30 Eastern");
  });
  it("next session: says so when the course has no sessions", async () => {
    expect((await ask({ read: "course_next_session", course: "net-plus" })).text).toContain("no sessions are in the saved schedule");
  });
  it("not started: enrolled with no watched video and no attendance", async () => {
    const r = await ask({ read: "course_not_started", course: "sec-plus" });
    expect(r.text).toContain("2 of 3 learners have not started");
    expect(r.text).toContain("l2@x.org");
    expect(r.text).not.toContain("l1@x.org");
  });
});

describe("attendance reads", () => {
  it("who attended and who missed one session", async () => {
    const a = await ask({ read: "session_attended", course: "sec-plus", week: 1 });
    expect(a.text).toContain("1 attended, 2 missed (of 3 enrolled)");
    expect(a.text).toContain("l1@x.org");
    const m = await ask({ read: "session_missed", course: "sec-plus", week: 1 });
    expect(m.text).toContain("l2@x.org");
    expect(m.text).not.toContain("Attended:");
  });
  it("asks for the session number", async () => {
    expect((await ask({ read: "session_missed", course: "sec-plus" })).text).toMatch(/Which session/);
  });
  it("does not report a future session as missed", async () => {
    expect((await ask({ read: "session_missed", course: "sec-plus", week: 2 })).text).toMatch(/nobody has attended yet/);
  });
  it("refuses a session that is not in the schedule", async () => {
    expect((await ask({ read: "session_missed", course: "sec-plus", week: 9 })).text).toMatch(/no session 9/);
  });
});

describe("event reads", () => {
  it("summary: seated, seats left, waitlist, brand", async () => {
    const r = await ask({ read: "event_summary", event: "roblox" });
    expect(r.text).toContain("BGC · Black Girls Code");
    expect(r.text).toContain("2 attendees seated from 2 registrations");
    expect(r.text).toContain("1 of 3 seats left");
    expect(r.text).toContain("1 waitlisted");
    expect(r.text).toContain("1 checked in");
  });
  it("summary: waitlist-only event has zero seats", async () => {
    expect((await ask({ read: "event_summary", event: "Field Ready" })).text).toContain("waitlist only (0 seats)");
  });
  it("attendee list: seated children by name, no parent contact, cancelled left out", async () => {
    const r = await ask({ read: "event_attendees", event: "roblox-day" });
    expect(r.text).toContain("Ann Kim, grade 8 (checked in)");
    expect(r.text).toContain("Zoe Kim");
    expect(r.text).not.toContain("Cy Ray");
    expect(r.text).not.toContain("Bo Lee");
  });
  it("waitlist in order", async () => {
    expect((await ask({ read: "event_waitlist", event: "roblox-day" })).text).toContain("1. Bo Lee");
  });
  it("asks when the event is unknown", async () => {
    expect((await ask({ read: "event_summary", event: "chess club" })).text).toMatch(/couldn't find a event|couldn't find an? event/);
  });
});

describe("learner lookup", () => {
  it("one person by email: programs, progress, last active, certificates", async () => {
    db.tables.students[0].last_activity_at = "2026-12-10T12:00:00Z";
    db.tables.track_completions.push({ student_id: "s1", track_slug: "sec-plus", program_id: "p-cat", completed_at: "2026-12-05T12:00:00Z" });
    const r = await ask({ read: "learner_lookup", person: "L1@x.org" });
    expect(r.text).toContain("First1 Last01");
    expect(r.text).toContain("Last active Thu, Dec 10");
    expect(r.text).toContain("Security+ (BCC · Catalyst): watched 1 of 2, attended 1, certificate Sat, Dec 5");
    expect(r.text).toContain("Certificates: Security+ Sat, Dec 5");
  });
  it("by name; ambiguous names ask which one", async () => {
    const one = await ask({ read: "learner_lookup", person: "First2" });
    expect(one.text).toContain("First2 Last02");
    const many = await ask({ read: "learner_lookup", person: "Last0" });
    expect(many.text).toMatch(/More than one person/);
    expect(many.text).toContain("l1@x.org");
  });
  it("does not treat a wildcard in an email as matching anyone", async () => {
    expect((await ask({ read: "learner_lookup", person: "*1@x.org" })).text).toMatch(/found nobody/);
  });
  it("says so when nobody matches", async () => {
    expect((await ask({ read: "learner_lookup", person: "nobody@x.org" })).text).toMatch(/found nobody/);
  });
});

describe("health", () => {
  it("lists events with no date and courses with no sessions, and says what it cannot see", async () => {
    const r = await ask({ read: "health" });
    expect(r.text).toContain("Events with no date: Field Ready (BCC · Catalyst)");
    expect(r.text).toContain("Courses with no sessions: Network+ (BCC · Catalyst)");
    expect(r.text).toContain("Covers all brands.");
  });
  it("reports failed crons in 24h, stuck runs, and bounces in 7 days", async () => {
    // failureLines reads the real clock; pin it to NOW so the fixture ages stay fixed.
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    onTestFinished(() => { vi.useRealTimers(); });
    const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
    db.tables.cron_runs = [
      { name: "sentinel", started_at: ago(2), ok: false, message: "gateway down" },
      { name: "sentinel", started_at: ago(1), ok: true, message: null },
      { name: "zoom-recordings", started_at: ago(3), ok: null, message: null },
      { name: "old", started_at: ago(30), ok: false, message: "too old" },
    ];
    db.tables.email_events = [
      { type: "bounced", email: "a@x.org", reason: "mailbox full", occurred_at: ago(48) },
      { type: "complained", email: "b@x.org", reason: null, occurred_at: ago(24 * 9) },
    ];
    const t = (await ask({ read: "health" })).text;
    expect(t).toContain("Failed crons in the last 24 hours: sentinel (1x), zoom-recordings (1x).");
    expect(t).toContain("sentinel");
    expect(t).toContain("gateway down");
    expect(t).not.toContain("too old");
    expect(t).toContain("1 bounced");
    expect(t).not.toContain("complaints");
  });
  it("says all clear when nothing failed", async () => {
    const t = (await ask({ read: "health" })).text;
    expect(t).toContain("Crons: 0 runs in the last 24 hours, none failed.");
    expect(t).toContain("no bounces or complaints in the last 7 days");
  });
  it("a hidden course does not count as broken", async () => {
    db.tables.hidden_courses.push({ program_slug: "catalyst", track_slug: "net-plus" });
    expect((await ask({ read: "health" })).text).not.toContain("Network+");
  });
});

describe("help", () => {
  it("lists every intent in plain words, and is not logged", async () => {
    const r = await ask({ read: "help" });
    for (const w of ["enrolled", "allowlist", "next Network+ session", "hasn't started", "registered", "waitlist", "attended", "missed", "Look up", "broken"]) expect(r.text).toContain(w);
    expect(db.writes).toEqual([]);
  });
});

describe("audit log and long lists", () => {
  it("logs each read as slack_read with the actor and row count", async () => {
    await ask({ read: "course_enrollments", course: "sec-plus" });
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0].table).toBe("admin_access_log");
    expect(db.writes[0].payload).toMatchObject({ action: "slack_read", resource: "slack:read:course_enrollments:sec-plus", row_count: 3, program_id: "p-cat", actor_user_id: "admin-1" });
  });
  it("withholds the answer when the audit row cannot be written", async () => {
    db.failInsert = true;
    const r = await ask({ read: "course_enrollments", course: "sec-plus" });
    expect(r.text).toMatch(/audit record/);
    expect(r.text).not.toContain("l1@x.org");
  });
  it("puts 10 rows in the reply and the rest in follow-up messages", async () => {
    db.tables.students = Array.from({ length: 95 }, (_, i) => student(i + 1));
    db.tables.student_tracks = db.tables.students.map((s) => ({ student_id: s.id, track_slug: "sec-plus", program_id: "p-cat" }));
    const r = await ask({ read: "course_enrollments", course: "sec-plus" });
    expect(r.text).toContain("95 learners enrolled");
    expect(r.text.split("\n").filter((l) => l.startsWith("•"))).toHaveLength(10);
    expect(r.followUps).toHaveLength(3); // 85 rows in chunks of 40
  });
  it("caps very long lists and points at the admin export", async () => {
    db.tables.students = Array.from({ length: 260 }, (_, i) => student(i + 1));
    db.tables.student_tracks = db.tables.students.map((s) => ({ student_id: s.id, track_slug: "sec-plus", program_id: "p-cat" }));
    const r = await ask({ read: "course_enrollments", course: "sec-plus" });
    expect(r.followUps?.at(-1)).toMatch(/first 200 of 260.*admin export/);
  });
  it("postReply sends follow-ups privately, one message each", async () => {
    await postReply({ channel: "C1", user: "U1" }, { text: "a", ephemeral: true, followUps: ["b", "c"] });
    const calls = vi.mocked(slackCall).mock.calls;
    expect(calls.map((c) => c[0])).toEqual(["chat.postEphemeral", "chat.postEphemeral", "chat.postEphemeral"]);
  });
});

describe("never writes data", () => {
  it("the only write any read makes is its audit row", async () => {
    for (const read of ["course_enrollments", "course_allowlist", "course_next_session", "course_not_started", "health"] as const) await ask({ read, course: "sec-plus" });
    expect(db.writes.every((w) => w.table === "admin_access_log" && w.payload.action === "slack_read")).toBe(true);
  });
});
