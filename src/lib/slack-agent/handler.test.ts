import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory stand-in for the service client: just enough query surface for the
// four actions and the shared cores. Every write is recorded. No network, no prod.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  writes: [] as { table: string; op: string; payload: unknown }[],
  slackCalls: [] as { method: string; init: unknown }[],
  slackEmail: "fonz.morris@wearebgc.org",
  /** `${table}:${op}` combos that return a Postgres-style error. */
  failOn: new Set<string>(),
  /** `${table}:${op}` combos that throw, like a network failure mid-write. */
  throwOn: new Set<string>(),
  /** Runs just before a write is applied (to simulate a concurrent edit). */
  beforeWrite: null as null | ((table: string, op: string) => void),
}));

// Postgres LIKE with backslash escapes, case-insensitive (what ilike does).
const likeMatch = (value: string, pattern: string) => {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") re += pattern[++i]?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") ?? "";
    else if (c === "%" || c === "*") re += ".*"; // PostgREST reads * as %
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "is").test(value);
};

function makeSvc() {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let op = "select";
      let payload: unknown;
      let lim = Infinity;
      const q: Record<string, unknown> = {};
      const rows = () => (db.tables[table] ??= []);
      const match = (r: Row) => filters.every((f) => f(r));
      q.select = () => q;
      q.eq = (c: string, v: unknown) => {
        const [col, key] = c.split("->>");
        filters.push((r) => (key ? (r[col] as Row | null)?.[key] === v : r[col] === v));
        return q;
      };
      q.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q);
      q.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q);
      q.ilike = (c: string, v: string) => (filters.push((r) => likeMatch(String(r[c]), v)), q);
      q.like = (c: string, v: string) => (filters.push((r) => String(r[c]).startsWith(v.replace(/%$/, ""))), q);
      q.gte = (c: string, v: string) => (filters.push((r) => String(r[c] ?? "9") >= v), q);
      q.order = () => q;
      q.limit = (n: number) => ((lim = n), q);
      for (const m of ["insert", "update", "upsert", "delete"]) {
        q[m] = (p?: unknown) => ((op = m), (payload = p), q);
      }
      const run = () => {
        if (op !== "select") {
          if (db.throwOn.has(`${table}:${op}`)) throw new Error("boom");
          db.beforeWrite?.(table, op);
          if (db.failOn.has(`${table}:${op}`)) return { data: null, error: { code: "XX000", message: "write failed" } };
        }
        if (op === "insert") {
          const list = Array.isArray(payload) ? payload : [payload];
          // The unique index from the claim migration.
          const claimId = (list[0] as Row).metadata && ((list[0] as Row).metadata as Row).claim_id;
          if (table === "admin_access_log" && claimId && rows().some((r) => (r.metadata as Row | null)?.claim_id === claimId)) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          db.writes.push({ table, op, payload: structuredClone(payload) });
          rows().push(...(structuredClone(list) as Row[]));
          return { data: null, error: null };
        }
        if (op === "update") {
          db.writes.push({ table, op, payload });
          const hit = rows().filter(match);
          for (const r of hit) Object.assign(r, payload);
          return { data: hit, error: null };
        }
        if (op === "upsert") {
          db.writes.push({ table, op, payload });
          const p = payload as Row;
          const hit = rows().find((r) => r.program_id === p.program_id && r.track_slug === p.track_slug);
          if (hit) Object.assign(hit, p);
          else rows().push(p);
          return { data: null, error: null };
        }
        return { data: rows().filter(match).slice(0, lim), error: null };
      };
      q.maybeSingle = async () => ({ data: (run().data as Row[])[0] ?? null, error: null });
      q.single = q.maybeSingle;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok);
      return q;
    },
  };
}

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyAnnouncement: vi.fn() }));
vi.mock("@/lib/push", () => ({ sendPushToTrack: vi.fn() }));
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
vi.mock("@/lib/auth/program-access", () => ({
  getProgramGrants: async () => [],
  allowedProgramIds: () => [],
  allowedTrackSlugs: () => null,
}));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({
  assertTrackInActorProgram: vi.fn(async () => {}),
  assertLandingPageInActorProgram: vi.fn(),
  resolveProgramForActor: vi.fn(async () => "prog-1"),
}));
vi.mock("@/app/dashboard/admin/allowlist/actions", () => ({
  parseEmailList: async (raw: string) => [...new Set(raw.split(/\s+/).map((e) => e.toLowerCase()).filter((e) => /@/.test(e)))],
}));
vi.mock("@/lib/slack", () => ({
  slackCall: vi.fn(async (method: string, init: unknown) => {
    db.slackCalls.push({ method, init });
    if (method === "users.info") return { ok: true, user: { id: "U1", profile: { email: db.slackEmail } } };
    return { ok: true };
  }),
}));

