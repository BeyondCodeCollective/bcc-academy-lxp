import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory stand-in for the service client (same shape as the Slack agent's
// tests). Every write is recorded. No network, no prod.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  writes: [] as { table: string; op: string; payload: unknown }[],
  failOn: new Set<string>(),
  throwOn: new Set<string>(),
  beforeWrite: null as null | ((table: string, op: string) => void),
  session: null as null | { userId: string; userEmail: string; student: { id: string; role: string } },
  previewing: false,
}));

// Postgres LIKE with backslash escapes, case-insensitive (what ilike does).
const likeMatch = (value: string, pattern: string) => {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") re += pattern[++i]?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") ?? "";
    else if (c === "%") re += ".*";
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
vi.mock("@/lib/auth/program-access", () => ({ getProgramGrants: async () => [], allowedProgramIds: () => [], allowedTrackSlugs: () => null }));
vi.mock("@/lib/auth/session", () => ({ getSessionContext: async () => db.session }));
vi.mock("@/lib/auth/preview-mode", () => ({ isPreviewingAsStudent: async () => db.previewing }));
vi.mock("@/lib/programs/server", () => ({ getProgram: async () => ({ slug: "catalyst" }) }));
vi.mock("@/lib/ai/model", () => ({ aiModel: () => "test" }));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({
  assertTrackInActorProgram: vi.fn(async () => {}),
  assertLandingPageInActorProgram: vi.fn(),
  resolveProgramForActor: vi.fn(async () => "prog-1"),
}));
vi.mock("@/app/dashboard/admin/allowlist/actions", () => ({ parseEmailList: async () => [] }));
vi.mock("@/lib/slack", () => ({ slackCall: vi.fn() }));

import { confirm, gate, propose, resolveScope, type Deps } from "./index";

const NOW = Date.UTC(2026, 11, 5, 15, 0, 0);
const MASTER = "fonz.morris@wearebgc.org";
const parsed = (p: Record<string, unknown>) => ({ action: "unsupported", field: null, week: null, date: null, time: null, value: null, clarification: null, ...p });
const deps = (p: Record<string, unknown>): Deps => ({ parse: async () => parsed(p) as never, now: () => NOW });
const writesTo = (t: string) => db.writes.filter((w) => w.table === t);
const courseWrites = () => writesTo("track_overrides").filter((w) => w.op !== "insert");

async function actorAndScope(slug = "sec-plus") {
  const g = await gate();
  if (!g.ok) throw new Error("gate");
  const scope = await resolveScope(g.actor, slug);
  if (!scope) throw new Error("scope");
  return { actor: g.actor, scope };
}

beforeEach(() => {
  vi.stubEnv("SLACK_PROPOSAL_SECRET", "test-proposal-secret");
  db.failOn.clear();
  db.throwOn.clear();
  db.beforeWrite = null;
  db.writes = [];
  db.previewing = false;
  db.session = { userId: "u1", userEmail: MASTER, student: { id: "u1", role: "super_admin" } };
  db.tables = {
    students: [{ id: "u1", program_id: null }],
    track_overrides: [
      {
        program_id: "prog-1", track_slug: "sec-plus", name: "Security+", short_name: "Security+", description: "Old blurb", instructor: "Ada", updated_at: "2026-12-01T10:00:00.000Z",
        week_summaries: [{ week: 1, topic: "Intro", icon: "x", date: "2026-12-08" }],
        programs: { slug: "catalyst" },
      },
      { program_id: "prog-1", track_slug: "net-plus", name: "Network+", week_summaries: null, updated_at: "2026-12-01T10:00:00.000Z", programs: { slug: "catalyst" } },
    ],
    announcements: [],
    hidden_courses: [],
    admin_access_log: [],
  };
});

describe("gate", () => {
  it("lets a master through", async () => {
    expect((await gate()).ok).toBe(true);
  });
  it("rejects a non-master admin", async () => {
    db.session = { userId: "u2", userEmail: "admin@wearebgc.org", student: { id: "u2", role: "admin" } };
    expect(await gate()).toEqual({ ok: false, status: 403 });
  });
  it("rejects a master who is previewing as a student", async () => {
    db.previewing = true;
    expect(await gate()).toEqual({ ok: false, status: 403 });
  });
  it("rejects a signed-out request", async () => {
    db.session = null;
    expect(await gate()).toEqual({ ok: false, status: 401 });
  });
});

