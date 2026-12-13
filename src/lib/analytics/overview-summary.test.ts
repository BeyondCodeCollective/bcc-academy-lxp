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

// Parity: the Overview strip must show the same numbers from the nightly rollup
// as it did from live rows (goal #1428, analytics lane).
import { buildRollups, previousUtcDay } from "./rollup";
import { overviewFromRollup } from "./overview-summary";

describe("overview from rollup matches the live computation", () => {
  const NOW = Date.parse("2026-12-06T06:00:00Z");
  const P = "p1";
  const people = [
    { id: "s1", role: "student" },
    { id: "s2", role: "student" },
    { id: "s3", role: "student" },
    { id: "t1", role: "instructor" },
    { id: "x1", role: "student", is_test: true },
  ];
  const enrollments = [
    { student_id: "s1", track_slug: "a" },
    { student_id: "s1", track_slug: "b" },
    { student_id: "s2", track_slug: "b" },
    { student_id: "s3", track_slug: "c" },
    { student_id: "t1", track_slug: "a" },
    { student_id: "x1", track_slug: "c" },
  ];
  const phases = new Map([["a", "core"], ["b", "core"], ["c", "workshop"]]);
  const alumni = ["Ann@x.org", "ann@x.org", "bo@x.org", ""];
  const names = new Map([["a", "A"], ["b", "B"], ["c", "C"], ["d", "D"]]);

  it("totals, per-track and phase counts are identical", () => {
    const live = computeOverviewSummary({
      students: people.filter((p) => p.role === "student" && !p.is_test).map((p) => ({ id: p.id })),
      studentTracks: enrollments,
      alumni: alumni.map((email) => ({ email })),
      trackNames: names,
      trackPhases: phases,
    });
    const { courses, programs } = buildRollups({
      slugsByProgram: new Map([[P, new Set(["a", "b", "c", "d"])]]),
      staffCohortSlugs: new Set(),
      people,
      enrollments,
      videos: [],
      checkins: [],
      submissions: [],
      completions: [],
      phasesByProgram: new Map([[P, phases]]),
      alumniByProgram: new Map([[P, alumni]]),
      now: NOW,
      flowDay: previousUtcDay(NOW),
    });
    const prog = programs[0];
    const fromRollup = overviewFromRollup(
      {
        totalStudents: prog.total_accounts,
        alumniCount: prog.alumni_total,
        phaseCounts: prog.enrolled_by_phase,
        courses: courses.map((c) => ({ slug: c.track_slug, enrolled: c.enrolled })),
      },
      names,
    );
    expect(fromRollup).toEqual(live);
    expect(live.totalStudents).toBe(3);
    expect(live.alumniCount).toBe(2);
  });
});