import { handleConfirm, handleMessage, postReply, type Deps } from "./handler";
import { resolveSlackActor, REFUSAL } from "./authz";
import { emailPattern } from "@/lib/email-match";
import { cardBlocks, decodeToken, encodeToken } from "./proposal";
import type { Intent } from "./types";

const NOW = Date.UTC(2026, 11, 5, 15, 0, 0);
const blank: Intent = {
  action: "unsupported", course: null, week: null, date: null, time: null, message: null,
  emails: null, landingPage: null, field: null, value: null, clarification: null,
};
const actorOk = () => ({
  ok: true as const,
  actor: { svc: makeSvc() as never, userId: "user-1", email: "fonz.morris@wearebgc.org", role: "super_admin", programId: null, isMaster: true, grants: [] },
});
const noSources = async () => "unused";
const deps = (intent: Partial<Intent>, over: Partial<Deps> = {}): Deps => ({
  resolveActor: async () => actorOk(),
  understand: async () => ({ ...blank, ...intent }),
  now: () => NOW,
  sources: { board: noSources, prs: noSources, deploy: noSources, health: noSources, capture: noSources },
  ...over,
});
const buttonValue = (reply: { blocks?: unknown[] }) => {
  const actions = (reply.blocks as { type: string; elements?: { action_id: string; value: string }[] }[]).find((b) => b.type === "actions");
  return actions!.elements!.find((e) => e.action_id === "slack_agent_confirm")!.value;
};
const writesTo = (t: string) => db.writes.filter((w) => w.table === t);

const auditFinal = () => writesTo("admin_access_log").find((w) => w.op === "update")!.payload as { row_count: number | null; metadata: Record<string, unknown> };

beforeEach(() => {
  vi.stubEnv("SLACK_PROPOSAL_SECRET", "test-proposal-secret");
  db.failOn.clear();
  db.throwOn.clear();
  db.beforeWrite = null;
  db.writes = [];
  db.slackCalls = [];
  db.slackEmail = "fonz.morris@wearebgc.org";
  db.tables = {
    track_overrides: [
      {
        program_id: "prog-1", track_slug: "sec-plus", name: "Security+", short_name: "Security+", updated_at: "2026-12-01T10:00:00.000Z",
        week_summaries: [
          { week: 1, topic: "Intro", icon: "x", date: "2026-12-08", time: "18:00" },
          { week: 2, topic: "Threats", icon: "x", date: "2026-12-15" },
        ],
        programs: { slug: "catalyst", name: "Catalyst" },
      },
      { program_id: "prog-1", track_slug: "net-plus", name: "Network+", week_summaries: null, programs: { slug: "catalyst", name: "Catalyst" } },
      { program_id: "prog-2", track_slug: "sec-plus-bgc", name: "Security+ (BGC)", week_summaries: [], programs: { slug: "bgc", name: "BGC" } },
    ],
    announcements: [],
    allowed_signup_emails: [{ email: "old@x.org", track_slug: "sec-plus" }],
    landing_pages: [{ slug: "hfs", headline: "Home for the Summer", subhead: "Old subhead", program_id: "prog-1", archived_at: null, programs: { slug: "catalyst" } }],
    admin_access_log: [],
  };
});