describe("scope", () => {
  it("only resolves a course that exists, from the slug alone", async () => {
    const { actor } = await actorAndScope();
    expect(await resolveScope(actor, "nope")).toBeNull();
    expect(await resolveScope(actor, { $ne: 1 })).toBeNull();
    expect((await resolveScope(actor, "net-plus"))?.programId).toBe("prog-1");
  });
  it("refuses a Confirm token minted for another course", async () => {
    const a = await actorAndScope("sec-plus");
    const card = await propose(a.actor, a.scope, "rename", deps({ action: "course_field", field: "name", value: "Sec Plus" }));
    const other = await actorAndScope("net-plus");
    const res = await confirm(other.actor, other.scope, card.card!.token, deps({}));
    expect(res.reply).toMatch(/different course/);
    expect(courseWrites()).toEqual([]);
  });
  it("ignores a course named in the message: the page's course is used", async () => {
    const { actor, scope } = await actorAndScope("sec-plus");
    const card = await propose(actor, scope, "rename Network+", deps({ action: "course_field", field: "name", value: "X" }));
    expect(card.card?.title).toBe("Security+");
  });
});

describe("propose and confirm", () => {
  it("writes nothing until Confirm", async () => {
    const { actor, scope } = await actorAndScope();
    const card = await propose(actor, scope, "change the description", deps({ action: "course_field", field: "description", value: "New blurb" }));
    expect(card.card?.rows).toEqual([{ label: "Description", current: "Old blurb", next: "New blurb" }]);
    expect(db.writes).toEqual([]);
  });

  it("applies on Confirm, writes an audit row marked web, and a replay changes nothing", async () => {
    const { actor, scope } = await actorAndScope();
    const card = await propose(actor, scope, "change the description", deps({ action: "course_field", field: "description", value: "New blurb" }));
    const res = await confirm(actor, scope, card.card!.token, deps({}));
    expect(res.reply).toMatch(/^Done\./);
    expect(db.tables.track_overrides[0].description).toBe("New blurb");
    const audit = db.tables.admin_access_log[0] as { metadata: Record<string, unknown>; resource: string };
    expect(audit.metadata).toMatchObject({ via: "web", status: "ok", kind: "course_field", actor_email: MASTER, before: "Old blurb", after: "New blurb" });
    const again = await confirm(actor, scope, card.card!.token, deps({}));
    expect(again.reply).toMatch(/Nothing was changed/);
    expect(courseWrites()).toHaveLength(1);
  });

  it("edits one session topic", async () => {
    const { actor, scope } = await actorAndScope();
    const card = await propose(actor, scope, "x", deps({ action: "course_field", field: "week_topic", week: 1, value: "Threat models" }));
    await confirm(actor, scope, card.card!.token, deps({}));
    expect((db.tables.track_overrides[0].week_summaries as { topic: string }[])[0].topic).toBe("Threat models");
  });

  it("hides and shows a course", async () => {
    const { actor, scope } = await actorAndScope();
    const card = await propose(actor, scope, "hide it", deps({ action: "course_visibility", value: "hide" }));
    await confirm(actor, scope, card.card!.token, deps({}));
    expect(db.tables.hidden_courses).toHaveLength(1);
  });

  it("refuses to apply when the value moved after the card was shown", async () => {
    const { actor, scope } = await actorAndScope();
    const card = await propose(actor, scope, "x", deps({ action: "course_field", field: "name", value: "New name" }));
    db.tables.track_overrides[0].name = "Someone else's edit";
    const res = await confirm(actor, scope, card.card!.token, deps({}));
    expect(res.reply).toMatch(/changed after I showed you/);
    expect(courseWrites()).toEqual([]);
  });

  it("rejects another person's token", async () => {
    const { actor, scope } = await actorAndScope();
    const card = await propose(actor, scope, "x", deps({ action: "course_field", field: "name", value: "N" }));
    const res = await confirm({ ...actor, userId: "u2" }, scope, card.card!.token, deps({}));
    expect(res.reply).toMatch(/Only the person who asked/);
  });

  it("rejects a forged or expired token", async () => {
    const { actor, scope } = await actorAndScope();
    expect((await confirm(actor, scope, "garbage", deps({}))).reply).toMatch(/no longer valid/);
    const card = await propose(actor, scope, "x", deps({ action: "course_field", field: "name", value: "N" }));
    const late = await confirm(actor, scope, card.card!.token, { ...deps({}), now: () => NOW + 16 * 60_000 });
    expect(late.reply).toMatch(/expired/);
    expect(db.writes).toEqual([]);
  });

  it("sends non-course requests to the issue path without writing", async () => {
    const { actor, scope } = await actorAndScope();
    const r = await propose(actor, scope, "make the header blue", deps({ action: "unsupported" }));
    expect(r.reply).toMatch(/GitHub issue/);
    expect(r.offerBoard).toBeTruthy();
    expect(db.writes).toEqual([]);
  });

  it("degrades when the model is down", async () => {
    const { actor, scope } = await actorAndScope();
    const r = await propose(actor, scope, "x", { now: () => NOW, parse: async () => { throw new Error("gateway"); } });
    expect(r.reply).toMatch(/can't reach my language model/);
    expect(db.writes).toEqual([]);
  });
});
