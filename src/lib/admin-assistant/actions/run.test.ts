import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

const { exec, undoExec, state, defs } = vi.hoisted(() => {
  const exec = vi.fn();
  const undoExec = vi.fn();
  const state = { current: { n: 1 } as unknown };
  const defs = {
    course_field: {
      capability: "manage_courses",
      readCurrent: async () => state.current,
      describeValue: () => "changed",
      resourceFor: () => "the course",
      execute: (...a: unknown[]) => exec(...a),
      undo: () => ({ kind: "course_visibility", target: { programId: "p-bcc" }, proposed: { back: true } }),
    },
    course_visibility: {
      capability: "manage_courses",
      readCurrent: async () => state.current,
      describeValue: () => "x",
      resourceFor: () => "the course",
      execute: (...a: unknown[]) => undoExec(...a),
      undo: () => null,
    },
  };
  return { exec, undoExec, state, defs };
});
vi.mock("./registry", () => ({ WEB_DEFS: defs }));
vi.mock("@/lib/roles", () => ({ hasCapability: (role: string, cap: string) => role === "admin" && cap === "manage_courses" }));

import { confirmProposal, cancelProposal, undoProposal, type RunScope } from "./run";
import { hashValue } from "@/lib/slack-agent/proposal";

type Row = Record<string, unknown>;

// Stateful in-memory table with the few calls run.ts makes.
function fakeSvc(rows: Row[]) {
  const q = (mode: "select" | "update" | "insert", patch?: Row) => {
    const preds: ((r: Row) => boolean)[] = [];
    const hit = () => rows.filter((r) => preds.every((p) => p(r)));
    const api: Record<string, unknown> = {
      eq: (c: string, v: unknown) => (preds.push((r) => r[c] === v), api),
      select: () => api,
      maybeSingle: async () => ({ data: hit()[0] ?? null }),
      single: async () => ({ data: mode === "insert" ? rows[rows.length - 1] : hit()[0] ?? null }),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
        const m = mode === "update" ? hit() : [];
        if (mode === "update") m.forEach((r) => Object.assign(r, patch));
        return Promise.resolve({ data: mode === "update" ? m : hit(), error: null }).then(ok, bad);
      },
    };
    if (mode === "insert") rows.push({ id: `audit-${rows.length}`, ...patch });
    return api;
  };
  return { from: () => ({ select: () => q("select"), update: (p: Row) => q("update", p), insert: (p: Row) => q("insert", p) }) } as unknown as SupabaseClient;
}

const base = (over: Row = {}): Row => ({
  id: "a1", actor_id: "u1", program_id: "p-bcc", kind: "course_field", status: "proposed", title: "Rename", target: { programId: "p-bcc" },
  payload: {}, card: {}, row_count: 1, needs_second_confirm: false, before_hash: hashValue({ n: 1 }), before: { n: 1 }, undo: null,
  executed_at: null, expires_at: new Date(Date.now() + 60_000).toISOString(), ...over,
});
const scope = (rows: Row[], over: Partial<RunScope> = {}): RunScope => ({
  svc: fakeSvc(rows),
  actor: { userId: "u1", role: "admin", isMaster: false } as RunScope["actor"],
  scopeProgramIds: ["p-bcc"],
  ...over,
});

beforeEach(() => {
  state.current = { n: 1 };
  exec.mockReset().mockResolvedValue({ ok: true, summary: "Done.", rowCount: 1 });
  undoExec.mockReset().mockResolvedValue({ ok: true, summary: "Put back.", rowCount: 1 });
});

describe("confirmProposal", () => {
  it("runs only after confirm, then records executed with undo", async () => {
    const rows = [base()];
    expect(exec).not.toHaveBeenCalled();
    const r = await confirmProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: true, status: "executed", canUndo: true });
    expect(rows[0].status).toBe("executed");
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("refuses someone without the capability", async () => {
    const rows = [base()];
    const r = await confirmProposal(scope(rows, { actor: { userId: "u1", role: "instructor", isMaster: false } as RunScope["actor"] }), "a1");
    expect(r.ok).toBe(false);
    expect(exec).not.toHaveBeenCalled();
    expect(rows[0].status).toBe("proposed");
  });

  it("refuses a proposal outside the host's programs", async () => {
    const rows = [base({ target: { programId: "p-bgc" }, program_id: "p-bgc" })];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: false, status: "refused" });
    expect(exec).not.toHaveBeenCalled();
  });

  it("refuses another admin's card", async () => {
    const r = await confirmProposal(scope([base({ actor_id: "someone-else" })]), "a1");
    expect(r.ok).toBe(false);
    expect(exec).not.toHaveBeenCalled();
  });

  it("refuses an expired card and marks it expired", async () => {
    const rows = [base({ expires_at: new Date(Date.now() - 1000).toISOString() })];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r.ok).toBe(false);
    expect(rows[0].status).toBe("expired");
    expect(exec).not.toHaveBeenCalled();
  });

  it("needs a second confirm over the bulk limit", async () => {
    const rows = [base({ needs_second_confirm: true, row_count: 40 })];
    const first = await confirmProposal(scope(rows), "a1");
    expect(first).toMatchObject({ ok: false, status: "needs_second_confirm" });
    expect(exec).not.toHaveBeenCalled();
    const second = await confirmProposal(scope(rows), "a1");
    expect(second.ok).toBe(true);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("ignores anything but the stored first click: a stale first click starts over", async () => {
    const rows = [base({ needs_second_confirm: true, row_count: 40, first_confirmed_at: new Date(Date.now() - 20 * 60_000).toISOString() })];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: false, status: "needs_second_confirm" });
    expect(exec).not.toHaveBeenCalled();
    expect(new Date(rows[0].first_confirmed_at as string).getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  it("records the first click on the row, and a recent first click lets the second run", async () => {
    const rows = [base({ needs_second_confirm: true, row_count: 40 })];
    await confirmProposal(scope(rows), "a1");
    expect(rows[0].first_confirmed_at).toBeTruthy();
    expect((await confirmProposal(scope(rows), "a1")).ok).toBe(true);
  });

  it("records per-person failures and says who", async () => {
    exec.mockResolvedValue({ ok: true, summary: "Removed 2.", rowCount: 2, after: { failures: [{ id: "s1", email: "s1@x.org", error: "boom" }] } });
    const rows = [base()];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r.message).toContain("s1@x.org (boom)");
    expect(rows[0].partial_failures).toEqual([{ id: "s1", email: "s1@x.org", error: "boom" }]);
  });

  it("calls a long-running confirm failed with unknown outcome", async () => {
    const rows = [base({ status: "running", confirmed_at: new Date(Date.now() - 10 * 60_000).toISOString() })];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: false, status: "refused" });
    expect(r.message).toMatch(/can't tell whether it finished/);
    expect(rows[0].status).toBe("failed");
    expect(exec).not.toHaveBeenCalled();
  });

  it("refuses when the data changed after the card was shown", async () => {
    state.current = { n: 2 };
    const rows = [base()];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: false, status: "refused" });
    expect(rows[0].status).toBe("cancelled");
    expect(exec).not.toHaveBeenCalled();
  });

  it("runs once on a double click", async () => {
    const rows = [base()];
    const s = scope(rows);
    const [a, b] = await Promise.all([confirmProposal(s, "a1"), confirmProposal(s, "a1")]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("records a failure and says nothing was changed when not written", async () => {
    exec.mockResolvedValue({ ok: false, error: "nope", notWritten: true });
    const rows = [base()];
    const r = await confirmProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: false, status: "failed" });
    expect(r.message).toContain("Nothing was changed");
    expect(rows[0].status).toBe("failed");
  });
});