describe("authorization", () => {
  it("refuses a non-master Slack user before reading the message", async () => {
    db.slackEmail = "someone@wearebgc.org";
    const understand = vi.fn();
    const reply = await handleMessage({ slackUser: "U9", text: "move session 1" }, deps({}, { resolveActor: resolveSlackActor, understand }));
    expect(reply.text).toBe(REFUSAL);
    expect(understand).not.toHaveBeenCalled();
    expect(db.writes).toEqual([]);
  });

  it("lets a master with an LXP account through, and refuses one without", async () => {
    db.tables.students = [{ id: "s1", role: "super_admin", program_id: null, email: "fonz.morris@wearebgc.org" }];
    const ok = await resolveSlackActor("U1");
    expect(ok.ok).toBe(true);
    db.tables.students = [];
    const none = await resolveSlackActor("U1");
    expect(none).toMatchObject({ ok: false });
  });

  it("re-checks authorization on Confirm, not just on the card", async () => {
    const d = deps({ action: "landing_copy", landingPage: "Home for the Summer", field: "subhead", value: "New" });
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    const res = await handleConfirm(
      { slackUser: "U1", value: buttonValue(card) },
      { ...d, resolveActor: async () => ({ ok: false, reply: REFUSAL }) },
    );
    expect(res.text).toBe(REFUSAL);
    expect(writesTo("landing_pages")).toEqual([]);
  });
});

describe("ambiguity asks instead of guessing", () => {
  it("asks which course when two match, and writes nothing", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "announcement", course: "Security", message: "Hi" }));
    expect(reply.blocks).toBeUndefined();
    expect(reply.text).toMatch(/More than one course/);
    expect(db.writes).toEqual([]);
  });

  it("asks when the model reports a missing detail", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "session_schedule", course: "Security+", week: 1 }));
    expect(reply.text).toMatch(/new date or time/);
  });

  it("refuses to invent a session that isn't in the saved schedule", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "session_schedule", course: "Security+", week: 9, date: "2026-12-20" }));
    expect(reply.text).toMatch(/no session 9/);
  });

  it("rejects an impossible or past date", async () => {
    const bad = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "session_schedule", course: "Security+", week: 1, date: "2026-02-31" }));
    expect(bad.text).toMatch(/isn't a real date/);
    const past = await handleMessage({ slackUser: "U1", text: "x" }, deps({ action: "session_schedule", course: "Security+", week: 1, date: "2026-12-01" }));
    expect(past.text).toMatch(/in the past/);
  });
});

describe("session date and time: parse, confirm, execute", () => {
  const intent: Partial<Intent> = { action: "session_schedule", course: "Security+", week: 1, date: "2026-12-10", time: "19:30" };

  it("shows current and new, writes nothing before Confirm", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    expect(JSON.stringify(reply.blocks)).toContain("2026-12-08");
    expect(JSON.stringify(reply.blocks)).toContain("2026-12-10");
    expect(db.writes).toEqual([]);
  });

  it("on Confirm writes through the track overview core and audit-logs before and after", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/^Done\./);
    const upsert = writesTo("track_overrides")[0].payload as { week_summaries: { week: number; date?: string; time?: string }[]; track_slug: string };
    expect(writesTo("track_overrides")[0].op).toBe("update");
    expect(upsert.week_summaries[0]).toMatchObject({ week: 1, date: "2026-12-10", time: "19:30" });
    expect(upsert.week_summaries[1]).toMatchObject({ week: 2, date: "2026-12-15" });
    const claim = writesTo("admin_access_log")[0].payload as { action: string; resource: string; metadata: Record<string, unknown> };
    expect(claim.action).toBe("slack_change");
    expect(claim.resource).toBe("slack:session_schedule:track_overrides:sec-plus:session1");
    expect(claim.metadata).toMatchObject({ via: "slack", status: "started" });
    expect(auditFinal()).toMatchObject({ row_count: 1, metadata: { status: "ok", slack_user_id: "U1", before: { date: "2026-12-08", time: "18:00" }, after: { date: "2026-12-10", time: "19:30" } } });
  });

  it("refuses with the new state when the value changed after the card", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    (db.tables.track_overrides[0].week_summaries as { week: number; date: string }[])[0].date = "2026-12-09";
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/changed after I showed you the card/);
    expect(res.text).toContain("2026-12-09");
    expect(db.writes).toEqual([]);
  });
});

