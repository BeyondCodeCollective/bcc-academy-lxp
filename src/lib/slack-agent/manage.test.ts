import { beforeEach, describe, expect, it, vi } from "vitest";

// Step 2 actions: create and change things. The admin-core functions are mocked
// at the module boundary (the admin screens call the same ones), so these tests
// pin what Slack adds: asking instead of guessing, the card text, the stale
// check, the audit row, master-only access, and that nothing reaches real Slack
// or email. A small in-memory service client serves the reads.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  writes: [] as { table: string; op: string; payload: unknown }[],
  calls: [] as { fn: string; args: unknown[] }[],
  slackCalls: [] as string[],
  failCore: new Set<string>(),
}));

function makeSvc() {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let op = "select";
      let payload: unknown;
      let lim = Infinity;
      const q: Record<string, unknown> = {};
      const rows = () => (db.tables[table] ??= []);
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), q);
      q.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q);
      q.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q);
      q.ilike = (c: string, v: string) => (filters.push((r) => String(r[c]).toLowerCase() === v.replace(/\\/g, "").toLowerCase()), q);
      q.order = () => q;
      q.limit = (n: number) => ((lim = n), q);
      for (const m of ["insert", "update", "upsert", "delete"]) q[m] = (p?: unknown) => ((op = m), (payload = p), q);
      const run = () => {
        if (op === "insert") {
          const list = Array.isArray(payload) ? payload : [payload];
          const claimId = ((list[0] as Row).metadata as Row | undefined)?.claim_id;
          if (table === "admin_access_log" && claimId && rows().some((r) => (r.metadata as Row | null)?.claim_id === claimId)) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          db.writes.push({ table, op, payload: structuredClone(payload) });
          rows().push(...(structuredClone(list) as Row[]));
          return { data: null, error: null };
        }
        if (op === "update") {
          db.writes.push({ table, op, payload });
          const hit = rows().filter((r) => filters.every((f) => f(r)));
          for (const r of hit) Object.assign(r, payload);
          return { data: hit, error: null };
        }
        return { data: rows().filter((r) => filters.every((f) => f(r))).slice(0, lim), error: null };
      };
      q.maybeSingle = async () => ({ data: (run().data as Row[])[0] ?? null, error: null });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok);
      return q;
    },
  };
}

const record = (fn: string, ...args: unknown[]) => db.calls.push({ fn, args });

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyAnnouncement: vi.fn(() => db.slackCalls.push("email")) }));
vi.mock("@/lib/push", () => ({ sendPushToTrack: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => db.slackCalls.push("email")) }));
vi.mock("@/lib/ta-changes", () => ({
  recordIfAssistant: vi.fn(async () => {}),
  isAssistantOn: vi.fn(async () => false),
  changedFields: vi.fn(() => []),
  recordTaChange: vi.fn(),
  listPhrase: vi.fn(),
  truncate: (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s),
  OVERVIEW_FIELD_LABELS: {},
  SESSION_FIELD_LABELS: {},
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => makeSvc(), createClient: vi.fn() }));
vi.mock("@/lib/auth/program-access", () => ({ getProgramGrants: async () => [], allowedProgramIds: () => [], allowedTrackSlugs: () => null }));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({
  assertTrackInActorProgram: vi.fn(async () => {}),
  assertLandingPageInActorProgram: vi.fn(),
  assertStudentInActorProgram: vi.fn(async () => {}),
  resolveProgramForActor: vi.fn(async () => "prog-1"),
  allowedProgramIdsForActor: vi.fn(() => null),
}));
vi.mock("@/app/dashboard/admin/allowlist/actions", () => ({ parseEmailList: async () => [] }));
vi.mock("@/lib/slack", () => ({
  slackCall: vi.fn(async (method: string) => {
    db.slackCalls.push(method);
    return method === "users.info" ? { ok: true, user: { id: "U1", profile: { email: "fonz.morris@wearebgc.org" } } } : { ok: true };
  }),
}));
vi.mock("@/lib/admin-core/course-create", () => ({
  revalidateCourseSurfaces: vi.fn(),
  createCourseCore: vi.fn(async (_a: unknown, input: unknown) => {
    record("createCourse", input);
    if (db.failCore.has("createCourse")) return { success: false, error: "Failed to create course." };
    return { success: true, slug: "intro-to-ai", joinUrl: "", landingSlug: "intro-to-ai", landingCreated: true };
  }),
  hideCourseCore: vi.fn(async (_a: unknown, ...args: unknown[]) => {
    record("hideCourse", ...args);
    return db.failCore.has("hideCourse") ? { success: false, error: "x" } : { success: true };
  }),
  showCourseCore: vi.fn(async (_a: unknown, ...args: unknown[]) => {
    record("showCourse", ...args);
    return { success: true };
  }),
}));
vi.mock("@/lib/admin-core/track-overview", () => ({
  saveTrackOverviewCore: vi.fn(async (_a: unknown, ...args: unknown[]) => record("saveOverview", ...args)),
  StaleWriteError: class extends Error {},
}));
vi.mock("@/lib/admin-core/enrollment", () => ({
  assignStudentTrackCore: vi.fn(async (_a: unknown, ...args: unknown[]) => record("assign", ...args)),
  removeStudentTrackCore: vi.fn(async (_a: unknown, ...args: unknown[]) => record("remove", ...args)),
  setStudentCohortCore: vi.fn(async (_a: unknown, ...args: unknown[]) => record("cohort", ...args)),
}));
vi.mock("@/lib/admin-core/events", async (orig) => ({
  ...(await orig<typeof import("@/lib/admin-core/events")>()),
  createEventCore: vi.fn(async (_a: unknown, ...args: unknown[]) => {
    record("createEvent", ...args);
    return { ok: true, id: "ev-new" };
  }),
  setEventStatusCore: vi.fn(async (_a: unknown, ...args: unknown[]) => {
    record("eventStatus", ...args);
    return { ok: true };
  }),
}));

