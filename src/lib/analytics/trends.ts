import type { Period } from "./period";

// Engagement trends math, shared by the live query and the nightly rollup
// (goal #1428). Both paths count UTC-day windows ending yesterday, so a number
// does not change when the surface switches between them. The one exception is
// distinct active learners: live is exact, the rollup is approximate (see
// trendsFromDaily).

export type TrendCounts = {
  active: number;
  lessons: number;
  attended: number;
  submitted: number;
};

export type TrendWindows = { current: TrendCounts; previous: TrendCounts };

type Ev = { id: string; at: string | null };

/** Live path: bucket raw event rows into the two windows, exact distinct active. */
export function bucketTrends(
  events: { videos: Ev[]; attend: Ev[]; submits: Ev[] },
  current: Period,
  previous: Period,
): TrendWindows {
  const cur = new Set<string>();
  const prev = new Set<string>();
  const counts = { current: { active: 0, lessons: 0, attended: 0, submitted: 0 }, previous: { active: 0, lessons: 0, attended: 0, submitted: 0 } };
  const inP = (ts: string, p: Period) => ts >= p.start.toISOString() && ts < p.end.toISOString();
  const feed = (rows: Ev[], key: "lessons" | "attended" | "submitted") => {
    for (const r of rows) {
      if (!r.at) continue;
      if (inP(r.at, current)) { counts.current[key]++; cur.add(r.id); }
      else if (inP(r.at, previous)) { counts.previous[key]++; prev.add(r.id); }
    }
  };
  feed(events.videos, "lessons");
  feed(events.attend, "attended");
  feed(events.submits, "submitted");
  counts.current.active = cur.size;
  counts.previous.active = prev.size;
  return counts;
}

export type DailyTrendRow = {
  program_id: string;
  snapshot_date: string;
  total_accounts: number;
  checkins_prev_day: number;
  submissions_prev_day: number;
  /** null on rows written before the trend columns existed */
  videos_prev_day: number | null;
  active_flow_prev_day: number | null;
};

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Snapshot dates whose flow day falls inside the window: flow day D is written on D + 1. */
export function snapshotDatesFor(p: Period): string[] {
  const out: string[] = [];
  for (let t = p.start.getTime() + DAY; t <= p.end.getTime(); t += DAY) out.push(ymd(t));
  return out;
}

/**
 * Rollup path: sum the daily flow rows of every program in scope. Returns null
 * unless every program has a complete row (with trend columns) for every day of
 * both windows, so the caller reads live rather than show a gap as a zero.
 *
 * Lessons, attended and submitted are additive and exact. Active learners is a
 * distinct count over the window, which daily rows cannot reproduce, so it is
 * the sum of each day's distinct active learners capped at the program's
 * enrolled learners. Exact for a one-day window, never below the true count,
 * and above it when learners are active on several days. The UI says "about".
 */
export function trendsFromDaily(
  rows: DailyTrendRow[],
  programIds: string[],
  current: Period,
  previous: Period,
): TrendWindows | null {
  if (programIds.length === 0) return null;
  const sumWindow = (p: Period): TrendCounts | null => {
    const dates = snapshotDatesFor(p);
    const total: TrendCounts = { active: 0, lessons: 0, attended: 0, submitted: 0 };
    for (const programId of programIds) {
      const byDate = new Map(rows.filter((r) => r.program_id === programId).map((r) => [r.snapshot_date, r]));
      let active = 0;
      for (const d of dates) {
        const r = byDate.get(d);
        if (!r || r.videos_prev_day === null || r.active_flow_prev_day === null) return null;
        total.lessons += Number(r.videos_prev_day);
        total.attended += Number(r.checkins_prev_day);
        total.submitted += Number(r.submissions_prev_day);
        active += Number(r.active_flow_prev_day);
      }
      total.active += Math.min(active, Number(byDate.get(dates[dates.length - 1])!.total_accounts));
    }
    return total;
  };
  const cur = sumWindow(current);
  const prev = sumWindow(previous);
  return cur && prev ? { current: cur, previous: prev } : null;
}
