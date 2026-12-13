import { describe, expect, it } from "vitest";
import { computePlatformStocks } from "./platform-stocks";
import { assemblePlatformFromRollup, platformRollupRows, readPlatformRollup } from "./platform-rollup";

// Parity: the Platform Analytics totals, programs and courses read from stored
// nightly rows equal what the live page computes from the same source rows.

const NOW = Date.parse("2026-12-13T06:00:00Z");
const programRows = [
  { id: "p1", slug: "catalyst", name: "Catalyst", is_dynamic: false },
  { id: "p2", slug: "forte", name: "Forte", is_dynamic: false },
  { id: "p3", slug: "demo", name: "Empty demo", is_dynamic: true },
];
const trackRows = [
  { program_id: "p1", track_slug: "a", name: "Course A", archived_at: null },
  { program_id: "p1", track_slug: "old", name: null, archived_at: "2026-01-01" },
  { program_id: "p2", track_slug: "b", name: "Course B", archived_at: null },
];
const learnerRows = [
  { id: "s1", program_id: "p1", created_at: "2026-11-20T00:00:00Z", last_activity_at: "2026-12-12T00:00:00Z" },
  { id: "s2", program_id: "p1", created_at: "2026-10-02T00:00:00Z", last_activity_at: "2026-11-25T00:00:00Z" },
  { id: "s3", program_id: "p2", created_at: "2026-10-09T00:00:00Z", last_activity_at: null },
];
const activity = {
  enrollRows: [
    { student_id: "s1", track_slug: "a", created_at: null },
    { student_id: "s2", track_slug: "a", created_at: null },
    { student_id: "s3", track_slug: "b", created_at: null },
    { student_id: "staff", track_slug: "a", created_at: null },
  ],
  videoRows: [{ user_id: "s1", track_slug: "a" }, { user_id: "staff", track_slug: "a" }],
  attendRows: [{ student_id: "s1", track: "a" }, { student_id: "s3", track: "b" }],
  submitRows: [{ student_id: "s2", track_slug: "a" }],
  reflectRows: [],
  completionRows: [{ student_id: "s1", track_slug: "a" }],
  surveyRows: [{ student_id: "s1" }],
};
const counts = { publicSurveys: 4, tutorMessages: 9, activityEvents: 30, invitedEmails: 12, landingSignups: 2, staffAccounts: 3, adminAccounts: 2 };

describe("platform totals from the rollup match the live computation", () => {
  const live = computePlatformStocks({ now: NOW, programRows, trackRows, learnerRows, activity, counts });
  const rows = platformRollupRows(live, "2026-12-13");
  const rebuilt = assemblePlatformFromRollup(rows, {
    programRows,
    trackRows,
    learnerRows,
  });

  it("totals, programs and courses are identical", () => {
    expect(rebuilt.totals).toEqual(live.totals);
    expect(rebuilt.programs).toEqual(live.programs);
    expect(rebuilt.courses).toEqual(live.courses);
    expect(rebuilt.signupsByMonth).toEqual(live.signupsByMonth);
    expect(live.totals).toMatchObject({ learners: 3, enrollments: 3, certificates: 1, lessonsWatched: 1, surveysCompleted: 5 });
  });

  it("drops empty programs and stores counts only", () => {
    expect(live.programs.map((p) => p.slug)).toEqual(["catalyst", "forte"]);
    const out = JSON.stringify(rows);
    for (const id of ["s1", "s2", "s3", "staff"]) expect(out).not.toContain(`"${id}"`);
  });

  it("shows a renamed course from the live dimension, not the stored row", () => {
    const renamed = assemblePlatformFromRollup(rows, {
      programRows,
      trackRows: trackRows.map((t) => (t.track_slug === "a" ? { ...t, name: "Renamed" } : t)),
      learnerRows,
    });
    expect(renamed.courses.find((c) => c.slug === "a")!.name).toBe("Renamed");
  });
});

describe("readPlatformRollup", () => {
  const client = (tables: Record<string, unknown[] | "error">) => ({
    from: (t: string) => ({
      select: () => {
        const q: Record<string, unknown> = {};
        q.eq = () => q;
        q.order = () => q;
        q.limit = () => Promise.resolve(tables[t] === "error" ? { data: null, error: { message: "boom" } } : { data: tables[t] ?? null, error: null });
        return q;
      },
    }),
  });
  const day = { snapshot_date: "2026-12-13", created_at: "2026-12-13T06:01:00Z" };

  it("returns the latest snapshot with its rows", async () => {
    const r = await readPlatformRollup(client({ analytics_platform_daily: [day], analytics_platform_program_daily: [], analytics_platform_course_daily: [] }), NOW);
    expect(r?.asOf).toBe("2026-12-13");
  });

  it("returns null (read live) when empty, stale, or a read fails", async () => {
    const none = { analytics_platform_program_daily: [], analytics_platform_course_daily: [] };
    expect(await readPlatformRollup(client({ ...none, analytics_platform_daily: [] }), NOW)).toBeNull();
    expect(await readPlatformRollup(client({ ...none, analytics_platform_daily: [{ ...day, snapshot_date: "2026-12-01" }] }), NOW)).toBeNull();
    expect(await readPlatformRollup(client({ ...none, analytics_platform_daily: "error" }), NOW)).toBeNull();
    expect(await readPlatformRollup(client({ analytics_platform_daily: [day], analytics_platform_program_daily: "error", analytics_platform_course_daily: [] }), NOW)).toBeNull();
  });
});