import { handleConfirm, handleMessage, type Deps } from "./handler";
import type { Intent } from "./types";

const NOW = Date.UTC(2026, 11, 5, 15, 0, 0);
const blank: Intent = {
  action: "unsupported", course: null, week: null, date: null, time: null, message: null,
  emails: null, landingPage: null, field: null, value: null, clarification: null,
};
const master = { svc: makeSvc() as never, userId: "user-1", email: "fonz.morris@wearebgc.org", role: "super_admin", programId: null, isMaster: true, grants: [] };
const deps = (intent: Partial<Intent>, over: Partial<Deps> = {}): Deps => ({
  resolveActor: async () => ({ ok: true as const, actor: { ...master, svc: makeSvc() as never } }),
  understand: async () => ({ ...blank, ...intent }),
  now: () => NOW,
  sources: { board: async () => "", prs: async () => "", deploy: async () => "", health: async () => "", capture: async () => "" },
  ...over,
});
const buttonValue = (reply: { blocks?: unknown[] }) => {
  const actions = (reply.blocks as { type: string; elements?: { action_id: string; value: string }[] }[]).find((b) => b.type === "actions");
  return actions!.elements!.find((e) => e.action_id === "slack_agent_confirm")!.value;
};
const cardText = (reply: { blocks?: unknown[] }) => JSON.stringify(reply.blocks);
const called = (fn: string) => db.calls.filter((c) => c.fn === fn);
const finalAudit = () => db.writes.filter((w) => w.table === "admin_access_log" && w.op === "update")[0]?.payload as { metadata: Record<string, unknown> };
const run = async (intent: Partial<Intent>) => {
  const d = deps(intent);
  const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
  return { d, card, confirm: () => handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d) };
};

beforeEach(() => {
  vi.stubEnv("SLACK_PROPOSAL_SECRET", "test-proposal-secret");
  db.writes = [];
  db.calls = [];
  db.slackCalls = [];
  db.failCore.clear();
  db.tables = {
    programs: [
      { id: "prog-1", slug: "catalyst", name: "Catalyst", org: "bcc" },
      { id: "prog-2", slug: "bgc", name: "Black Girls Code", org: "bgc" },
    ],
    track_overrides: [
      { program_id: "prog-1", track_slug: "sec-plus", name: "Security+", week_summaries: [], programs: { slug: "catalyst", name: "Catalyst" } },
      { program_id: "prog-1", track_slug: "net-plus", name: "Network+", week_summaries: [], programs: { slug: "catalyst", name: "Catalyst" } },
    ],
    hidden_courses: [],
    students: [
      { id: "s1", first_name: "Dana", last_name: "Lee", email: "dana@example.org", program_id: "prog-1", is_test: false, cohort_id: null },
    ],
    student_tracks: [{ student_id: "s1", track_slug: "sec-plus" }],
    cohorts: [
      { id: "c1", name: "spring", display_name: "Spring", track_slug: "sec-plus", program_id: "prog-1" },
      { id: "c2", name: "fall", display_name: "Fall", track_slug: "sec-plus", program_id: "prog-1" },
    ],
    events: [
      { id: "ev1", slug: "robotics-day", title: "Robotics Day", status: "draft", program_id: "prog-2", archived_at: null },
    ],
    admin_access_log: [],
  };
});

