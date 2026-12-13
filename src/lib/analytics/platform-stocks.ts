import type { createServiceClient } from "@/lib/supabase/server";
import { isEngaged } from "./engagement";

// The platform-wide totals math, shared by the live page and the nightly
// rollup job (goal #1428). Nothing here is server-only: the loader takes the
// service client as an argument and the compute step is pure, so the nightly
// job and the parity test run the exact code the live page runs.

type Svc = ReturnType<typeof createServiceClient>;

const PAGE = 1000; // PostgREST's default max rows per response.
const MAX_ROWS = 250_000; // Backstop so a runaway table can't hang the page.

/**
 * Page through a table until a short page comes back. Every totals query here
 * is unbounded by design (the whole platform, not one program), and PostgREST
 * silently truncates at 1000 rows — a silent truncation would understate every
 * headline number with no visible symptom.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data } = await page(from, from + PAGE - 1);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export type PlatformTotals = {
  programs: number;
  courses: number;
  learners: number;
  enrollments: number;
  engagedLearners: number;
  /** engagedLearners / learners, 0–100. */
  engagementRate: number;
  certificates: number;
  lessonsWatched: number;
  sessionsAttended: number;
  submissions: number;
  reflections: number;
  surveysCompleted: number;
  tutorMessages: number;
  activityEvents: number;
  invitedEmails: number;
  landingSignups: number;
  staffAccounts: number;
  adminAccounts: number;
  activeLast7: number;
  activeLast30: number;
  newLearners30: number;
};

export type PlatformProgramRow = {
  id: string;
  slug: string;
  name: string;
  isDynamic: boolean;
  courses: number;
  learners: number;
  enrollments: number;
  engaged: number;
  engagementRate: number;
  active30: number;
  lessons: number;
  attended: number;
  submitted: number;
  certificates: number;
};

export type PlatformCourseRow = {
  slug: string;
  name: string;
  program: string;
  archived: boolean;
  enrollments: number;
  engaged: number;
  certificates: number;
};

const DAY_MS = 86_400_000;

/** Add one to the count for `key`. */
function bump(m: Map<string, number>, key: string | null | undefined) {
  if (!key) return;
  m.set(key, (m.get(key) ?? 0) + 1);
}

/** Record that `id` produced a signal in `track`. */
function bumpPair(m: Map<string, Set<string>>, track: string | null | undefined, id: string) {
  if (!track) return;
  const set = m.get(track) ?? new Set<string>();
  set.add(id);
  m.set(track, set);
}

export type PlatformCounts = {
  publicSurveys: number;
  tutorMessages: number;
  activityEvents: number;
  invitedEmails: number;
  landingSignups: number;
  staffAccounts: number;
  adminAccounts: number;
};

export type LearnerRow = {
  id: string;
  program_id: string;
  created_at: string | null;
  last_activity_at: string | null;
};

export type ProgramDim = { id: string; slug: string; name: string; is_dynamic: boolean | null };
export type TrackDim = { program_id: string; track_slug: string; name: string | null; archived_at: string | null };

export type PlatformActivity = {
  enrollRows: { student_id: string; track_slug: string; created_at: string | null }[];
  videoRows: { user_id: string; track_slug: string | null }[];
  attendRows: { student_id: string; track: string | null }[];
  submitRows: { student_id: string; track_slug: string | null }[];
  reflectRows: { student_id: string; track_slug: string | null }[];
  completionRows: { student_id: string; track_slug: string }[];
  surveyRows: { student_id: string }[];
};

export async function loadDimensions(svc: Svc) {
  // ─── Dimensions ───────────────────────────────────────────────────────────
  const [programRows, trackRows] = await Promise.all([
    fetchAll<ProgramDim>((f, t) =>
      svc.from("programs").select("id, slug, name, is_dynamic").range(f, t),
    ),
    fetchAll<TrackDim>(
      (f, t) =>
        svc
          .from("track_overrides")
          .select("program_id, track_slug, name, archived_at")
          .range(f, t),
    ),
  ]);

  return { programRows, trackRows };
}

export async function loadLearners(svc: Svc): Promise<LearnerRow[]> {
  // ─── Learners ─────────────────────────────────────────────────────────────
  // The canonical learner predicate (engagement.ts): role student, not test,
  // not staff. Applied in the query so staff/QA logins never reach a total.
  return fetchAll<LearnerRow>((f, t) =>
    svc
      .from("students")
      .select("id, program_id, created_at, last_activity_at")
      .eq("role", "student")
      .eq("is_test", false)
      .eq("is_staff", false)
      .range(f, t),
  );
}

