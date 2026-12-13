import type { DailyTrendRow } from "./trends";
// Read side of the nightly rollups (docs/analytics-rollups.md). Returns the
// latest row per course or program plus its snapshot date, or null when the
// table has no row yet so callers fall back to their live query. Counts only,
// no learner PII. Pass the service client; scope in code (see Access).

export type RollupMeasures = {
  enrolled: number;
  active_1d: number;
  active_7d: number;
  checkins_prev_day: number;
  submissions_prev_day: number;
  completions_total: number;
};

export type RollupRead<T> = { asOf: string; row: T } | null;

type Row = Record<string, unknown> & { snapshot_date: string };

// The slice of the Supabase query builder this loader uses.
type Client = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => unknown;
    };
  };
};

type Query = {
  eq: (col: string, val: string) => Query;
  order: (col: string, o: { ascending: boolean }) => Query;
  limit: (n: number) => PromiseLike<{ data: Row[] | null; error: unknown }>;
};

async function latest(client: Client, table: string, scope: Record<string, string>): Promise<Row | null> {
  const entries = Object.entries(scope);
  let q = client.from(table).select("*") as unknown as Query;
  for (const [k, v] of entries) q = q.eq(k, v);
  const { data, error } = await q.order("snapshot_date", { ascending: false }).limit(1);
  if (error || !data || data.length === 0) return null;
  return data[0];
}

/** Latest course row, or null when the rollup has none (use the live query). */
export async function readCourseRollup(
  client: Client,
  programId: string,
  trackSlug: string,
): Promise<RollupRead<RollupMeasures>> {
  const r = await latest(client, "analytics_course_daily", { program_id: programId, track_slug: trackSlug });
  if (!r) return null;
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    asOf: r.snapshot_date,
    row: {
      enrolled: n("enrolled"),
      active_1d: n("active_1d"),
      active_7d: n("active_7d"),
      checkins_prev_day: n("checkins_prev_day"),
      submissions_prev_day: n("submissions_prev_day"),
      completions_total: n("completions_total"),
    },
  };
}

/** Latest program row, or null when the rollup has none (use the live query). */
export async function readProgramRollup(
  client: Client,
  programId: string,
): Promise<RollupRead<RollupMeasures & { video_views_total: number }>> {
  const r = await latest(client, "analytics_daily_snapshots", { program_id: programId });
  if (!r) return null;
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    asOf: r.snapshot_date,
    row: {
      enrolled: n("total_accounts"),
      active_1d: n("active_1d"),
      active_7d: n("active_7d"),
      checkins_prev_day: n("checkins_prev_day"),
      submissions_prev_day: n("submissions_prev_day"),
      completions_total: n("completions_total"),
      video_views_total: n("video_views_total"),
    },
  };
}

/** Use the rollup when it has a row, else the live loader. Never renders empty. */
export async function rollupOrLive<T>(
  rollup: () => Promise<RollupRead<T>>,
  live: () => Promise<T>,
): Promise<{ value: T; asOf: string | null }> {
  try {
    const r = await rollup();
    if (r) return { value: r.row, asOf: r.asOf };
  } catch {
    // fall through to the live query
  }
  return { value: await live(), asOf: null };
}

export type OverviewRollup = {
  asOf: string;
  totalStudents: number;
  alumniCount: number;
  phaseCounts: Record<string, number>;
  /** enrolled learners per course on the same snapshot date */
  courses: { slug: string; enrolled: number }[];
};

/**
 * What the admin Overview strip needs, from the latest program snapshot plus
 * that day's course rows. Null when there is no snapshot yet, or the snapshot
 * predates the overview columns (migration unapplied): the caller reads live.
 */
export async function readOverviewRollup(client: Client, programId: string): Promise<OverviewRollup | null> {
  const program = await latest(client, "analytics_daily_snapshots", { program_id: programId });
  if (!program || program.alumni_total === undefined || program.enrolled_by_phase === undefined) return null;
  const { data, error } = (await (client.from("analytics_course_daily").select("*") as unknown as Query)
    .eq("program_id", programId)
    .eq("snapshot_date", program.snapshot_date)
    .limit(1000)) as { data: Row[] | null; error: unknown };
  if (error || !data) return null;
  const phases = (program.enrolled_by_phase ?? {}) as Record<string, number>;
  return {
    asOf: program.snapshot_date,
    totalStudents: Number(program.total_accounts ?? 0),
    alumniCount: Number(program.alumni_total ?? 0),
    phaseCounts: phases,
    courses: data.map((r) => ({ slug: String(r.track_slug), enrolled: Number(r.enrolled ?? 0) })),
  };
}

