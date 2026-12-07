import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ATTENDANCE_ROSTER_PAGE, loadAttendanceRoster } from "./attendance-roster";

type Call = { m: string; args: unknown[] };

function fake(result: { data: unknown[]; error: { message: string } | null; count: number | null }) {
  const calls: Call[] = [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "or", "order", "range"]) {
    q[m] = (...args: unknown[]) => {
      calls.push({ m, args });
      return q;
    };
  }
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
  const svc = { from: (t: string) => (calls.push({ m: `from:${t}`, args: [] }), q) } as unknown as SupabaseClient;
  return { svc, calls };
}
const find = (calls: Call[], m: string, first?: unknown) =>
  calls.filter((c) => c.m === m && (first === undefined || c.args[0] === first));

describe("loadAttendanceRoster", () => {
  it("filters by track slug through the enrollment join, not program_id", async () => {
    const { svc, calls } = fake({ data: [], error: null, count: 0 });
    await loadAttendanceRoster(svc, { track: "sec-plus", staffCohort: false });
    expect(find(calls, "eq", "student_tracks.track_slug")[0].args[1]).toBe("sec-plus");
    expect(calls.some((c) => JSON.stringify(c.args).includes("program_id"))).toBe(false);
    expect(find(calls, "eq", "is_test")[0].args[1]).toBe(false);
  });

  it("limits to real learners unless the course is a staff cohort", async () => {
    const a = fake({ data: [], error: null, count: 0 });
    await loadAttendanceRoster(a.svc, { track: "t", staffCohort: false });
    expect(find(a.calls, "eq", "role")).toHaveLength(1);
    expect(find(a.calls, "eq", "is_staff")).toHaveLength(1);
    const b = fake({ data: [], error: null, count: 0 });
    await loadAttendanceRoster(b.svc, { track: "t", staffCohort: true });
    expect(find(b.calls, "eq", "role")).toHaveLength(0);
  });

  it("caps each page and honors the offset", async () => {
    const { svc, calls } = fake({ data: [], error: null, count: 0 });
    await loadAttendanceRoster(svc, { track: "t", staffCohort: false, offset: 100 });
    expect(find(calls, "range")[0].args).toEqual([100, 100 + ATTENDANCE_ROSTER_PAGE - 1]);
    const neg = fake({ data: [], error: null, count: 0 });
    await loadAttendanceRoster(neg.svc, { track: "t", staffCohort: false, offset: -5 });
    expect(find(neg.calls, "range")[0].args[0]).toBe(0);
  });

  it("turns each search word into a name or email filter and drops filter syntax", async () => {
    const { svc, calls } = fake({ data: [], error: null, count: 0 });
    await loadAttendanceRoster(svc, { track: "t", staffCohort: false, q: "jane d),role.eq.admin" });
    const ors = find(calls, "or").map((c) => String(c.args[0]));
    expect(ors.length).toBeGreaterThan(1);
    for (const o of ors) {
      expect(o).toMatch(/^first_name\.ilike\.%[^,()]+%,last_name\.ilike\.%[^,()]+%,email\.ilike\.%[^,()]+%$/);
    }
  });

  it("returns only name fields plus the total, never the join row", async () => {
    const { svc } = fake({
      data: [{ id: "1", first_name: "A", last_name: "B", email: "a@b.c", student_tracks: [{ student_id: "1" }] }],
      error: null,
      count: 120,
    });
    const page = await loadAttendanceRoster(svc, { track: "t", staffCohort: false });
    expect(page.total).toBe(120);
    expect(page.rows).toEqual([{ id: "1", first_name: "A", last_name: "B", email: "a@b.c" }]);
  });

  it("returns an empty page on error", async () => {
    const { svc } = fake({ data: [], error: { message: "boom" }, count: null });
    expect(await loadAttendanceRoster(svc, { track: "t", staffCohort: false })).toEqual({ rows: [], total: 0 });
  });
});
