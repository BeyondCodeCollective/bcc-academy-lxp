import { describe, expect, it } from "vitest";
import { computeOverviewSummary, type OverviewInput } from "./overview-summary";

const base: OverviewInput = {
  students: [{ id: "a" }, { id: "b" }, { id: "c" }],
  studentTracks: [
    { student_id: "a", track_slug: "t1" },
    { student_id: "a", track_slug: "t2" },
    { student_id: "b", track_slug: "t1" },
    { student_id: "staff", track_slug: "t1" },
  ],
  alumni: [{ email: "X@y.com" }, { email: "x@y.com" }, { email: null }],
  trackNames: new Map([["t1", "One"]]),
  trackPhases: new Map([["t1", "core"], ["t2", "core"]]),
};

describe("computeOverviewSummary", () => {
  const s = computeOverviewSummary(base);

  it("counts learners and dedupes alumni by lowercased email", () => {
    expect(s.totalStudents).toBe(3);
    expect(s.alumniCount).toBe(1);
  });

  it("drops staff enrollments and counts a two-track student once per phase", () => {
    expect(s.trackData).toEqual([
      { label: "One", value: 2 },
      { label: "t2", value: 1 },
    ]);
    expect(s.trackCount).toBe(2);
    expect(s.phaseData).toEqual([{ key: "core", value: 2 }]);
  });

  it("orders phases foundation to exit and handles an empty program", () => {
    const o = computeOverviewSummary({
      ...base,
      trackPhases: new Map([["t1", "exit"], ["t2", "foundation"]]),
    });
    expect(o.phaseData.map((p) => p.key)).toEqual(["foundation", "exit"]);
    const e = computeOverviewSummary({ ...base, students: [], studentTracks: [] });
    expect(e.totalStudents).toBe(0);
    expect(e.trackData).toEqual([]);
  });
});