describe("create a draft course", () => {
  const intent: Partial<Intent> = {
    action: "course_create", title: "Intro to AI", program: "Catalyst", professor: "Dr. Lee",
    description: "A first course.", sessionDates: ["2026-12-14", "2026-12-21"],
  };

  it("shows a hidden-draft card with the brand and program, writes nothing yet", async () => {
    const card = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    const text = cardText(card);
    expect(text).toContain("BCC · Catalyst");
    expect(text).toContain("Dr. Lee");
    expect(text).toMatch(/hidden/i);
    expect(text).toMatch(/No email/);
    expect(db.writes).toEqual([]);
    expect(db.calls).toEqual([]);
  });

  it("on Confirm creates, hides, then saves the schedule, in that order, with an audit row", async () => {
    const { confirm } = await run(intent);
    const res = await confirm();
    expect(res.text).toMatch(/^Done\./);
    expect(db.calls.map((c) => c.fn)).toEqual(["createCourse", "hideCourse", "saveOverview"]);
    expect(called("createCourse")[0].args[0]).toMatchObject({ name: "Intro to AI", instructor: "Dr. Lee", totalWeeks: 2, sessionsPerWeek: 1, programSlug: "catalyst" });
    expect(called("hideCourse")[0].args).toEqual(["catalyst", "intro-to-ai"]);
    const overview = called("saveOverview")[0].args[1] as { start_date: string; description: string; week_summaries: { week: number; date: string }[] };
    expect(overview).toMatchObject({ start_date: "2026-12-14", description: "A first course." });
    expect(overview.week_summaries.map((w) => w.date)).toEqual(["2026-12-14", "2026-12-21"]);
    const claim = db.writes.find((w) => w.table === "admin_access_log")!.payload as { action: string };
    expect(claim.action).toBe("slack_change");
    expect(finalAudit().metadata).toMatchObject({ status: "ok", after: { slug: "intro-to-ai", hidden: true, sessions: 2 } });
    expect(db.slackCalls.filter((c) => c === "email")).toEqual([]);
  });

  it("asks instead of guessing when something is missing", async () => {
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, professor: null }))).text).toMatch(/Who is the professor/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, sessionDates: [] }))).text).toMatch(/Which dates/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, sessionDates: ["2026-12-01"] }))).text).toMatch(/in the past/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, sessionDates: ["2026-02-30"] }))).text).toMatch(/isn't a real date/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, program: "Nope" }))).text).toMatch(/program/i);
  });

  it("refuses a name that already exists in the program", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, title: "Sec Plus" }));
    expect(r.text).toMatch(/already has a course/);
  });

  it("refuses on Confirm if the course appeared after the card (stale check)", async () => {
    const { confirm } = await run(intent);
    db.tables.track_overrides.push({ program_id: "prog-1", track_slug: "intro-to-ai", name: "Intro to AI" });
    const res = await confirm();
    expect(res.text).toMatch(/changed after I showed you the card/);
    expect(db.calls).toEqual([]);
  });

  it("reports a failed hide so a visible half-built course is never silent", async () => {
    db.failCore.add("hideCourse");
    const { confirm } = await run(intent);
    const res = await confirm();
    expect(res.text).toMatch(/could not hide it/);
    expect(called("saveOverview")).toEqual([]);
  });

  it("is master-only", async () => {
    const d = deps(intent, { resolveActor: async () => ({ ok: true as const, actor: { ...master, isMaster: false, role: "admin" } }) });
    const r = await handleMessage({ slackUser: "U1", text: "x" }, d);
    expect(r.blocks).toBeUndefined();
    expect(db.calls).toEqual([]);
  });
});

