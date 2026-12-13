import "server-only";

import { createServiceClient } from "@/lib/supabase/server";
import {
  computePlatformStocks,
  fetchAll,
  loadActivity,
  loadCounts,
  loadDimensions,
  loadLearners,
  type PlatformCourseRow,
  type PlatformProgramRow,
  type PlatformTotals,
} from "./platform-stocks";
import { assemblePlatformFromRollup, readPlatformRollup } from "./platform-rollup";
import {
  type Delta,
  type Period,
  type RangePreset,
  delta,
  formatPeriod,
  resolveRange,
} from "./period";

// Platform-wide analytics — the ONE surface that ignores the program switcher.
//
// Every other analytics surface is deliberately program-scoped (see
// actions-analytics.ts): an admin sees their own program, a super-admin sees
// whichever program they switched into. Nothing anywhere added the programs up,
// so "how big is the platform" could only be answered by visiting each program
// and doing arithmetic by hand. This module answers it in one pass.
//
// Master-only (see the page). It reads every program's data with the service
// client, so it belongs with the platform owner, not with super-admins.

export type PlatformTrends = {
  range: RangePreset;
  periodLabel: string;
  activeLearners: Delta;
  lessonsWatched: Delta;
  attended: Delta;
  submitted: Delta;
  enrollments: Delta;
  certificates: Delta;
};

export type PlatformAnalytics = {
  generatedAt: string;
  totals: PlatformTotals;
  programs: PlatformProgramRow[];
  courses: PlatformCourseRow[];
  /** Learner signups per month, oldest first — the platform's growth curve. */
  signupsByMonth: { month: string; count: number }[];
  trends: PlatformTrends;
  /** Snapshot date (UTC) when totals, programs and courses came from the nightly rollup; null when computed live. */
  asOf: string | null;
};

export type { PlatformCourseRow, PlatformProgramRow, PlatformTotals };

export async function getPlatformAnalytics(
  range: RangePreset = "90d",
): Promise<PlatformAnalytics> {
  const svc = createServiceClient();
  const now = Date.now();

  // Dimensions (programs, courses) and learners are cheap and always read live:
  // names and archive flags must be current, and signups plus the trends below
  // still need the learner list. The heavy activity scans are what the nightly
  // rollup replaces; it falls back to them when no recent snapshot exists.
  const [{ programRows, trackRows }, learnerRows] = await Promise.all([loadDimensions(svc), loadLearners(svc)]);
  const rollup = await readPlatformRollup(svc, now).catch(() => null);

  let stocks: ReturnType<typeof computePlatformStocks>;
  let asOf: string | null = null;
  let totalsGeneratedAt = new Date(now).toISOString();
  if (rollup) {
    stocks = assemblePlatformFromRollup(rollup, { programRows, trackRows, learnerRows });
    asOf = rollup.asOf;
    totalsGeneratedAt = rollup.createdAt;
  } else {
    const [activity, counts] = await Promise.all([loadActivity(svc), loadCounts(svc)]);
    stocks = computePlatformStocks({ now, programRows, trackRows, learnerRows, activity, counts });
  }

  return {
    generatedAt: totalsGeneratedAt,
    totals: stocks.totals,
    programs: stocks.programs,
    courses: stocks.courses,
    signupsByMonth: stocks.signupsByMonth,
    trends: await getPlatformTrends(range, stocks.programOfLearner),
    asOf,
  };
}

/**
 * Period-over-period movement, platform-wide. Only metrics with a real event
 * timestamp appear here — current-state counts (total learners, total courses)
 * have no stored history, so a delta on them would be invented.
 */
async function getPlatformTrends(
  range: RangePreset,
  programOfLearner: Map<string, string>,
): Promise<PlatformTrends> {
  const svc = createServiceClient();
  const { current, previous } = resolveRange(range);
  const spanStart = previous.start.toISOString();
  const spanEnd = current.end.toISOString();

  // One pass per table spanning BOTH windows, bucketed in memory.
  const [videoRows, attendRows, submitRows, enrollRows, completionRows] = await Promise.all([
    fetchAll<{ user_id: string; video_watched_at: string | null }>((f, t) =>
      svc
        .from("week_progress")
        .select("user_id, video_watched_at")
        .gte("video_watched_at", spanStart)
        .lt("video_watched_at", spanEnd)
        .range(f, t),
    ),
    fetchAll<{ student_id: string; checked_in_at: string | null }>((f, t) =>
      svc
        .from("attendance")
        .select("student_id, checked_in_at")
        .gte("checked_in_at", spanStart)
        .lt("checked_in_at", spanEnd)
        .range(f, t),
    ),
    fetchAll<{ student_id: string; submitted_at: string | null }>((f, t) =>
      svc
        .from("submissions")
        .select("student_id, submitted_at")
        .gte("submitted_at", spanStart)
        .lt("submitted_at", spanEnd)
        .range(f, t),
    ),
    fetchAll<{ student_id: string; created_at: string | null }>((f, t) =>
      svc
        .from("student_tracks")
        .select("student_id, created_at")
        .gte("created_at", spanStart)
        .lt("created_at", spanEnd)
        .range(f, t),
    ),
    fetchAll<{ student_id: string; completed_at: string | null }>((f, t) =>
      svc
        .from("track_completions")
        .select("student_id, completed_at")
        .gte("completed_at", spanStart)
        .lt("completed_at", spanEnd)
        .range(f, t),
    ),
  ]);

  const inPeriod = (ts: string | null, p: Period) =>
    !!ts && ts >= p.start.toISOString() && ts < p.end.toISOString();

  const activeCur = new Set<string>();
  const activePrev = new Set<string>();
  let vCur = 0, vPrev = 0, aCur = 0, aPrev = 0, sCur = 0, sPrev = 0;
  let eCur = 0, ePrev = 0, cCur = 0, cPrev = 0;

  const tally = (
    id: string,
    ts: string | null,
    onCur: () => void,
    onPrev: () => void,
    active = true,
  ) => {
    if (!programOfLearner.has(id)) return;
    if (inPeriod(ts, current)) {
      onCur();
      if (active) activeCur.add(id);
    } else if (inPeriod(ts, previous)) {
      onPrev();
      if (active) activePrev.add(id);
    }
  };

  for (const r of videoRows) tally(r.user_id, r.video_watched_at, () => vCur++, () => vPrev++);
  for (const r of attendRows) tally(r.student_id, r.checked_in_at, () => aCur++, () => aPrev++);
  for (const r of submitRows) tally(r.student_id, r.submitted_at, () => sCur++, () => sPrev++);
  // Enrolling and finishing are not "did the work" signals, so they move their
  // own counters without touching the active-learner set.
  for (const r of enrollRows) tally(r.student_id, r.created_at, () => eCur++, () => ePrev++, false);
  for (const r of completionRows)
    tally(r.student_id, r.completed_at, () => cCur++, () => cPrev++, false);

  return {
    range,
    periodLabel: formatPeriod(current),
    activeLearners: delta(activeCur.size, activePrev.size),
    lessonsWatched: delta(vCur, vPrev),
    attended: delta(aCur, aPrev),
    submitted: delta(sCur, sPrev),
    enrollments: delta(eCur, ePrev),
    certificates: delta(cCur, cPrev),
  };
}
