import {
  programOfLearnerMap,
  signupsByMonthOf,
  type LearnerRow,
  type PlatformCourseRow,
  type PlatformProgramRow,
  type PlatformStocks,
  type PlatformTotals,
  type ProgramDim,
  type TrackDim,
} from "./platform-stocks";

// Nightly rollup of the Platform Analytics totals (goal #1428). The writer turns
// the computed stocks into counts-only rows; the reader and assemble step turn
// them back into the page's shape. Names, slugs and archive flags are not
// stored: they come from the live dimension tables so a rename shows at once.

type DailyRow = Record<string, number | string>;

const TOTAL_COLUMNS: Record<string, keyof PlatformTotals> = {
  programs: "programs",
  courses: "courses",
  learners: "learners",
  enrollments: "enrollments",
  engaged_learners: "engagedLearners",
  certificates: "certificates",
  lessons_watched: "lessonsWatched",
  sessions_attended: "sessionsAttended",
  submissions: "submissions",
  reflections: "reflections",
  surveys_completed: "surveysCompleted",
  tutor_messages: "tutorMessages",
  activity_events: "activityEvents",
  invited_emails: "invitedEmails",
  landing_signups: "landingSignups",
  staff_accounts: "staffAccounts",
  admin_accounts: "adminAccounts",
  active_last_7: "activeLast7",
  active_last_30: "activeLast30",
  new_learners_30: "newLearners30",
};

export type PlatformRollupRows = {
  daily: DailyRow;
  programs: DailyRow[];
  courses: DailyRow[];
};

/** Counts-only rows for one snapshot date. */
export function platformRollupRows(stocks: Pick<PlatformStocks, "totals" | "programs" | "courses">, snapshotDate: string): PlatformRollupRows {
  const daily: DailyRow = { snapshot_date: snapshotDate };
  for (const [col, key] of Object.entries(TOTAL_COLUMNS)) daily[col] = stocks.totals[key];
  return {
    daily,
    programs: stocks.programs.map((p) => ({
      snapshot_date: snapshotDate,
      program_id: p.id,
      courses: p.courses,
      learners: p.learners,
      enrollments: p.enrollments,
      engaged: p.engaged,
      active_30: p.active30,
      lessons: p.lessons,
      attended: p.attended,
      submitted: p.submitted,
      certificates: p.certificates,
    })),
    courses: stocks.courses.map((c) => ({
      snapshot_date: snapshotDate,
      track_slug: c.slug,
      enrollments: c.enrollments,
      engaged: c.engaged,
      certificates: c.certificates,
    })),
  };
}

export type PlatformRollup = {
  asOf: string;
  createdAt: string;
  daily: DailyRow;
  programs: DailyRow[];
  courses: DailyRow[];
};

type Row = Record<string, unknown>;
type Query = {
  eq: (col: string, val: string) => Query;
  order: (col: string, o: { ascending: boolean }) => Query;
  limit: (n: number) => PromiseLike<{ data: Row[] | null; error: unknown }>;
};
type Client = { from: (table: string) => { select: (cols: string) => unknown } };

const DAY_MS = 86_400_000;
// A snapshot older than this means the nightly job has stopped: read live.
const MAX_AGE_DAYS = 3;

/**
 * Latest platform snapshot with its program and course rows, or null when there
 * is none, it is stale, a read fails, or a list hit the 1000-row response cap
 * (the caller then reads live rather than show a truncated table).
 */
export async function readPlatformRollup(client: Client, now: number): Promise<PlatformRollup | null> {
  const q = (table: string) => client.from(table).select("*") as unknown as Query;
  const latest = await q("analytics_platform_daily").order("snapshot_date", { ascending: false }).limit(1);
  const daily = latest.data?.[0];
  if (latest.error || !daily) return null;
  const asOf = String(daily.snapshot_date);
  if (now - Date.parse(asOf) > MAX_AGE_DAYS * DAY_MS) return null;
  const [programs, courses] = await Promise.all([
    q("analytics_platform_program_daily").eq("snapshot_date", asOf).limit(1000),
    q("analytics_platform_course_daily").eq("snapshot_date", asOf).limit(1000),
  ]);
  if (programs.error || courses.error || !programs.data || !courses.data) return null;
  if (programs.data.length >= 1000 || courses.data.length >= 1000) return null;
  return {
    asOf,
    createdAt: String(daily.created_at ?? asOf),
    daily: daily as DailyRow,
    programs: programs.data as DailyRow[],
    courses: courses.data as DailyRow[],
  };
}

const rate = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const n = (v: unknown) => Number(v ?? 0);

/** Rebuild the page's totals, program and course tables from stored rows plus live names. */
export function assemblePlatformFromRollup(
  rollup: Pick<PlatformRollup, "daily" | "programs" | "courses">,
  dims: { programRows: ProgramDim[]; trackRows: TrackDim[]; learnerRows: LearnerRow[] },
): PlatformStocks {
  const totals = {} as Record<keyof PlatformTotals, number>;
  for (const [col, key] of Object.entries(TOTAL_COLUMNS)) totals[key] = n(rollup.daily[col]);
  (totals as PlatformTotals).engagementRate = rate(totals.engagedLearners, totals.learners);

  const dimOf = new Map(dims.programRows.map((p) => [p.id, p] as const));
  const programs: PlatformProgramRow[] = rollup.programs
    .filter((r) => dimOf.has(String(r.program_id)))
    .map((r) => {
      const p = dimOf.get(String(r.program_id))!;
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        isDynamic: !!p.is_dynamic,
        courses: n(r.courses),
        learners: n(r.learners),
        enrollments: n(r.enrollments),
        engaged: n(r.engaged),
        engagementRate: rate(n(r.engaged), n(r.learners)),
        active30: n(r.active_30),
        lessons: n(r.lessons),
        attended: n(r.attended),
        submitted: n(r.submitted),
        certificates: n(r.certificates),
      };
    })
    .sort((a, b) => b.learners - a.learners || a.name.localeCompare(b.name));

  // Track slugs are globally unique, so one row per slug (same rule as live).
  const programName = new Map(dims.programRows.map((p) => [p.id, p.name] as const));
  const meta = new Map(
    dims.trackRows.map((t) => [t.track_slug, { name: t.name || t.track_slug, program: programName.get(t.program_id) ?? "—", archived: !!t.archived_at }] as const),
  );
  const courses: PlatformCourseRow[] = rollup.courses
    .map((r) => {
      const slug = String(r.track_slug);
      const m = meta.get(slug);
      return {
        slug,
        name: m?.name ?? slug,
        program: m?.program ?? "—",
        archived: m?.archived ?? false,
        enrollments: n(r.enrollments),
        engaged: n(r.engaged),
        certificates: n(r.certificates),
      };
    })
    .sort((a, b) => b.enrollments - a.enrollments || a.name.localeCompare(b.name));

  return {
    totals: totals as unknown as PlatformTotals,
    programs,
    courses,
    signupsByMonth: signupsByMonthOf(dims.learnerRows),
    programOfLearner: programOfLearnerMap(dims.learnerRows),
  };
}