export async function loadActivity(svc: Svc): Promise<PlatformActivity> {
  // ─── Learner-owned activity ───────────────────────────────────────────────
  const [enrollRows, videoRows, attendRows, submitRows, reflectRows, completionRows, surveyRows] =
    await Promise.all([
      fetchAll<{ student_id: string; track_slug: string; created_at: string | null }>((f, t) =>
        svc.from("student_tracks").select("student_id, track_slug, created_at").range(f, t),
      ),
      fetchAll<{ user_id: string; track_slug: string | null }>((f, t) =>
        svc
          .from("week_progress")
          .select("user_id, track_slug")
          .not("video_watched_at", "is", null)
          .range(f, t),
      ),
      fetchAll<{ student_id: string; track: string | null }>((f, t) =>
        svc.from("attendance").select("student_id, track").range(f, t),
      ),
      fetchAll<{ student_id: string; track_slug: string | null }>((f, t) =>
        svc
          .from("submissions")
          .select("student_id, track_slug")
          .not("submitted_at", "is", null)
          .range(f, t),
      ),
      fetchAll<{ student_id: string; track_slug: string | null }>((f, t) =>
        svc
          .from("reflections")
          .select("student_id, track_slug")
          .not("submitted_at", "is", null)
          .range(f, t),
      ),
      fetchAll<{ student_id: string; track_slug: string }>((f, t) =>
        svc.from("track_completions").select("student_id, track_slug").range(f, t),
      ),
      fetchAll<{ student_id: string }>((f, t) =>
        svc
          .from("survey_responses")
          .select("student_id")
          .not("completed_at", "is", null)
          .range(f, t),
      ),
    ]);

  return { enrollRows, videoRows, attendRows, submitRows, reflectRows, completionRows, surveyRows };
}

export async function loadCounts(svc: Svc): Promise<PlatformCounts> {
  // ─── Counts not owned by a learner row ────────────────────────────────────
  const [publicSurveys, tutorMsgs, activityEvents, invited, landingSignups, staffCount, adminCount] =
    await Promise.all([
      svc.from("public_survey_responses").select("id", { count: "exact", head: true }),
      svc.from("tutor_messages").select("id", { count: "exact", head: true }),
      svc.from("activity_events").select("id", { count: "exact", head: true }),
      svc.from("allowed_signup_emails").select("email", { count: "exact", head: true }),
      svc.from("landing_signups").select("id", { count: "exact", head: true }),
      svc.from("students").select("id", { count: "exact", head: true }).eq("is_staff", true),
      svc
        .from("students")
        .select("id", { count: "exact", head: true })
        .in("role", ["instructor", "admin", "super_admin"]),
    ]);

  return {
    publicSurveys: publicSurveys.count ?? 0,
    tutorMessages: tutorMsgs.count ?? 0,
    activityEvents: activityEvents.count ?? 0,
    invitedEmails: invited.count ?? 0,
    landingSignups: landingSignups.count ?? 0,
    staffAccounts: staffCount.count ?? 0,
    adminAccounts: adminCount.count ?? 0,
  };
}

/** learner id to program id. Events are attributed through this map, so a program's column sums back to the platform total. */
export function programOfLearnerMap(learnerRows: LearnerRow[]): Map<string, string> {
  return new Map(learnerRows.map((s) => [s.id, s.program_id] as const));
}

/** Learner signups per month, oldest first, last 12 months of data. */
export function signupsByMonthOf(learnerRows: LearnerRow[]): { month: string; count: number }[] {
  const byMonth = new Map<string, number>();
  for (const s of learnerRows) {
    if (!s.created_at) continue;
    const month = s.created_at.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + 1);
  }
  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([month, count]) => ({ month, count }));
}

export type PlatformStocks = {
  totals: PlatformTotals;
  programs: PlatformProgramRow[];
  courses: PlatformCourseRow[];
  signupsByMonth: { month: string; count: number }[];
  /** learner id to program id, which the trends attribute events through */
  programOfLearner: Map<string, string>;
};

