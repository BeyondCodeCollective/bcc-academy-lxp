import { describe, expect, it, vi } from "vitest";
import { buildRollups, previousUtcDay } from "@/lib/analytics/rollup";

// Parity (goal #1428): the admin home course list must show the same numbers
// from the nightly rollup as the live computation it replaces. One fixture goes
// through the real live function (fake Supabase client) and through buildRollups.

type Row = Record<string, unknown>;
const NOW = Date.parse("2026-12-06T06:00:00Z");
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();

const fixtures: Record<string, Row[]> = {
  track_overrides: [],
  student_tracks: [
    { student_id: "s1", track_slug: "a" },
    { student_id: "s2", track_slug: "a" },
    { student_id: "s2", track_slug: "b" },
    { student_id: "s3", track_slug: "b" },
    { student_id: "s4", track_slug: "a" },
    { student_id: "t1", track_slug: "a" },
    { student_id: "x1", track_slug: "b" },
  ],
  students: [
    { id: "s1", role: "student", is_test: false, is_staff: false, last_activity_at: null },
    { id: "s2", role: "student", is_test: false, is_staff: false, last_activity_at: null },
    { id: "s3", role: "student", is_test: false, is_staff: false, last_activity_at: null },
    { id: "s4", role: "student", is_test: false, is_staff: false, last_activity_at: null },
    { id: "t1", role: "instructor", is_test: false, is_staff: true, last_activity_at: null },
    { id: "x1", role: "student", is_test: true, is_staff: false, last_activity_at: null },
  ],
  week_progress: [
    { user_id: "s3", track_slug: "b", video_watched_at: iso(2) },
    { user_id: "s1", track_slug: "a", video_watched_at: iso(30) },
    { user_id: "t1", track_slug: "a", video_watched_at: iso(1) },
  ],
  submissions: [{ student_id: "s2", track_slug: "b", program_id: "P", submitted_at: iso(3) }],
  tutor_messages: [{ student_id: "s4", created_at: iso(1) }],
  activity_events: [{ user_id: "ghost", created_at: iso(1) }],
  attendance: [
    { student_id: "s1", track: "a", program_id: "P", week_number: 1, session_number: 1, checked_in_at: iso(20) },
    { student_id: "s1", track: "a", program_id: "P", week_number: 1, session_number: 2, checked_in_at: iso(13) },
    { student_id: "s2", track: "a", program_id: "P", week_number: 1, session_number: 1, checked_in_at: iso(20) },
    { student_id: "s2", track: "a", program_id: "P", week_number: 1, session_number: 2, checked_in_at: iso(2) },
    { student_id: "t1", track: "a", program_id: "P", week_number: 1, session_number: 3, checked_in_at: iso(2) },
  ],
  track_completions: [{ student_id: "s1", track_slug: "a", program_id: "P" }],
};

vi.mock("@/lib/supabase/server", () => {
  class Q {
    private rows: Row[];
    constructor(rows: Row[]) { this.rows = rows; }
    select() { return this; }
    in(col: string, vals: unknown[]) { this.rows = this.rows.filter((r) => vals.includes(r[col])); return this; }
    eq(col: string, v: unknown) { this.rows = this.rows.filter((r) => r[col] === v); return this; }
    gte(col: string, v: string) { this.rows = this.rows.filter((r) => String(r[col]) >= v); return this; }
    not(col: string) { this.rows = this.rows.filter((r) => r[col] != null); return this; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    then(ok: any, bad: any) {
      return Promise.resolve({ data: this.rows, error: null }).then(ok, bad);
    }
  }
  return { createServiceClient: () => ({ from: (t: string) => new Q([...(fixtures[t] ?? [])]) }) };
});

describe("course list: live equals rollup", () => {
  it("total, active, full attendance, sessions held and certificates match per course", async () => {
    const { getCourseRosterStatsLive } = await import("@/lib/course-engagement");
    const live = await getCourseRosterStatsLive(["a", "b"], new Date(NOW));

    const { courses } = buildRollups({
      slugsByProgram: new Map([["P", new Set(["a", "b"])]]),
      staffCohortSlugs: new Set(),
      people: fixtures.students as never,
      enrollments: fixtures.student_tracks as never,
      videos: [],
      checkins: fixtures.attendance as never,
      submissions: fixtures.submissions as never,
      completions: fixtures.track_completions as never,
      courseList: {
        watched7d: (fixtures.week_progress as { user_id: string; track_slug: string; video_watched_at: string }[]).filter((r) => r.video_watched_at >= iso(7)),
        tutorUsers7d: (fixtures.tutor_messages as { student_id: string }[]).map((r) => r.student_id),
        eventUsers7d: (fixtures.activity_events as { user_id: string }[]).map((r) => r.user_id),
        attendanceAll: fixtures.attendance as never,
        submissions7d: fixtures.submissions as never,
      },
      now: NOW,
      flowDay: previousUtcDay(NOW),
    });

    for (const slug of ["a", "b"]) {
      const c = courses.find((r) => r.track_slug === slug)!;
      expect({
        total: c.enrolled,
        active: c.active_7d_signals,
        fullAttendance: c.full_attendance,
        sessionsHeld: c.sessions_held,
        certificates: c.completions_total,
      }).toEqual({
        total: live[slug].total,
        active: live[slug].active,
        fullAttendance: live[slug].fullAttendance,
        sessionsHeld: live[slug].sessionsHeld,
        certificates: live[slug].certificates,
      });
    }
    // Sanity: the fixture is not trivially zero.
    expect(live.a).toMatchObject({ total: 3, sessionsHeld: 2, certificates: 1 });
    expect(live.a.active).toBeGreaterThan(0);
  });
});