describe("create an event", () => {
  const intent: Partial<Intent> = {
    action: "event_create", title: "Spring Showcase", program: "BGC", date: "2026-12-20", time: "10:00",
    timezone: "America/New_York", format: "virtual", capacity: 40, description: "Come see projects.",
  };

  it("is a draft unless asked to open, and the card says no email goes out", async () => {
    const card = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    const text = cardText(card);
    expect(text).toContain("BGC · Black Girls Code");
    expect(text).toContain("Draft");
    expect(text).toMatch(/No email/);
    expect(db.calls).toEqual([]);
  });

  it("creates it as a draft through the shared core and audit-logs it", async () => {
    const { confirm } = await run(intent);
    expect((await confirm()).text).toMatch(/^Done\./);
    const [programSlug, input] = called("createEvent")[0].args as [string, Record<string, unknown>];
    expect(programSlug).toBe("bgc");
    expect(input).toMatchObject({ title: "Spring Showcase", slug: "spring-showcase", status: "draft", capacity: "40", date: "2026-12-20", startTime: "10:00" });
    expect(finalAudit().metadata).toMatchObject({ status: "ok", after: { id: "ev-new", status: "draft" } });
    expect(db.slackCalls.filter((c) => c === "email")).toEqual([]);
  });

  it("opens it only when asked to", async () => {
    const { card, confirm } = await run({ ...intent, openNow: true });
    expect(cardText(card)).toContain("Open for registration");
    await confirm();
    expect((called("createEvent")[0].args[1] as { status: string }).status).toBe("open");
  });

  it("asks for what is missing", async () => {
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, time: null }))).text).toMatch(/What time/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, date: null }))).text).toMatch(/What date/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, format: null }))).text).toMatch(/Where is it/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, date: "2026-11-01" }))).text).toMatch(/in the past/);
  });

  it("refuses a duplicate address, before and after the card", async () => {
    db.tables.events.push({ id: "ev2", slug: "spring-showcase", title: "x", status: "draft", program_id: "prog-2", archived_at: null });
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps(intent))).text).toMatch(/already has an event/);
  });

  it("stale check: refuses if the event appeared after the card", async () => {
    const { confirm } = await run(intent);
    db.tables.events.push({ id: "ev2", slug: "spring-showcase", title: "x", status: "draft", program_id: "prog-2", archived_at: null });
    expect((await confirm()).text).toMatch(/changed after I showed you the card/);
    expect(db.calls).toEqual([]);
  });
});

describe("open, draft or close an event", () => {
  it("states the effect of opening, including the hourly waitlist run", async () => {
    const card = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "event_status", event: "Robotics Day", value: "open" }));
    const text = cardText(card);
    expect(text).toContain("BGC · Black Girls Code");
    expect(text).toMatch(/Families can register/);
    expect(text).toMatch(/hourly run/);
  });

  it("changes the status through the shared core and records before and after", async () => {
    const { confirm } = await run({ action: "event_status", event: "Robotics Day", value: "publish" });
    expect((await confirm()).text).toMatch(/^Done\./);
    expect(called("eventStatus")[0].args).toEqual(["ev1", "open"]);
    expect(finalAudit().metadata).toMatchObject({ before: "draft", after: "open" });
  });

  it("does nothing when it already has that status, and asks when the value is unclear", async () => {
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "event_status", event: "Robotics Day", value: "draft" }))).text).toMatch(/already draft/);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "event_status", event: "Robotics Day", value: "maybe" }))).text).toMatch(/open it/);
  });

  it("asks when two events match", async () => {
    db.tables.events.push({ id: "ev3", slug: "robotics-night", title: "Robotics Night", status: "draft", program_id: "prog-2", archived_at: null });
    const r = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "event_status", event: "Robotics", value: "open" }));
    expect(r.text).toMatch(/Robotics Day/);
    expect(r.text).toMatch(/Robotics Night/);
    expect(r.blocks).toBeUndefined();
  });

  it("stale check: refuses if someone changed the status after the card", async () => {
    const { confirm } = await run({ action: "event_status", event: "Robotics Day", value: "open" });
    db.tables.events[0].status = "closed";
    expect((await confirm()).text).toMatch(/changed after I showed you the card/);
    expect(db.calls).toEqual([]);
  });
});