export function computePlatformStocks(i: {
  now: number;
  programRows: ProgramDim[];
  trackRows: TrackDim[];
  learnerRows: LearnerRow[];
  activity: PlatformActivity;
  counts: PlatformCounts;
}): PlatformStocks {
  const { now, programRows, trackRows, learnerRows, counts } = i;
  const { enrollRows, videoRows, attendRows, submitRows, reflectRows, completionRows, surveyRows } = i.activity;
  // learner id → program id. Every learner-owned event is attributed through
  // this map rather than through the event row's own program_id, so each
  // program's column sums back to the platform total and events belonging to
  // staff/test accounts drop out of both.
  const programOfLearner = programOfLearnerMap(learnerRows);

  // ─── Roll up ──────────────────────────────────────────────────────────────
  const isLearner = (id: string) => programOfLearner.has(id);

  // Per-program event tallies, keyed by the LEARNER's program.
  const lessonsByProgram = new Map<string, number>();
  const attendedByProgram = new Map<string, number>();
  const submittedByProgram = new Map<string, number>();
  const reflectedByProgram = new Map<string, number>();
  const certsByProgram = new Map<string, number>();
  const enrollByProgram = new Map<string, number>();

  // Per-course rosters + signal sets, so a course's "engaged" means engaged IN
  // THAT COURSE rather than anywhere on the platform.
  const enrollByCourse = new Map<string, Set<string>>();
  const certsByCourse = new Map<string, number>();
  const signalByCourse = new Map<string, Set<string>>();

  // Platform-wide signal sets for the engagement predicate.
  const watched = new Set<string>();
  const attended = new Set<string>();
  const submitted = new Set<string>();
  const reflected = new Set<string>();

  let lessonsWatched = 0;
  let sessionsAttended = 0;
  let submissions = 0;
  let reflections = 0;
  let certificates = 0;
  let enrollments = 0;
  let authSurveys = 0;

  for (const r of enrollRows) {
    if (!isLearner(r.student_id)) continue;
    enrollments++;
    bump(enrollByProgram, programOfLearner.get(r.student_id));
    const set = enrollByCourse.get(r.track_slug) ?? new Set<string>();
    set.add(r.student_id);
    enrollByCourse.set(r.track_slug, set);
  }
  for (const r of videoRows) {
    if (!isLearner(r.user_id)) continue;
    lessonsWatched++;
    watched.add(r.user_id);
    bump(lessonsByProgram, programOfLearner.get(r.user_id));
    bumpPair(signalByCourse, r.track_slug, r.user_id);
  }
  for (const r of attendRows) {
    if (!isLearner(r.student_id)) continue;
    sessionsAttended++;
    attended.add(r.student_id);
    bump(attendedByProgram, programOfLearner.get(r.student_id));
    bumpPair(signalByCourse, r.track, r.student_id);
  }
  for (const r of submitRows) {
    if (!isLearner(r.student_id)) continue;
    submissions++;
    submitted.add(r.student_id);
    bump(submittedByProgram, programOfLearner.get(r.student_id));
    bumpPair(signalByCourse, r.track_slug, r.student_id);
  }
  for (const r of reflectRows) {
    if (!isLearner(r.student_id)) continue;
    reflections++;
    reflected.add(r.student_id);
    bump(reflectedByProgram, programOfLearner.get(r.student_id));
    bumpPair(signalByCourse, r.track_slug, r.student_id);
  }
  for (const r of completionRows) {
    if (!isLearner(r.student_id)) continue;
    certificates++;
    bump(certsByProgram, programOfLearner.get(r.student_id));
    certsByCourse.set(r.track_slug, (certsByCourse.get(r.track_slug) ?? 0) + 1);
  }
  for (const r of surveyRows) {
    if (!isLearner(r.student_id)) continue;
    authSurveys++;
  }

  const engagedIds = new Set<string>();
  for (const id of programOfLearner.keys()) {
    if (
      isEngaged({
        watched: watched.has(id),
        attended: attended.has(id),
        submitted: submitted.has(id),
        reflected: reflected.has(id),
      })
    ) {
      engagedIds.add(id);
    }
  }

  // Recency + growth, from behavior only. last_seen_at is written at signup,
  // so it reads a freshly-enrolled cohort as 100% active — last_activity_at is
  // the honest column (same call the program-scoped analytics makes).
  const learnersByProgram = new Map<string, number>();
  const active30ByProgram = new Map<string, number>();
  const engagedByProgram = new Map<string, number>();
  let activeLast7 = 0;
  let activeLast30 = 0;
  let newLearners30 = 0;

  for (const s of learnerRows) {
    bump(learnersByProgram, s.program_id);
    if (engagedIds.has(s.id)) bump(engagedByProgram, s.program_id);
    const last = s.last_activity_at ? Date.parse(s.last_activity_at) : 0;
    if (last && now - last <= 7 * DAY_MS) activeLast7++;
    if (last && now - last <= 30 * DAY_MS) {
      activeLast30++;
      bump(active30ByProgram, s.program_id);
    }
    if (s.created_at) {
      if (now - Date.parse(s.created_at) <= 30 * DAY_MS) newLearners30++;
    }
  }

  const coursesByProgram = new Map<string, number>();
  for (const t of trackRows) {
    if (!t.archived_at) bump(coursesByProgram, t.program_id);
  }

  const programName = new Map(programRows.map((p) => [p.id, p.name] as const));
  const rate = (part: number, whole: number) =>
    whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

  const programs: PlatformProgramRow[] = programRows
    .map((p) => {
      const learners = learnersByProgram.get(p.id) ?? 0;
      const engaged = engagedByProgram.get(p.id) ?? 0;
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        isDynamic: !!p.is_dynamic,
        courses: coursesByProgram.get(p.id) ?? 0,
        learners,
        enrollments: enrollByProgram.get(p.id) ?? 0,
        engaged,
        engagementRate: rate(engaged, learners),
        active30: active30ByProgram.get(p.id) ?? 0,
        lessons: lessonsByProgram.get(p.id) ?? 0,
        attended: attendedByProgram.get(p.id) ?? 0,
        submitted: submittedByProgram.get(p.id) ?? 0,
        certificates: certsByProgram.get(p.id) ?? 0,
      };
    })
    // Empty tenants (a demo org with nobody in it) would otherwise pad the
    // table with zero rows and bury the programs that carry the platform.
    .filter((p) => p.learners > 0 || p.courses > 0)
    .sort((a, b) => b.learners - a.learners || a.name.localeCompare(b.name));

  // Track slugs are globally unique, so one row per slug is correct even though
  // track_overrides is keyed (program_id, track_slug).
  const courseMeta = new Map(
    trackRows.map(
      (t) =>
        [
          t.track_slug,
          {
            name: t.name || t.track_slug,
            program: programName.get(t.program_id) ?? "—",
            archived: !!t.archived_at,
          },
        ] as const,
    ),
  );
  const courseSlugs = new Set<string>([...enrollByCourse.keys(), ...courseMeta.keys()]);
  const courses: PlatformCourseRow[] = Array.from(courseSlugs)
    .map((slug) => {
      const meta = courseMeta.get(slug);
      const roster = enrollByCourse.get(slug) ?? new Set<string>();
      const signals = signalByCourse.get(slug) ?? new Set<string>();
      let engaged = 0;
      for (const id of roster) if (signals.has(id)) engaged++;
      return {
        slug,
        name: meta?.name ?? slug,
        program: meta?.program ?? "—",
        archived: meta?.archived ?? false,
        enrollments: roster.size,
        engaged,
        certificates: certsByCourse.get(slug) ?? 0,
      };
    })
    .filter((c) => c.enrollments > 0)
    .sort((a, b) => b.enrollments - a.enrollments || a.name.localeCompare(b.name));

  const totals: PlatformTotals = {
    programs: programs.length,
    courses: trackRows.filter((t) => !t.archived_at).length,
    learners: learnerRows.length,
    enrollments,
    engagedLearners: engagedIds.size,
    engagementRate: rate(engagedIds.size, learnerRows.length),
    certificates,
    lessonsWatched,
    sessionsAttended,
    submissions,
    reflections,
    surveysCompleted: authSurveys + counts.publicSurveys,
    tutorMessages: counts.tutorMessages,
    activityEvents: counts.activityEvents,
    invitedEmails: counts.invitedEmails,
    landingSignups: counts.landingSignups,
    staffAccounts: counts.staffAccounts,
    adminAccounts: counts.adminAccounts,
    activeLast7,
    activeLast30,
    newLearners30,
  };


  return {
    totals,
    programs,
    courses,
    signupsByMonth: signupsByMonthOf(learnerRows),
    programOfLearner,
  };
}
