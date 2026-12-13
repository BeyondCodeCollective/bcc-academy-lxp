import { describe, it, expect, vi } from "vitest";
import { readCourseRollup, readProgramRollup, readOverviewRollup, readCourseListStats, rollupOrLive } from "./rollup-read";

function fake(rows: Record<string, unknown>[] | null, error: unknown = null) {
  const calls: [string, string][] = [];
  const q: Record<string, unknown> = {};
  q.eq = (c: string, v: string) => { calls.push([c, v]); return q; };
  q.order = () => q;
  q.limit = () => Promise.resolve({ data: rows, error });
  const client = { from: () => ({ select: () => q }) };
  return { client: client as never, calls };
}

describe("rollup-read", () => {
  it("returns the latest course row with its date, scoped by program and course", async () => {
    const { client, calls } = fake([{ snapshot_date: "2026-12-06", enrolled: 12, active_7d: "5", completions_total: 2 }]);
    const r = await readCourseRollup(client, "p1", "a");
    expect(r).toEqual({
      asOf: "2026-12-06",
      row: { enrolled: 12, active_1d: 0, active_7d: 5, checkins_prev_day: 0, submissions_prev_day: 0, completions_total: 2 },
    });
    expect(calls).toEqual([["program_id", "p1"], ["track_slug", "a"]]);
  });

  it("maps total_accounts to enrolled on program rows", async () => {
    const { client } = fake([{ snapshot_date: "2026-12-06", total_accounts: 40, video_views_total: 9 }]);
    const r = await readProgramRollup(client, "p1");
    expect(r?.row.enrolled).toBe(40);
    expect(r?.row.video_views_total).toBe(9);
  });

  it("is null when the table is empty or errors", async () => {
    expect(await readCourseRollup(fake([]).client, "p", "a")).toBeNull();
    expect(await readProgramRollup(fake(null, new Error("x")).client, "p")).toBeNull();
  });

  it("rollupOrLive uses the rollup and skips the live query when a row exists", async () => {
    const live = vi.fn(async () => 1);
    const out = await rollupOrLive(async () => ({ asOf: "2026-12-06", row: 7 }), live);
    expect(out).toEqual({ value: 7, asOf: "2026-12-06" });
    expect(live).not.toHaveBeenCalled();
  });

  it("rollupOrLive falls back to live when there is no row or the read throws", async () => {
    expect(await rollupOrLive(async () => null, async () => 3)).toEqual({ value: 3, asOf: null });
    expect(await rollupOrLive(async () => { throw new Error("rls"); }, async () => 4)).toEqual({ value: 4, asOf: null });
  });

  it("overview rollup is null until the overview columns exist", async () => {
    const { client } = fake([{ snapshot_date: "2026-12-06", total_accounts: 40 }]);
    expect(await readOverviewRollup(client, "p1")).toBeNull();
  });

  it("overview rollup reads the program row plus that day's course rows", async () => {
    const q: Record<string, unknown> = {};
    const eqs: [string, string][] = [];
    let table = "";
    q.eq = (c: string, v: string) => { eqs.push([c, v]); return q; };
    q.order = () => q;
    q.limit = () =>
      Promise.resolve({
        data:
          table === "analytics_daily_snapshots"
            ? [{ snapshot_date: "2026-12-06", total_accounts: 3, alumni_total: 2, enrolled_by_phase: { core: 2 } }]
            : [{ track_slug: "a", enrolled: 2 }, { track_slug: "b", enrolled: "1" }],
        error: null,
      });
    const client = { from: (t: string) => { table = t; return { select: () => q }; } };
    const r = await readOverviewRollup(client as never, "p1");
    expect(r).toEqual({
      asOf: "2026-12-06",
      totalStudents: 3,
      alumniCount: 2,
      phaseCounts: { core: 2 },
      courses: [{ slug: "a", enrolled: 2 }, { slug: "b", enrolled: 1 }],
    });
    expect(eqs).toContainEqual(["snapshot_date", "2026-12-06"]);
  });
});

describe("readCourseListStats", () => {
  function listClient(rows: Record<string, unknown>[]) {
    const q: Record<string, unknown> = {};
    q.in = () => q;
    q.eq = () => q;
    q.order = () => q;
    q.limit = () => Promise.resolve({ data: rows, error: null });
    return { from: () => ({ select: () => q }) } as never;
  }
  it("maps rows and keeps a null full attendance", async () => {
    const r = await readCourseListStats(
      listClient([{ snapshot_date: "2026-12-06", track_slug: "a", enrolled: 4, active_7d_signals: 2, full_attendance: null, sessions_held: 0, completions_total: 1 }]),
      ["a"],
    );
    expect(r?.stats.a).toEqual({ total: 4, active: 2, fullAttendance: null, certificates: 1, sessionsHeld: 0 });
  });
  it("is null before the columns exist, or when a requested course has no row", async () => {
    expect(await readCourseListStats(listClient([{ snapshot_date: "d", track_slug: "a", enrolled: 1 }]), ["a"])).toBeNull();
    expect(await readCourseListStats(listClient([{ snapshot_date: "d", track_slug: "a", active_7d_signals: 0, sessions_held: 0 }]), ["a", "b"])).toBeNull();
  });
});