describe("announcement: parse, confirm, execute", () => {
  const intent: Partial<Intent> = { action: "announcement", course: "Network+", message: "Class moves to 7pm." };

  it("states that it also emails, and writes nothing before Confirm", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    expect(JSON.stringify(reply.blocks)).toMatch(/emails and pushes/);
    expect(db.writes).toEqual([]);
  });

  it("posts through the shared core and logs it", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/^Done\./);
    expect(writesTo("announcements")[0].payload).toMatchObject({ track_slug: "net-plus", message: "Class moves to 7pm.", program_id: "prog-1", instructor_id: "user-1" });
    expect(writesTo("admin_access_log")[0].payload).toMatchObject({ action: "slack_change", program_id: "prog-1", resource: "slack:announcement:announcements:net-plus" });
    expect(auditFinal()).toMatchObject({ row_count: 1, metadata: { status: "ok" } });
  });

  it("a double click is refused because a newer announcement now exists", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    const value = buttonValue(card);
    await handleConfirm({ slackUser: "U1", value }, d);
    // The fake store has no ids; give the posted row one the way Postgres would.
    db.tables.announcements[0].id = "a1";
    const second = await handleConfirm({ slackUser: "U1", value }, d);
    expect(second.text).toMatch(/changed after I showed you the card/);
    expect(writesTo("announcements")).toHaveLength(1);
  });
});

describe("allowlist add: parse, confirm, execute", () => {
  const intent: Partial<Intent> = { action: "allowlist_add", course: "Network+", emails: ["A@x.org", "b@x.org"] };

  it("adds only the emails that are missing", async () => {
    db.tables.allowed_signup_emails.push({ email: "a@x.org", track_slug: "net-plus" });
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    expect(db.writes).toEqual([]);
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/Added 1 email/);
    expect(writesTo("allowed_signup_emails")[0].payload).toEqual([{ email: "b@x.org", track_slug: "net-plus", added_by: "user-1" }]);
    expect(auditFinal()).toMatchObject({ row_count: 1, metadata: { after: { added: ["b@x.org"] } } });
  });

  it("says so when everyone is already on the list", async () => {
    db.tables.allowed_signup_emails.push({ email: "a@x.org", track_slug: "net-plus" }, { email: "b@x.org", track_slug: "net-plus" });
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    expect(reply.text).toMatch(/already on/);
  });

  it("refuses when the list changed after the card", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    db.tables.allowed_signup_emails.push({ email: "b@x.org", track_slug: "net-plus" });
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/changed after I showed you the card/);
    expect(writesTo("allowed_signup_emails")).toEqual([]);
  });
});

describe("landing page copy: parse, confirm, execute", () => {
  const intent: Partial<Intent> = { action: "landing_copy", landingPage: "Home for the Summer", field: "subhead", value: "A week that changes things." };

  it("shows the old and new text and writes only after Confirm", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    expect(JSON.stringify(card.blocks)).toContain("Old subhead");
    expect(db.writes).toEqual([]);
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/^Done\./);
    expect(writesTo("landing_pages")[0].payload).toEqual({ subhead: "A week that changes things." });
    expect(auditFinal()).toMatchObject({ metadata: { before: "Old subhead", after: "A week that changes things." } });
  });

  it("refuses when someone edited the page after the card", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    db.tables.landing_pages[0].subhead = "Edited in admin";
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toContain("Edited in admin");
    expect(writesTo("landing_pages")).toEqual([]);
  });

  it("won't blank the headline", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps({ ...intent, field: "headline", value: "  " }));
    expect(reply.text).toMatch(/can't be empty/);
  });
});

