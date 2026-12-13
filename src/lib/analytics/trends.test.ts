import { describe, expect, it } from "vitest";
import { resolveUtcDayRange } from "./period";
import { bucketTrends, snapshotDatesFor, trendsFromDaily, type DailyTrendRow } from "./trends";
import { buildRollups, previousUtcDay, type RollupInput } from "./rollup";

const NOW = new Date("2026-12-13T09:00:00Z");
const P = "prog-1";
const DAY = 86_400_000;

describe("resolveUtcDayRange", () => {
  it("ends at the UTC midnight before now and is N whole days", () => {
    const { current, previous } = resolveUtcDayRange("7d", NOW);
    expect(current.start.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(current.end.toISOString()).toBe("2026-12-13T00:00:00.000Z");
    expect(previous.end.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(previous.start.toISOString()).toBe("2026-11-29T00:00:00.000Z");
  });
  it("year to date starts Jan 1 of the year containing yesterday", () => {
    expect(resolveUtcDayRange("ytd", NOW).current.start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(resolveUtcDayRange("ytd", new Date("2027-01-01T03:00:00Z")).current.start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
});

// Parity: the same events, counted live and through nightly rollups, agree.
const people = [
  { id: "s1", role: "student" },
  { id: "s2", role: "student" },
  { id: "s3", role: "student" },
  { id: "t1", role: "instructor" },
];
const enrollments = [
  { student_id: "s1", track_slug: "a" },
  { student_id: "s2", track_slug: "a" },
  { student_id: "s3", track_slug: "a" },
  { student_id: "t1", track_slug: "a" },
];
const at = (daysAgo: number, hour = 12) => new Date(Date.UTC(2026, 11, 13 - daysAgo, hour)).toISOString();
const videos = [
  { id: "s1", at: at(1) }, { id: "s2", at: at(2) }, { id: "s1", at: at(9) }, { id: "t1", at: at(1) },
];
const attend = [
  { id: "s1", at: at(3) }, { id: "s2", at: at(8) }, { id: "s3", at: at(10) },
];
const submits = [{ id: "s3", at: at(4) }, { id: "s2", at: at(12) }];

function rowsFor(days: number): DailyTrendRow[] {
  const out: DailyTrendRow[] = [];
  for (let d = 0; d <= days; d++) {
    const run = Date.UTC(2026, 11, 13 - d, 6);
    const input: RollupInput = {
      slugsByProgram: new Map([[P, new Set(["a"])]]),
      staffCohortSlugs: new Set(),
      people,
      enrollments,
      videos: [],
      flowVideos: videos.map((v) => ({ user_id: v.id, track_slug: "a", video_watched_at: v.at })),
      checkins: attend.map((r) => ({ student_id: r.id, track: "a", program_id: P, checked_in_at: r.at })),
      submissions: submits.map((r) => ({ student_id: r.id, track_slug: "a", program_id: P, submitted_at: r.at })),
      completions: [],
      now: run,
      flowDay: previousUtcDay(run),
    };
    const p = buildRollups(input).programs[0];
    out.push({
      program_id: P,
      snapshot_date: new Date(run).toISOString().slice(0, 10),
      total_accounts: p.total_accounts,
      checkins_prev_day: p.checkins_prev_day,
      submissions_prev_day: p.submissions_prev_day,
      videos_prev_day: p.videos_prev_day,
      active_flow_prev_day: p.active_flow_prev_day,
    });
  }
  return out;
}

describe("trends from the rollup match the live computation", () => {
  const { current, previous } = resolveUtcDayRange("7d", NOW);
  const live = bucketTrends(
    // The live query only sees learners (instructor t1 is filtered in SQL).
    { videos: videos.filter((v) => v.id !== "t1"), attend, submits },
    current,
    previous,
  );
  const rollup = trendsFromDaily(rowsFor(16), [P], current, previous)!;

  it("lessons, attended and submitted are identical", () => {
    for (const w of ["current", "previous"] as const) {
      expect(rollup[w].lessons).toBe(live[w].lessons);
      expect(rollup[w].attended).toBe(live[w].attended);
      expect(rollup[w].submitted).toBe(live[w].submitted);
    }
    expect(live.current).toMatchObject({ lessons: 2, attended: 1, submitted: 1 });
  });

  it("active learners is approximate: never below live, capped at enrolled learners", () => {
    for (const w of ["current", "previous"] as const) {
      expect(rollup[w].active).toBeGreaterThanOrEqual(live[w].active);
      expect(rollup[w].active).toBeLessThanOrEqual(3);
    }
    // Each learner is active on one day here, so it is exact.
    expect(rollup.current.active).toBe(live.current.active);
  });

  it("a learner active on several days is counted once per day, then capped", () => {
    const rows = rowsFor(16).map((r) => ({ ...r, active_flow_prev_day: 3 }));
    expect(trendsFromDaily(rows, [P], current, previous)!.current.active).toBe(3);
  });

  it("returns null (read live) when a day is missing or predates the columns", () => {
    expect(trendsFromDaily(rowsFor(16).slice(1), [P], current, previous)).toBeNull();
    const old = rowsFor(16).map((r, i) => (i === 5 ? { ...r, videos_prev_day: null } : r));
    expect(trendsFromDaily(old, [P], current, previous)).toBeNull();
    expect(trendsFromDaily(rowsFor(5), [P], current, previous)).toBeNull();
  });

  it("maps each flow day to the snapshot written the next morning", () => {
    expect(snapshotDatesFor(current)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(DAY).toBe(86_400_000);
  });
});