describe("cancelProposal", () => {
  it("cancels a waiting card without running it", async () => {
    const rows = [base()];
    expect((await cancelProposal(scope(rows), "a1")).ok).toBe(true);
    expect(rows[0].status).toBe("cancelled");
    expect(exec).not.toHaveBeenCalled();
  });
  it("cannot cancel someone else's card", async () => {
    expect((await cancelProposal(scope([base({ actor_id: "x" })]), "a1")).ok).toBe(false);
  });
});

describe("undoProposal", () => {
  const done = (over: Row = {}) =>
    base({ status: "executed", executed_at: new Date().toISOString(), undo: { kind: "course_visibility", target: { programId: "p-bcc" }, proposed: { back: true } }, ...over });

  it("runs the inverse, marks undone, and writes its own audit row", async () => {
    const rows = [done()];
    const r = await undoProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: true, status: "undone" });
    expect(rows[0].status).toBe("undone");
    expect(undoExec).toHaveBeenCalledTimes(1);
    const audit = rows.find((x) => x.undo_of === "a1");
    expect(audit).toMatchObject({ status: "executed", actor_id: "u1" });
  });

  it("keeps the change open and narrows undo when some people could not be put back", async () => {
    undoExec.mockResolvedValue({ ok: true, summary: "Put back 1.", rowCount: 1, after: { failures: [{ id: "s2", email: "s2@x.org", error: "nope" }] } });
    const rows = [done({ undo: { kind: "course_visibility", target: { programId: "p-bcc" }, proposed: { ids: ["s1", "s2"] } } })];
    const r = await undoProposal(scope(rows), "a1");
    expect(r).toMatchObject({ ok: false, status: "failed" });
    expect(r.message).toContain("s2@x.org");
    expect(rows[0].status).toBe("executed");
    expect((rows[0].undo as { proposed: { ids: string[] } }).proposed.ids).toEqual(["s2"]);
  });

  it("refuses undo when the state moved since the change", async () => {
    const rows = [done({ after_hash: hashValue({ n: 99 }) })];
    const r = await undoProposal(scope(rows), "a1");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/changed after/);
    expect(undoExec).not.toHaveBeenCalled();
    expect(rows[0].status).toBe("executed");
  });

  it("allows undo when the state still matches the snapshot", async () => {
    const rows = [done({ after_hash: hashValue({ n: 1 }) })];
    expect((await undoProposal(scope(rows), "a1")).ok).toBe(true);
  });

  it("refuses after 24 hours", async () => {
    const rows = [done({ executed_at: new Date(Date.now() - 25 * 3600_000).toISOString() })];
    expect((await undoProposal(scope(rows), "a1")).ok).toBe(false);
    expect(undoExec).not.toHaveBeenCalled();
  });

  it("refuses a second undo", async () => {
    const rows = [done({ status: "undone" })];
    expect((await undoProposal(scope(rows), "a1")).ok).toBe(false);
    expect(undoExec).not.toHaveBeenCalled();
  });

  it("refuses outside the host's programs", async () => {
    const rows = [done({ undo: { kind: "course_visibility", target: { programId: "p-bgc" }, proposed: {} } })];
    expect((await undoProposal(scope(rows), "a1")).ok).toBe(false);
    expect(undoExec).not.toHaveBeenCalled();
  });

  it("puts the card back to executed when the undo fails", async () => {
    undoExec.mockResolvedValue({ ok: false, error: "x", notWritten: true });
    const rows = [done()];
    const r = await undoProposal(scope(rows), "a1");
    expect(r.ok).toBe(false);
    expect(rows[0].status).toBe("executed");
  });
});