describe("confirm guards", () => {
  it("rejects a click from someone other than the requester", async () => {
    const d = deps({ action: "landing_copy", landingPage: "Home for the Summer", field: "subhead", value: "New" });
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    const res = await handleConfirm({ slackUser: "U2", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/Only the person who asked/);
    expect(db.writes).toEqual([]);
  });

  it("rejects an expired card", async () => {
    const d = deps({ action: "landing_copy", landingPage: "Home for the Summer", field: "subhead", value: "New" });
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, { ...d, now: () => NOW + 16 * 60_000 });
    expect(res.text).toMatch(/expired/);
    expect(db.writes).toEqual([]);
  });

  it("rejects a garbage token", async () => {
    const res = await handleConfirm({ slackUser: "U1", value: "nope" }, deps({}));
    expect(res.text).toMatch(/no longer valid/);
  });

  it("degrades politely when the model is unreachable", async () => {
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps({}, { understand: async () => { throw new Error("gateway down"); } }));
    expect(reply.text).toMatch(/can't reach my language model/);
    expect(db.writes).toEqual([]);
  });
});

describe("one click, one execution (claim before execute)", () => {
  const intent: Partial<Intent> = { action: "landing_copy", landingPage: "Home for the Summer", field: "subhead", value: "New copy" };

  it("two simultaneous Confirm clicks execute exactly once", async () => {
    const d = deps(intent);
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    const [a, b] = await Promise.all([
      handleConfirm({ slackUser: "U1", value }, d),
      handleConfirm({ slackUser: "U1", value }, d),
    ]);
    const texts = [a.text, b.text];
    expect(texts.filter((t) => t.startsWith("Done."))).toHaveLength(1);
    expect(texts.filter((t) => /already confirmed/.test(t))).toHaveLength(1);
    expect(writesTo("landing_pages")).toHaveLength(1);
    expect(writesTo("admin_access_log").filter((w) => w.op === "insert")).toHaveLength(1);
  });

  it("inserts the audit claim before the change runs", async () => {
    const d = deps(intent);
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    await handleConfirm({ slackUser: "U1", value }, d);
    const order = db.writes.map((w) => `${w.table}:${w.op}`);
    expect(order).toEqual(["admin_access_log:insert", "landing_pages:update", "admin_access_log:update"]);
  });

  it("refuses to run when the audit claim can't be written", async () => {
    db.failOn.add("admin_access_log:insert");
    const d = deps(intent);
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    const res = await handleConfirm({ slackUser: "U1", value }, d);
    expect(res.text).toMatch(/audit record first.*Nothing was changed/);
    expect(writesTo("landing_pages")).toEqual([]);
  });

  it("when execute throws: audits partial and never claims nothing changed", async () => {
    db.throwOn.add("landing_pages:update");
    const d = deps(intent);
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    const res = await handleConfirm({ slackUser: "U1", value }, d);
    expect(res.text).not.toMatch(/Nothing was changed/);
    expect(res.text).toMatch(/may have gone through.*Check landing_pages:hfs:subhead.*before asking me again/);
    expect(auditFinal()).toMatchObject({ metadata: { status: "partial", error: "boom" } });
  });

  it("reports a failed audit finalize after the change ran", async () => {
    db.failOn.add("admin_access_log:update");
    const d = deps(intent);
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    const res = await handleConfirm({ slackUser: "U1", value }, d);
    expect(res.text).toMatch(/^Done\./);
    expect(res.text).toMatch(/audit log update failed, so tell an admin/);
    expect(res.text).not.toMatch(/Fonz/);
    expect(writesTo("landing_pages")).toHaveLength(1);
  });

  it("audits an action refusal as failed and says nothing was written", async () => {
    const d = deps({ action: "session_schedule", course: "Security+", week: 1, date: "2026-12-10" });
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    // The session disappears after the claim, before execute reads it.
    db.beforeWrite = (table, op) => {
      if (table === "admin_access_log" && op === "insert") db.tables.track_overrides[0].week_summaries = [];
    };
    const res = await handleConfirm({ slackUser: "U1", value }, d);
    expect(res.text).toMatch(/^Couldn't apply that.*Nothing was changed/);
    expect(auditFinal()).toMatchObject({ row_count: 0, metadata: { status: "failed" } });
    expect(writesTo("track_overrides")).toEqual([]);
  });
});

describe("session schedule compare-and-swap", () => {
  const intent: Partial<Intent> = { action: "session_schedule", course: "Security+", week: 1, date: "2026-12-10" };

  it("refuses when the course was edited between read and write", async () => {
    const d = deps(intent);
    const value = buttonValue(await handleMessage({ slackUser: "U1", text: "x" }, d));
    db.beforeWrite = (table, op) => {
      if (table === "track_overrides" && op === "update") db.tables.track_overrides[0].updated_at = "2026-12-05T20:59:59.000Z";
    };
    const res = await handleConfirm({ slackUser: "U1", value }, d);
    expect(res.text).toMatch(/changed after I showed you the card.*Nothing was changed/);
    expect((db.tables.track_overrides[0].week_summaries as { date: string }[])[0].date).toBe("2026-12-08");
    expect(auditFinal()).toMatchObject({ metadata: { status: "failed" } });
  });
});

describe("proposal token", () => {
  const proposal = { kind: "landing_copy", target: { slug: "hfs" }, proposed: { value: "x" }, before: "y", title: "t", rows: [] } as never;

  it("round-trips, carries a nonce, and rejects tampering or the wrong secret", () => {
    const tok = encodeToken(proposal, "U1", NOW)!;
    expect(decodeToken(tok)).toMatchObject({ k: "landing_copy", u: "U1" });
    expect(decodeToken(tok)!.n).toMatch(/^[0-9a-f-]{36}$/);
    expect(encodeToken(proposal, "U1", NOW)).not.toBe(tok);
    const forged = tok.replace('"u":"U1"', '"u":"U2"');
    expect(decodeToken(forged)).toBeNull();
    vi.stubEnv("SLACK_PROPOSAL_SECRET", "another-secret");
    expect(decodeToken(tok)).toBeNull();
    vi.stubEnv("SLACK_PROPOSAL_SECRET", "");
    expect(decodeToken(tok)).toBeNull();
  });

  it("an unsigned token is refused at Confirm", async () => {
    const tok = encodeToken(proposal, "U1", NOW)!;
    const res = await handleConfirm({ slackUser: "U1", value: tok.slice(0, tok.lastIndexOf(".")) }, deps({}));
    expect(res.text).toMatch(/no longer valid/);
  });

  it("card values render as plain_text so Slack formatting and mentions stay inert", () => {
    const blocks = cardBlocks(
      { kind: "landing_copy", target: {}, proposed: {}, before: null, title: "*T*", rows: [{ label: "L", current: "<!channel> _x_", next: "`y` <@U1>" }], note: "n" },
      "tok",
    );
    expect(JSON.stringify(blocks)).not.toContain("mrkdwn");
  });
});

describe("account lookup and reply routing", () => {
  it("escapes LIKE wildcards so an email matches only itself", async () => {
    expect(emailPattern("a_b%c\\d@x.org")).toBe("a\\_b\\%c\\\\d@x.org");
    db.tables.students = [{ id: "1", email: "aXb@x.org" }, { id: "2", email: "A_B@x.org" }];
    const q = makeSvc().from("students") as unknown as { ilike(c: string, v: string): PromiseLike<{ data: { id: string }[] }> };
    const r = await q.ilike("email", emailPattern("a_b@x.org"));
    expect(r.data.map((x) => x.id)).toEqual(["2"]);
  });

  it("still matches a stored mixed-case email", async () => {
    db.tables.students = [{ id: "s1", role: "super_admin", program_id: null, email: "Fonz.Morris@wearebgc.org" }];
    expect((await resolveSlackActor("U1")).ok).toBe(true);
  });

  it("sends cards ephemerally everywhere except a one-to-one DM", async () => {
    const reply = { text: "t", blocks: [], ephemeral: true };
    for (const channel of ["C1", "G1", "D1"]) {
      db.slackCalls = [];
      await postReply({ channel, user: "U1" }, reply);
      expect(db.slackCalls[0].method).toBe(channel === "D1" ? "chat.postMessage" : "chat.postEphemeral");
    }
  });
});

// ── GFX router: ask and capture ─────────────────────────────────────────────
describe("GFX router", () => {
  const calls: string[] = [];
  const sources = {
    board: async () => (calls.push("board"), "board text"),
    prs: async () => (calls.push("prs"), "prs text"),
    deploy: async () => (calls.push("deploy"), "deploy text"),
    health: async () => (calls.push("health"), "health text"),
    capture: async (t: string) => (calls.push(`capture:${t}`), `queued ${t}`),
  };
  const gfx = (intent: Partial<Intent>, over: Partial<Deps> = {}) => deps(intent, { sources, ...over });
  const nonMaster = async () => ({
    ok: true as const,
    actor: { svc: makeSvc() as never, userId: "u2", email: "a@x.org", role: "admin", programId: null, isMaster: false, grants: [] },
  });
  const ask = (topic: Intent["topic"]) => handleMessage({ slackUser: "U1", text: "x" }, gfx({ action: "ask", topic }));

  beforeEach(() => {
    calls.length = 0;
    db.writes.length = 0;
  });

  it("answers each ask topic from its source and writes nothing", async () => {
    expect((await ask("board")).text).toBe("board text");
    expect((await ask("prs")).text).toBe("prs text");
    expect((await ask("deploy")).text).toBe("deploy text");
    expect((await ask("health")).text).toBe("health text");
    expect(calls).toEqual(["board", "prs", "deploy", "health"]);
    expect(db.writes).toHaveLength(0);
  });

  it("an overview asks every source and never shows a Confirm card", async () => {
    const r = await ask("overview");
    expect(r.text).toBe("board text\n\nprs text\n\ndeploy text\n\nhealth text");
    expect(r.blocks).toBeUndefined();
  });

  it("capture queues a draft for the master tier, with no card and no database write", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, gfx({ action: "capture", title: "Fix the footer" }));
    expect(r.text).toBe("queued Fix the footer");
    expect(r.blocks).toBeUndefined();
    expect(calls).toEqual(["capture:Fix the footer"]);
    expect(db.writes).toHaveLength(0);
  });

  it("capture without a title asks instead of queueing", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, gfx({ action: "capture", title: " " }));
    expect(calls).toHaveLength(0);
    expect(r.text).toMatch(/can't run code/);
  });

  it("denies capture to a non-master and queues nothing", async () => {
    const r = await handleMessage({ slackUser: "U2", text: "x" }, gfx({ action: "capture", title: "x" }, { resolveActor: nonMaster }));
    expect(r.text).toMatch(/Only the BCC Academy owners/);
    expect(calls).toHaveLength(0);
  });

  it("a non-master admin can ask about the board but not read platform health", async () => {
    const d = gfx({ action: "ask", topic: "board" }, { resolveActor: nonMaster });
    expect((await handleMessage({ slackUser: "U2", text: "x" }, d)).text).toBe("board text");
    const h = gfx({ action: "ask", topic: "health" }, { resolveActor: nonMaster });
    expect((await handleMessage({ slackUser: "U2", text: "x" }, h)).text).toBe(REFUSAL);
    expect(calls).toEqual(["board"]);
  });

  it("a student-role actor cannot ask", async () => {
    const student = async () => ({ ...(await nonMaster()), actor: { ...(await nonMaster()).actor, role: "student" } });
    const r = await handleMessage({ slackUser: "U2", text: "x" }, gfx({ action: "ask", topic: "board" }, { resolveActor: student }));
    expect(r.text).toBe(REFUSAL);
  });

  it("lxp_change still goes through the Confirm card, not straight to a write", async () => {
    const r = await handleMessage(
      { slackUser: "U1", text: "x" },
      gfx({ action: "announcement", course: "x", message: "hi" }),
    );
    expect(db.writes.filter((w) => w.table === "announcements")).toHaveLength(0);
    expect(r.blocks === undefined || r.ephemeral === true).toBe(true);
  });

  it("anything else gets the two-line capability reply", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, gfx({ action: "unsupported" }));
    expect(r.text.split("\n")).toHaveLength(2);
    expect(r.text).toMatch(/^I'm GFX/);
  });

  it("falls back cleanly when the model is down", async () => {
    const r = await handleMessage({ slackUser: "U1", text: "x" }, gfx({}, { understand: async () => { throw new Error("gateway"); } }));
    expect(r.text).toMatch(/language model/);
  });
});

