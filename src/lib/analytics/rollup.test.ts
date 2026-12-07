import { describe, it, expect } from "vitest";
import { buildRollups, previousUtcDay, type RollupInput } from "./rollup";

const NOW = Date.parse("2026-12-06T06:00:00Z");
const P = "prog-1";
const learner = (id: string, last?: string) => ({ id, role: "student", last_activity_at: last ?? null });

const base = (over: Partial<RollupInput> = {}): RollupInput => ({
  slugsByProgram: new Map([[P, new Set(["a", "b"])]]),
  staffCohortSlugs: new Set(),
  people: [
    learner("s1", "2026-12-06T01:00:00Z"),
    learner("s2", "2026-12-02T01:00:00Z"),
    { id: "t1", role: "instructor", last_activity_at: "2026-12-06T01:00:00Z" },
    { id: "x1", role: "student", is_test: true },
  ],
  enrollments: [
    { student_id: "s1", track_slug: "a" },
    { student_id: "s2", track_slug: "a" },
    { student_id: "s2", track_slug: "b" },
    { student_id: "t1", track_slug: "a" },
    { student_id: "x1", track_slug: "b" },
  ],
  videos: [{ user_id: "s1", track_slug: "a" }, { user_id: "t1", track_slug: "a" }],
  checkins: [
    { student_id: "s1", track: "a", program_id: P, checked_in_at: "2026-12-05T18:00:00Z" },
    { student_id: "t1", track: "a", program_id: P, checked_in_at: "2026-12-05T18:00:00Z" },
    { student_id: "s2", track: "a", program_id: P, checked_in_at: "2026-12-06T02:00:00Z" },
  ],
  submissions: [{ student_id: "s2", track_slug: "b", program_id: P, submitted_at: "2026-12-05T00:00:00Z" }],
  completions: [{ student_id: "s1", track_slug: "a", program_id: P }],
  now: NOW,
  flowDay: previousUtcDay(NOW),
  ...over,
});

describe("buildRollups", () => {
  it("counts learners only, per course and per program", () => {
    const { courses, programs } = buildRollups(base());
    const a = courses.find((c) => c.track_slug === "a")!;
    expect(a).toMatchObject({ enrolled: 2, active_1d: 1, active_7d: 2, checkins_prev_day: 1, completions_total: 1 });
    expect(courses.find((c) => c.track_slug === "b")).toMatchObject({ enrolled: 1, submissions_prev_day: 1 });
    expect(programs[0]).toMatchObject({
      total_accounts: 2, active_1d: 1, active_7d: 2, video_views_total: 1,
      checkins_prev_day: 1, submissions_prev_day: 1, completions_total: 1,
    });
  });

  it("counts flows for the previous UTC calendar day only", () => {
    expect(previousUtcDay(NOW)).toEqual({ start: "2026-12-05T00:00:00.000Z", end: "2026-12-06T00:00:00.000Z" });
    // s2's 02:00 UTC Dec 6 check-in falls on the run day, not the flow day.
    const { courses } = buildRollups(base());
    expect(courses.find((c) => c.track_slug === "a")!.checkins_prev_day).toBe(1);
  });

  it("emits no learner identifiers", () => {
    const out = JSON.stringify(buildRollups(base()));
    for (const id of ["s1", "s2", "t1", "x1"]) expect(out).not.toContain(`"${id}"`);
  });

  it("keeps a course with no enrollments as a zero row", () => {
    const { courses } = buildRollups(base({ enrollments: [] }));
    expect(courses).toHaveLength(2);
    expect(courses.every((c) => c.enrolled === 0)).toBe(true);
  });
});