export type CourseListStat = {
  total: number;
  active: number;
  fullAttendance: number | null;
  certificates: number;
  sessionsHeld: number;
};

type InQuery = {
  in: (col: string, vals: string[]) => InQuery;
  eq: (col: string, val: string) => InQuery;
  order: (col: string, o: { ascending: boolean }) => InQuery;
  limit: (n: number) => PromiseLike<{ data: Row[] | null; error: unknown }>;
};
type InClient = { from: (table: string) => { select: (cols: string) => unknown } };

/**
 * Admin home course list stats from the latest nightly snapshot. Returns null
 * (caller reads live) when there is no snapshot, the snapshot predates the
 * course-list columns, or any requested course has no row on that date (a
 * course created since last night). Track slugs are globally unique, so slug
 * alone scopes the read.
 */
export async function readCourseListStats(
  client: InClient,
  trackSlugs: string[],
): Promise<{ asOf: string; stats: Record<string, CourseListStat> } | null> {
  if (trackSlugs.length === 0) return null;
  const q = () => client.from("analytics_course_daily").select("*") as unknown as InQuery;
  const newest = await q().in("track_slug", trackSlugs).order("snapshot_date", { ascending: false }).limit(1);
  const top = newest.data?.[0];
  if (newest.error || !top || top.active_7d_signals === undefined || top.sessions_held === undefined) return null;
  const { data, error } = await q().in("track_slug", trackSlugs).eq("snapshot_date", top.snapshot_date).limit(5000);
  if (error || !data) return null;
  const stats: Record<string, CourseListStat> = {};
  for (const r of data) {
    stats[String(r.track_slug)] = {
      total: Number(r.enrolled ?? 0),
      active: Number(r.active_7d_signals ?? 0),
      fullAttendance: r.full_attendance === null || r.full_attendance === undefined ? null : Number(r.full_attendance),
      certificates: Number(r.completions_total ?? 0),
      sessionsHeld: Number(r.sessions_held ?? 0),
    };
  }
  // A slug can sit under two programs (apex stamps); the rows then agree, so the
  // last one wins. Missing slugs mean the snapshot is stale for this list.
  if (trackSlugs.some((s) => !(s in stats))) return null;
  return { asOf: String(top.snapshot_date), stats };
}

type RangeQuery = {
  in: (col: string, vals: string[]) => RangeQuery;
  gte: (col: string, val: string) => RangeQuery;
  lte: (col: string, val: string) => RangeQuery;
  limit: (n: number) => PromiseLike<{ data: Row[] | null; error: unknown }>;
};

/**
 * Daily program rows between two snapshot dates (inclusive) for the engagement
 * trends strip. Null on a read error, so the caller reads live. Completeness is
 * judged by trendsFromDaily, which needs every day of both windows.
 */
export async function readTrendRows(
  client: InClient,
  programIds: string[],
  fromDate: string,
  toDate: string,
): Promise<DailyTrendRow[] | null> {
  if (programIds.length === 0) return null;
  const { data, error } = await (client.from("analytics_daily_snapshots").select("*") as unknown as RangeQuery)
    .in("program_id", programIds)
    .gte("snapshot_date", fromDate)
    .lte("snapshot_date", toDate)
    .limit(1000);
  if (error || !data) return null;
  const opt = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return data.map((r) => ({
    program_id: String(r.program_id),
    snapshot_date: String(r.snapshot_date),
    total_accounts: Number(r.total_accounts ?? 0),
    checkins_prev_day: Number(r.checkins_prev_day ?? 0),
    submissions_prev_day: Number(r.submissions_prev_day ?? 0),
    videos_prev_day: opt(r.videos_prev_day),
    active_flow_prev_day: opt(r.active_flow_prev_day),
  }));
}