describe("publish or unpublish a course", () => {
  it("publish means show: removes the hide, and the card states the effect", async () => {
    db.tables.hidden_courses.push({ program_slug: "catalyst", track_slug: "net-plus" });
    const { card, confirm } = await run({ action: "course_visibility", course: "Network+", value: "publish" });
    expect(cardText(card)).toMatch(/Publishes the course/);
    expect(cardText(card)).toMatch(/does not publish the landing page/);
    expect((await confirm()).text).toMatch(/^Done\./);
    expect(called("showCourse")[0].args).toEqual(["net-plus"]);
  });

  it("unpublish means hide, reversibly", async () => {
    const { card, confirm } = await run({ action: "course_visibility", course: "Network+", value: "unpublish" });
    expect(cardText(card)).toMatch(/Reversible, nothing is deleted/);
    await confirm();
    expect(called("hideCourse")[0].args).toEqual(["catalyst", "net-plus"]);
  });
});

describe("enroll, unenroll, move", () => {
  const base: Partial<Intent> = { action: "enrollment", person: "dana@example.org" };

  it("enrolls: the card says no email, then uses the shared enrollment core", async () => {
    const { card, confirm } = await run({ ...base, op: "enroll", course: "Network+" });
    expect(cardText(card)).toMatch(/No email is sent/);
    expect(cardText(card)).toContain("BCC · Catalyst");
    expect((await confirm()).text).toMatch(/^Done\./);
    expect(called("assign")[0].args).toEqual(["s1", "net-plus", "catalyst"]);
    expect(db.slackCalls.filter((c) => c === "email")).toEqual([]);
  });

  it("does nothing when already enrolled", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...base, op: "enroll", course: "Security+" }));
    expect(r.text).toMatch(/already enrolled/);
  });

  it("unenrolls and says it also removes the allowlist entry and keeps progress", async () => {
    const { card, confirm } = await run({ ...base, op: "unenroll", course: "Security+" });
    expect(cardText(card)).toMatch(/allowlist entry/);
    expect(cardText(card)).toMatch(/progress and attendance records stay/);
    await confirm();
    expect(called("remove")[0].args).toEqual(["s1", "sec-plus", "catalyst"]);
  });

  it("will not unenroll someone who is not enrolled", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...base, op: "unenroll", course: "Network+" }));
    expect(r.text).toMatch(/not enrolled/);
  });

  it("moves between courses: adds first, then removes", async () => {
    const { confirm } = await run({ ...base, op: "move", course: "Security+", toCourse: "Network+" });
    await confirm();
    expect(db.calls.map((c) => c.fn)).toEqual(["assign", "remove"]);
    expect(called("assign")[0].args[1]).toBe("net-plus");
    expect(called("remove")[0].args[1]).toBe("sec-plus");
  });

  it("moves between cohorts and asks when the cohort is missing", async () => {
    const { confirm } = await run({ ...base, op: "cohort", course: "Security+", cohort: "Fall" });
    await confirm();
    expect(called("cohort")[0].args).toEqual(["s1", "c2"]);
    expect((await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...base, op: "cohort", course: "Security+", cohort: null }))).text).toMatch(/Which cohort/);
  });

  it("asks when the learner is ambiguous or unknown", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...base, person: "nobody@example.org", op: "enroll", course: "Network+" }));
    expect(r.text).toMatch(/couldn't find a learner/);
    expect(db.calls).toEqual([]);
  });

  it("stale check: refuses if the enrollment changed after the card", async () => {
    const { confirm } = await run({ ...base, op: "enroll", course: "Network+" });
    db.tables.student_tracks.push({ student_id: "s1", track_slug: "net-plus" });
    expect((await confirm()).text).toMatch(/changed after I showed you the card/);
    expect(db.calls).toEqual([]);
  });

  it("audit row names the claim and the outcome", async () => {
    const { confirm } = await run({ ...base, op: "enroll", course: "Network+" });
    await confirm();
    const claim = db.writes.find((w) => w.table === "admin_access_log")!.payload as { action: string; resource: string };
    expect(claim.action).toBe("slack_change");
    expect(claim.resource).toContain("enrollment");
    expect(finalAudit().metadata).toMatchObject({ status: "ok" });
  });
});
