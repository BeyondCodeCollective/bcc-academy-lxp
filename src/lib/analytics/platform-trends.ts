import type { Period } from "./period";

// Platform Analytics trends and signups math, shared by the live page and the
// nightly rollup (goal #1428). Both count UTC-day windows ending yesterday.
// Distinct active learners is exact live and approximate from the rollup (see
// platformTrendsFromDaily), so the page labels it "about" when it is.

export type FlowCounts = {
  active: number;
  lessons: number;
  attended: number;
  submitted: number;
  enrollments: number;
  certificates: number;
};

type Ev = { id: string; at: string | null };

export type FlowEvents = {
  videos: Ev[];
  attend: Ev[];
  submits: Ev[];
  enrolls: Ev[];
  completions: Ev[];
};

const zero = (): FlowCounts => ({ active: 0, lessons: 0, attended: 0, submitted: 0, enrollments: 0, certificates: 0 });

/**
 * Bucket event rows into two windows for learners only. Enrolling and finishing
 * are not "did the work" signals, so they move their own counters without
 * touching the active-learner set. The nightly writer calls this with a single
 * day as `current` and an empty `previous`.
 */
export function bucketFlows(
  ev: FlowEvents,
  isLearner: (id: string) => boolean,
  current: Period,
  previous: Period,
): { current: FlowCounts; previous: FlowCounts } {
  const out = { current: zero(), previous: zero() };
  const active = { current: new Set<string>(), previous: new Set<string>() };
  const inP = (ts: string, p: Period) => ts >= p.start.toISOString() && ts < p.end.toISOString();
  const feed = (rows: Ev[], key: Exclude<keyof FlowCounts, "active">, counts: boolean) => {
    for (const r of rows) {
      if (!r.at || !isLearner(r.id)) continue;
      const w = inP(r.at, current) ? "current" : inP(r.at, previous) ? "previous" : null;
      if (!w) continue;
      out[w][key]++;
      if (counts) active[w].add(r.id);
    }
  };
  feed(ev.videos, "lessons", true);
  feed(ev.attend, "attended", true);
  feed(ev.submits, "submitted", true);
  feed(ev.enrolls, "enrollments", false);
  feed(ev.completions, "certificates", false);
  out.current.active = active.current.size;
  out.previous.active = active.previous.size;
  return out;
}

export type PlatformFlowRow = { flow_date: string } & FlowCounts & { learners: number };

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The UTC days a window covers, as flow_date strings. */
export function flowDatesFor(p: Period): string[] {
  const out: string[] = [];
  for (let t = p.start.getTime(); t < p.end.getTime(); t += DAY) out.push(ymd(t));
  return out;
}

/** Rows to store: one per flow date, counted from events inside that UTC day. */
export function buildFlowRows(
  ev: FlowEvents,
  isLearner: (id: string) => boolean,
  learners: number,
  flowDates: string[],
): PlatformFlowRow[] {
  return flowDates.map((d) => {
    const start = new Date(`${d}T00:00:00Z`);
    const day = { start, end: new Date(start.getTime() + DAY) };
    const { current } = bucketFlows(ev, isLearner, day, { start: day.end, end: day.end });
    return { flow_date: d, learners, ...current };
  });
}

/**
 * Rollup path: sum the daily rows over each window. Null unless every day of
 * both windows has a row, so the caller reads live instead of showing a gap as
 * zero. Everything is an exact sum except active learners: the sum of each
 * day's distinct active learners capped at the platform's learner count on the
 * window's last day. Exact for a one-day window, never below the true count.
 */
export function platformTrendsFromDaily(
  rows: PlatformFlowRow[],
  current: Period,
  previous: Period,
): { current: FlowCounts; previous: FlowCounts } | null {
  const byDate = new Map(rows.map((r) => [r.flow_date, r]));
  const sum = (p: Period): FlowCounts | null => {
    const dates = flowDatesFor(p);
    const t = zero();
    let active = 0;
    for (const d of dates) {
      const r = byDate.get(d);
      if (!r) return null;
      t.lessons += Number(r.lessons);
      t.attended += Number(r.attended);
      t.submitted += Number(r.submitted);
      t.enrollments += Number(r.enrollments);
      t.certificates += Number(r.certificates);
      active += Number(r.active);
    }
    t.active = Math.min(active, Number(byDate.get(dates[dates.length - 1])!.learners));
    return t;
  };
  const cur = sum(current);
  const prev = sum(previous);
  return cur && prev ? { current: cur, previous: prev } : null;
}
