import { describe, expect, it, vi } from "vitest";
import { ageFromDob, loadLearnerExportExtras } from "./learner-export";

function fakeSvc(tables: Record<string, unknown[]>) {
  const calls: [string, string, unknown[]][] = [];
  const svc = {
    from: vi.fn((table: string) => {
      const q: Record<string, unknown> = {
        select: () => q,
        in: (col: string, vals: unknown[]) => {
          calls.push([table, col, vals]);
          return q;
        },
        then: (res: (v: unknown) => unknown) => res({ data: tables[table] ?? [], error: null }),
      };
      return q;
    }),
  } as never;
  return { svc, calls };
}

describe("ageFromDob", () => {
  it("counts whole years and rejects junk", () => {
    const now = new Date(2026, 9, 3);
    expect(ageFromDob("2008-10-03", now)).toBe(18);
    expect(ageFromDob("2008-10-04", now)).toBe(17);
    expect(ageFromDob("bad", now)).toBeNull();
    expect(ageFromDob(null, now)).toBeNull();
  });
});

describe("loadLearnerExportExtras", () => {
  it("returns nothing for no ids or a actor with no programs and no courses", async () => {
    const { svc } = fakeSvc({});
    expect(await loadLearnerExportExtras(svc, [], null, null)).toEqual({});
    expect(await loadLearnerExportExtras(svc, ["a"], [], [])).toEqual({});
  });

  it("scopes by program, then falls back to enrollment for the rest", async () => {
    const { svc, calls } = fakeSvc({
      students: [{ id: "a", zip: "30301", state: "GA", date_of_birth: null }],
      student_tracks: [{ student_id: "b" }],
    });
    await loadLearnerExportExtras(svc, ["a", "b", "a"], ["p1"], ["sec"]);
    expect(calls).toContainEqual(["students", "program_id", ["p1"]]);
    expect(calls).toContainEqual(["student_tracks", "student_id", ["b"]]);
    expect(calls).toContainEqual(["student_tracks", "track_slug", ["sec"]]);
  });

  it("does not scope master or super admin (null, null)", async () => {
    const { svc, calls } = fakeSvc({ students: [{ id: "a", zip: "1", state: "GA", date_of_birth: "2000-01-01" }] });
    const out = await loadLearnerExportExtras(svc, ["a"], null, null);
    expect(out.a.zip).toBe("1");
    expect(calls.map((c) => c[1])).toEqual(["id"]);
  });
});