describe("cloud task relay", () => {
  const SECRET = "tok-SECRET-123";
  const intent: Partial<Intent> = { action: "cloud_task", message: "Research three LMS competitors and write a one page summary." };
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("CLOUD_ROUTINE_FIRE_URL", "https://api.example.test/fire");
    vi.stubEnv("CLOUD_ROUTINE_FIRE_TOKEN", SECRET);
  });
  const ok = (body: unknown = {}) => ({ ok: true, status: 200, json: async () => body });
  const everything = (card: { text: string; blocks?: unknown[] }, res?: { text: string }) =>
    JSON.stringify([card, res, db.writes, db.slackCalls]);

  it("is master only", async () => {
    db.slackEmail = "someone@wearebgc.org";
    const reply = await handleMessage({ slackUser: "U9", text: "x" }, deps(intent, { resolveActor: resolveSlackActor }));
    expect(reply.text).toBe(REFUSAL);
    const nonMaster = { ok: true as const, actor: { ...actorOk().actor, isMaster: false } };
    const r2 = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent, { resolveActor: async () => nonMaster }));
    expect(r2.text).toBe(REFUSAL);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("degrades gracefully when the env is unset", async () => {
    vi.stubEnv("CLOUD_ROUTINE_FIRE_URL", "");
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    expect(reply.text).toMatch(/not set up/);
    expect(reply.blocks).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches nothing until Confirm, then fires once and replies with the run link", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.writes).toEqual([]);
    fetchMock.mockResolvedValue(ok({ claude_code_session_url: "https://claude.ai/code/session_1" }));
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ text: intent.message });
    expect(res.text).toContain("https://claude.ai/code/session_1");
    expect(auditFinal().metadata).toMatchObject({ status: "ok", kind: "cloud_task" });
  });

  it("acknowledges plainly when the API returns no link", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    fetchMock.mockResolvedValue(ok({}));
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/^Done\. Started the cloud task/);
  });

  it("never leaks the token into replies, cards, audit rows or Slack calls", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    fetchMock.mockRejectedValue(new Error(`connect failed with Bearer ${SECRET}`));
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(everything(card, res)).not.toContain(SECRET);
    expect(everything(card, res)).not.toContain("api.example.test");
  });

  it("reports an API error, logs it as failed, and does not leak", async () => {
    const d = deps(intent);
    const card = await handleMessage({ slackUser: "U1", text: "x" }, d);
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ error: SECRET }) });
    const res = await handleConfirm({ slackUser: "U1", value: buttonValue(card) }, d);
    expect(res.text).toMatch(/refused it \(HTTP 429\)/);
    expect(auditFinal().metadata).toMatchObject({ status: "failed" });
    expect(everything(card, res)).not.toContain(SECRET);
  });

  it("stops at the hourly limit before any fetch", async () => {
    db.tables.admin_access_log = Array.from({ length: 5 }, (_, i) => ({
      action: "slack_change", resource: "slack:cloud_task:routine", created_at: new Date(Date.now() - 60_000 * i).toISOString(), metadata: { claim_id: `c${i}` },
    }));
    const reply = await handleMessage({ slackUser: "U1", text: "x" }, deps(intent));
    expect(reply.text).toMatch(/limit/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
