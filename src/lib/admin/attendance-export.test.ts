import { describe, expect, it, vi } from "vitest";
import { loadAttendanceExportExtras } from "./attendance-export";

function fakeSvc(rows: unknown[]) {
  const calls: { in: [string, unknown[]][] } = { in: [] };
  const q: Record<string, unknown> = {
    select: () => q,
    in: (col: string, vals: unknown[]) => {
      calls.in.push([col, vals]);
      return q;
    },
    then: (res: (v: unknown) => unknown) => res({ data: rows, error: null }),
  };
  return { svc: { from: vi.fn(() => q) } as never, calls };
}

describe("loadAttendanceExportExtras", () => {
  it("returns nothing and makes no query for an empty id list", async () => {
    const { svc } = fakeSvc([]);
    expect(await loadAttendanceExportExtras(svc, [], null)).toEqual({});
  });

  it("returns nothing when the actor has no programs", async () => {
    const { svc } = fakeSvc([{ id: "a" }]);
    expect(await loadAttendanceExportExtras(svc, ["a"], [])).toEqual({});
  });

  it("scopes to the actor's programs and keys rows by id", async () => {
    const { svc, calls } = fakeSvc([{ id: "a", zip: "30301", state: "GA", date_of_birth: null }]);
    const out = await loadAttendanceExportExtras(svc, ["a", "a"], ["p1"]);
    expect(out).toEqual({ a: { zip: "30301", state: "GA", date_of_birth: null } });
    expect(calls.in).toEqual([["id", ["a"]], ["program_id", ["p1"]]]);
  });

  it("does not scope super admins (null programs)", async () => {
    const { svc, calls } = fakeSvc([]);
    await loadAttendanceExportExtras(svc, ["a"], null);
    expect(calls.in.map((c) => c[0])).toEqual(["id"]);
  });
});
