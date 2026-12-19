import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { resolveTrackLengths } from "@/lib/programs/scope";
import { createServiceClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth/session";
import { AdminTabs } from "./admin-tabs";
import { OverviewPanel } from "./overview-panel";
import { requireManager, allowedTrackSlugsForActor } from "./actions-shared";
import { computeCourseSignups, loadSignups, SignupsPanel } from "./landing-signups/signups-panel";
import type { StudentRow } from "./admin-shared";
import { getProgram, getProgramWithOverrides, listDynamicPrograms, fetchDynamicProgram } from "@/lib/programs/server";
import type { StudentTrackRow, SurveyStatsRow, InstructorTrackRow, PublicSurveyStatsRow, BCCSurveyResponse } from "./actions";
import { getPublicSurveyStats, getPublicSurveyCountsByType } from "./actions";
import { canAccessAdminPanel, canManageStudents, canSwitchPrograms, canViewInsights, assignableRoles } from "@/lib/roles";
import { isMasterEmail } from "@/lib/auth/admins";
import { getProgramGrants, allowedProgramIds, allowedTrackSlugs, getGrantedProgramSlugs } from "@/lib/auth/program-access";
import { PLATFORM_AUTH_SURVEYS, PLATFORM_PUBLIC_SURVEYS } from "@/lib/surveys/platform";
import { filterProgramsForViewer } from "@/lib/programs/brand-server";
import { getEveryProgramConfig, getHomeProgramForTrack, getJoinablePrograms } from "@/lib/programs";
import { getHiddenTrackSlugs } from "@/lib/programs/hidden";
import { hiddenCoursesFor, type HiddenCourse } from "@/lib/programs/course-rows";
import type { SurveyConfig } from "@/lib/programs/types";
import { buildInsightsData } from "@/lib/analytics/insights-data";
import { getLocationsData, type LocationsData } from "@/lib/admin/locations-data";
import { getCourseContent, type CourseContent } from "@/lib/admin/course-content";
import type { SurveyQuestion } from "@/components/survey-fields";
import { searchPendingPeople, type PendingPerson } from "@/lib/people-hub";
import { parsePeopleQuery, searchPeople, peopleTrackScope, peopleVisibleTracks, PAGE_CAP, RECENT_LEARNER_CAP, type PeopleView } from "@/lib/people-search";
import { getCourseEngagement, getCourseRosterStats } from "@/lib/course-engagement";
import { loadExitSurveyCompletion } from "@/lib/exit-survey-results";
import { examsForTrack } from "@/lib/exams";
import { getLaunchReadinessMany, isInLaunchWindow, type ReadinessCheck } from "@/lib/launch-readiness";
import { getCourseSidebar, type CourseSidebar } from "@/lib/course-needs";
import { resolveCurrentUnit, resolveTrackPhase, formatCohortDate } from "@/lib/utils";
import { getEngagementAnalytics, type EngagementAnalytics } from "./actions-analytics";
import { getCoursesAnalytics, type CoursesAnalytics } from "./actions-courses";
import type { CourseEngagementProps } from "@/components/stats/course-engagement";

export type InsightsData = {
  sections: {
    survey: SurveyConfig;
    schema: SurveyQuestion[] | null;
    responses: BCCSurveyResponse[];
  }[];
  programs: { slug: string; name: string }[];
  totalResponses: number;
  pulseCourses?: { slug: string; name: string }[];
};

type LunchLearnRow = {
  id: string;
  title: string;
  presenter: string;
  recording_url: string;
  description: string | null;
  recorded_at: string;
};


/** Start a request now, await it later. The pre-attached catch keeps an early
 *  redirect() from surfacing an in-flight promise as an unhandled rejection —
 *  the awaited copy still rejects at its original call site. */
function eager<T>(p: Promise<T>): Promise<T> {
  p.catch(() => {});
  return p;
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; view?: string; sub?: string; course?: string; session?: string; q?: string; role?: string; track?: string }>;
}) {
  // `sub` makes the Students sub-view (roster / attendance / progress / work /
  // certificates) addressable, so an analytics number can link straight to the
  // list behind it instead of dead-ending on a figure.
  const {
    tab: initialTab,
    view: initialTrackView,
    sub: initialStudentSubView,
    session: signupsSession,
    // Shared Analytics course scope. The ?course= plumbing has been in place
    // since #824; the dimensions never read it, which is why the selector was
    // gated off in #825. The funnel reads it now.
    course: analyticsCourse,
    q: peopleQ,
    role: peopleRole,
    track: peopleTrack,
  } = await searchParams;
  const [program, ctx] = await Promise.all([
    getProgram(),
    isSupabaseConfigured() ? getSessionContext() : Promise.resolve(null),
  ]);

  // Fetches below are started here and awaited where they are used. Nothing
  // about them depends on the queries in between, and each `await` on this
  // page costs a full round trip to Supabase — on a weak connection that is
  // ~1s of dead screen apiece. Ordering and error behavior are unchanged:
  // `eager` only pre-attaches a no-op catch so an early redirect() can't turn
  // an in-flight promise into an unhandled rejection. The awaited copy still
  // throws at the original call site.
  const hiddenSlugsPromise = eager(getHiddenTrackSlugs());
  // Assigned inside the session block below, awaited after it.
  let dynamicProgramsPromise: Promise<{ slug: string; name: string }[]> | null = null;

  // Land a super-admin in a real program instead of the "No program selected"
  // dead end.
  //
  // The apex (bccacademy.io) resolves to the `marketing` pseudo-program, which
  // owns no courses. A LEARNER gets rescued by resolveLearnerBrand, which reads
  // their enrollments — but a super-admin has none, so nothing rescues them and
  // every visit lands on an empty screen.
  //
  // Only fires when no program-override cookie is set, so it's a first-landing
  // default and never fights a deliberate switch. The empty state stays
  // reachable by switching to a program that genuinely has no courses.
  if (
    program.tracks.length === 0 &&
    ctx?.userId &&
    canSwitchPrograms(ctx.student?.role ?? "") &&
    !(await cookies()).get("program-override")
  ) {
    // The admin's own home program. One tiny lookup, only on the dead-end path
    // (the session context doesn't carry program_id).
    const { data: me } = await createServiceClient()
      .from("students")
      .select("programs(slug)")
      .eq("id", ctx.userId)
      .maybeSingle();
    const meProgram = (Array.isArray(me?.programs) ? me?.programs[0] : me?.programs) as
      | { slug: string }
      | undefined;
    const homeSlug = meProgram?.slug ?? null;
    const fallback = homeSlug && getJoinablePrograms().find((p) => p.slug === homeSlug);
    if (fallback) {
      redirect(`/api/switch-program?slug=${fallback.slug}&next=/dashboard/admin`);
    }
  }

  // Tab-gated data fetching. The admin page re-renders on every ?tab=
  // change, so we only pay the cost for queries the active tab actually
  // needs. Default-tab heuristic mirrors AdminTabs's own initial state:
  // no ?tab= → Admin Home picker, which only needs the basic tracks +
  // students + studentTracks already in the core batch.
  const effectiveTab = initialTab ?? "home";
  // On BCC the four Analytics views are one scrolling page (no switcher), so every one of them
  // loads for any of the four ?tab= values. BGC keeps its own per-tab pages.
  // Admin is the shared LXP look on every host, so the BCC-only stacked Analytics page is off for now.
  const stackAnalytics =
    false as boolean &&
    ["attendance", "insights", "analytics", "course-progress"].includes(effectiveTab);
  const isTrackTab = program.tracks.some((t) => t.slug === effectiveTab);
  // Engagement scores feed the person rows in BOTH the per-track People
  // sub-view and the cross-track People tab — fetching for only one made the
  // same learner show an engagement block in one place and nothing in the
  // other. (The per-course attendance % badge stays course-only: a percentage
  // across courses with different session counts has no honest denominator.)
  const needsEngagement = isTrackTab || effectiveTab === "students";
  // Home tab only needs id+role for enrollment-count filtering; tabs that
  // display student details need the full row. Similarly, student_tracks are
  // fetched as full rows only for tabs that manage individual enrollments.
  // The People tab (`students`) is search-first: it fetches one capped page
  // server-side below instead of the whole roster, so it is not listed here.
  const isPeopleTab = effectiveTab === "students";
  // Student work lists submissions through a paged action and needs no roster.
  const needsStudents = isTrackTab || effectiveTab === "attendance" || stackAnalytics || effectiveTab === "home";
  const needsStudentTracks = isTrackTab || effectiveTab === "attendance" || stackAnalytics || effectiveTab === "home";
  const isHomeTab = effectiveTab === "home";
  const needsInstructorTracks = isTrackTab;
  const needsCohorts = isHomeTab || isTrackTab || effectiveTab === "students";
  const needsLunchLearns = effectiveTab === "lunch-learn";
  const needsInsightsData = effectiveTab === "insights" || stackAnalytics;
  const needsAnalyticsData = effectiveTab === "analytics" || stackAnalytics;
  const needsCoursesData = effectiveTab === "course-progress" || stackAnalytics;
  // Columns the roster needs on screen. Zip, state and date of birth are never
  // loaded here: the one place that exports them fetches them on click
  // (loadAttendanceExportExtras). The home tab only counts and ranks activity,
  // so it skips names and emails too.
  // The Attendance overview counts from ids and roles alone; names for the
  // grid rows on screen load through listAttendanceRoster.
  const rosterColumns = isHomeTab
    ? "id, role, is_staff, cohort_id, last_activity_at"
    : effectiveTab === "attendance" || stackAnalytics
    ? "id, role, is_staff"
    : "id, first_name, last_name, email, role, is_staff, cohort_id, last_seen_at, last_activity_at";
  // A course tab lists staff (for instructor assignment) plus the learners
  // enrolled in the open course. The rest of the program roster is never sent.
  const rosterCourseSlug = isTrackTab ? effectiveTab : null;
  let allStudents: StudentRow[] = [];
  let allCohorts: { id: string; name: string; display_name: string | null; track_slug: string | null; start_date: string | null; total_weeks: number | null }[] = [];
  let studentTracks: StudentTrackRow[] = [];
  let instructorTracks: InstructorTrackRow[] = [];
  let userRole = "student";
  let actorId: string | null = null;
  let actorEmail: string | null = null;
  let myInstructorTracks: string[] = [];
  // Track narrowing from a course-scoped cross-program grant (e.g. "Catalyst,
  // but only Homes for the Summer"). null = whole program. See
  // lib/auth/program-access.
  let grantTrackScope: string[] | null = null;
  let publicSurveyStats: PublicSurveyStatsRow[] = [];
  let lunchLearnRecordings: LunchLearnRow[] = [];
  let insightsData: InsightsData | null = null;
  let analyticsData: EngagementAnalytics | null = null;
  let locationsData: LocationsData | null = null;
  let courseContent: CourseContent | null = null;
  let coursesData: CoursesAnalytics | null = null;
  let courseEngagement: CourseEngagementProps | null = null;
  // Per-learner attendance for the open course's roster: sessions held once,
  // plus each learner's attended count. Null when nobody has checked in.
  let attendanceRates: { held: number; attended: Record<string, number> } | null = null;
  let courseStats: Record<
    string,
    { total: number; active: number; fullAttendance: number | null; sessionsHeld: number }
  > = {};
  let alumniEnrollments: { track_slug: string; email: string; source: string }[] = [];
  let pendingPeople: PendingPerson[] = [];
  let peopleView: PeopleView | null = null;
  let unviewedAssessments: number | null = null;
  const surveyList = [
    ...Object.values(PLATFORM_AUTH_SURVEYS),
    ...(program.surveys ?? []),
  ];
  const engagementScores: Record<string, { total: number; attendance: number; submissions: number; reflections: number; videos: number }> = {};

  if (isSupabaseConfigured() && !ctx) redirect("/");
  if (isSupabaseConfigured() && ctx) {
    // Session context resolved in parallel with getProgram() above.
    const userId = ctx.userId;
    actorId = userId;
    userRole = ctx.student?.role ?? "student";
    actorEmail = ctx.student?.email ?? ctx.userEmail ?? null;

    const svc = createServiceClient();

    // Program ID lookup. Every program is standalone — Catalyst, Beyond the
    // Game (atg), Beyond Code Centers, and Forte each scope to their own
    // program id; students/data live under that id. Cached across requests
    // with a short TTL: program UUIDs never change, so there is zero staleness
    // risk.
    const aggregatedSlugs = [program.slug === "marketing" ? "catalyst" : program.slug];
    const programRows = await getCachedProgramIds(aggregatedSlugs);
    const programIds = (programRows ?? []).map((p) => p.id as string);
    const programTrackSlugs = program.tracks.map((t) => t.slug);
    const programId = programRows?.find((p) => p.slug === program.slug)?.id;

    if (!canAccessAdminPanel(userRole)) redirect("/dashboard");

    // Second set of started-now-awaited-later fetches (see `eager` above).
    // These depend only on the program's own config, never on the roster
    // batch they used to queue behind.
    const activeTrackForFetch = isTrackTab
      ? program.tracks.find((tk) => tk.slug === effectiveTab)
      : undefined;
    // When this load fetches the roster anyway, the course stats are seeded
    // from those rows below instead of refetching students + student_tracks.
    const courseStatsPromise =
      !isHomeTab || (needsStudents && needsStudentTracks)
        ? null
        : eager(getCourseRosterStats(programTrackSlugs).catch(() => ({})));
    const trackLengthsPromise = needsEngagement ? eager(resolveTrackLengths()) : null;
    dynamicProgramsPromise = eager(listDynamicPrograms());
    const activeTrackStatsPromise = activeTrackForFetch
      ? eager(
          Promise.all([
            svc
              .from("attendance")
              .select("student_id, week_number, session_number")
              .eq("track", activeTrackForFetch.slug)
              .not("checked_in_at", "is", null),
            getCourseEngagement(activeTrackForFetch.name, activeTrackForFetch.slug, {
              hasVideoContent: activeTrackForFetch.weeks.some((w) => !!w.videoUrl),
              submissionsEnabled: activeTrackForFetch.submissionsEnabled !== false,
              unitLabel: activeTrackForFetch.unitLabel ?? "Week",
            }).catch(() => null),
          ]),
        )
      : null;

    // Program boundary for non-super-admins. Holding an admin/instructor role
    // proves you run SOME program — it never proved you run THIS one, so
    // reaching another program's admin surface (its domain, a switcher cookie)
    // showed you its roster. Access = your home program plus your grants.
    if (!canSwitchPrograms(userRole) && !isMasterEmail(actorEmail) && programId) {
      const [grants, homeRow] = await Promise.all([
        getProgramGrants(userId),
        svc
          .from("students")
          .select("program_id")
          .eq("id", userId)
          .maybeSingle<{ program_id: string | null }>(),
      ]);
      const homeProgramId = homeRow.data?.program_id ?? null;
      const allowed = allowedProgramIds(homeProgramId, grants);
      // Only enforce once we actually know where this person belongs — an
      // account with neither a program stamp nor a grant keeps the old
      // behavior rather than being locked out of the panel.
      if (allowed.length > 0 && !allowed.includes(programId)) {
        // Send them to their own program's panel. Bouncing to /dashboard
        // looped forever for an admin browsing a course they take elsewhere
        // (Rob, 2026-11-06: 6,000 reloads, then out of memory).
        const { data: home } = homeProgramId
          ? await svc.from("programs").select("slug").eq("id", homeProgramId).maybeSingle<{ slug: string }>()
          : { data: null };
        redirect(
          home?.slug && home.slug !== program.slug
            ? `/api/switch-program?slug=${encodeURIComponent(home.slug)}&next=/dashboard/admin`
            : "/dashboard",
        );
      }
      grantTrackScope = allowedTrackSlugs(homeProgramId, grants, programId);
    }

    // Survey Insights is open to any admin, but program admins see only their
    // own program's data (scoped server-side in the actions below); super-admins
    // get the BCC-wide view. Instructors have no insights access, so bounce them
    // off ?tab=insights entirely rather than showing an empty state.
    if (effectiveTab === "insights" && !canViewInsights(userRole)) {
      redirect("/dashboard/admin?notice=no-access");
    }

    // No auto-redirect away from /dashboard/admin. The previous version
    // bounced super-admins to the old Overview page, which meant clicking
    // "Admin" in the sidebar appeared to do nothing whenever you were
    // already on Insights. AdminTabs' defaultTab handles landing inside
    // a useful tab (People for managers/super-admins, first track for
    // instructors); dashboardless programs render their own empty state.

    // Public-survey stats are only shown on dashboardless programs
    // (marketing apex BCC-wide view, Catalyst, etc.). On Forge/ATG the
    // widget is hidden entirely, so fetching across the whole
    // public_survey_responses table is pure waste — that query is the
    // single biggest contributor to admin-page latency for super-admins.
    // tracks.length is known synchronously from the resolved program
    // config; no DB round-trip needed to decide.
    const needsPublicSurveyStats =
      canSwitchPrograms(userRole) && program.tracks.length === 0;

    // Dashboardless programs (marketing apex BCC-wide view, Catalyst) have no
    // tracks, cohorts, students, etc. — every program-scoped query would
    // return empty. Skip the heavy batch entirely and only resolve public
    // survey stats. This makes /dashboard/admin on bccacademy.io render in
    // one round-trip instead of ~12 empty queries.
    const isDashboardlessProgram = program.tracks.length === 0;

    if (isDashboardlessProgram) {
      publicSurveyStats = needsPublicSurveyStats
        ? await getPublicSurveyStats().catch((e) => {
            console.error("getPublicSurveyStats failed:", e);
            return [] as PublicSurveyStatsRow[];
          })
        : [];
    } else {
      // Tab-gated batch. The previous version fired every query on every
      // admin page load; now we only pay for what the current tab renders.
      // Core entities (students/cohorts/tracks/instructor enrollments) are
      // always fetched — they're cheap and used as nav metadata everywhere.
      // Survey stats, engagement scores, lunch_learns are skipped on tabs
      // that don't render them.
      // Program members PLUS every super_admin: cross-program staff (e.g.
      // someone running both Catalyst and Beyond Code Centers) should appear in
      // each program's People tab, not only under the program their account
      // happened to be created in. Course tabs load staff only here; the
      // course's learners are added by enrollment below.
      const rosterQuery = () => {
        let q = svc
          .from("students")
          .select(rosterColumns)
          .or(
            programIds.length > 0
              ? `program_id.in.(${programIds.join(",")}),role.eq.super_admin`
              : "role.eq.super_admin",
          )
          // Internal QA logins never belong on a visitor-facing roster,
          // attendance list, or risk view.
          .eq("is_test", false);
        if (rosterCourseSlug) q = q.neq("role", "student");
        return q.order("created_at", { ascending: true });
      };
      const [
        coreRes,
        publicStatsRes,
        engagementResEarly,
        alumniRes,
      ] = await Promise.all([
      Promise.all([
        needsStudents
          ? rosterQuery()
          : Promise.resolve({ data: [] as StudentRow[] }),
        needsCohorts
          ? svc
              .from("cohorts")
              .select("id, name, display_name, track_slug, start_date, total_weeks")
              .in("program_id", programIds)
              .order("created_at", { ascending: true })
          : Promise.resolve({ data: [] as { id: string; name: string; display_name: string | null; track_slug: string | null; start_date: string | null; total_weeks: number | null }[] }),
        // Enrollment scope = THIS program's track slugs (globally unique), not
        // program_id — signups on the apex domain stamp Catalyst, and filtering
        // by program_id blanked standalone program rosters (HS cohort, BCC
        // Centers) whose enrollments were filed under it.
        needsStudentTracks
          ? isHomeTab
              ? svc
                  .from("student_tracks")
                  .select("track_slug, student_id")
                  .in("track_slug", programTrackSlugs)
              : svc
                  .from("student_tracks")
                  .select("id, student_id, track_slug, program_id, created_at")
                  .in("track_slug", programTrackSlugs)
                  .order("created_at")
          : Promise.resolve({ data: [] as StudentTrackRow[] }),
        needsInstructorTracks
          ? svc
              .from("instructor_tracks")
              .select("id, student_id, track_slug, program_id, created_at, role")
              // Deliberately NOT filtered by program. The staff roster above
              // already spans programs (it ORs in every super_admin), so
              // scoping assignments to the active program made cross-program
              // instructors render as teaching nothing — their rows exist,
              // they're just filed under another program. Re-assigning from
              // the "empty" list then no-ops against the existing row, so the
              // list looks permanently broken and un-fixable. The roster is
              // the scope; this table is small and keyed to it.
              .order("created_at")
          : Promise.resolve({ data: [] as InstructorTrackRow[] }),
        userRole === "instructor"
          ? svc
              .from("instructor_tracks")
              .select("track_slug")
              .eq("student_id", userId)
          : Promise.resolve({ data: null as { track_slug: string }[] | null }),
      ]),
      needsPublicSurveyStats
        ? getPublicSurveyStats().catch((e) => {
            console.error("getPublicSurveyStats failed:", e);
            return [] as PublicSurveyStatsRow[];
          })
        : Promise.resolve([] as PublicSurveyStatsRow[]),
      needsEngagement && !isPeopleTab
        ? fetchEngagementRows(svc, programTrackSlugs)
        : Promise.resolve(null),
      // Historical alumni (imported from Circle and similar). Only fetched
      // on the program overview tab where the metric and chart use it.
      effectiveTab === "program"
        ? svc
            .from("alumni_enrollments")
            .select("track_slug, email, source")
            .in("program_id", programIds)
        : Promise.resolve({ data: null as { track_slug: string; email: string; source: string }[] | null }),
    ]);

    const [
      studentsResult,
      cohortsResult,
      studentTracksRes,
      instructorTracksRes,
      myInstrTracksRes,
    ] = coreRes;

    allStudents = (studentsResult.data ?? []) as StudentRow[];
    allCohorts = cohortsResult.data || [];
    studentTracks = (studentTracksRes.data ?? []) as StudentTrackRow[];
    instructorTracks = (instructorTracksRes.data ?? []) as InstructorTrackRow[];

    // Membership is defined by ENROLLMENT, not just the account's program_id
    // stamp. A learner whose account was stamped under another program (signed
    // up on a different surface) but who is enrolled in THIS program's courses
    // belongs on this roster — without this, the HS cohort read "2 enrolled"
    // while its Students list showed zero. Supplement the stamped set with
    // anyone holding an enrollment or instructor assignment here.
    // instructorTracks is fetched unfiltered (see the fetch above), so narrow
    // it to THIS program's courses before supplementing — otherwise every
    // instructor platform-wide gets appended to every program's roster.
    if (needsStudents) {
      const trackSlugSet = new Set(programTrackSlugs);
      const have = new Set(allStudents.map((s) => s.id));
      const missingIds = Array.from(
        new Set(
          [
            ...(rosterCourseSlug
              ? studentTracks.filter((e) => e.track_slug === rosterCourseSlug)
              : studentTracks),
            ...instructorTracks.filter((e) => trackSlugSet.has(e.track_slug)),
          ]
            .map((e) => e.student_id)
            .filter((id) => !have.has(id)),
        ),
      );
      if (missingIds.length > 0) {
        const { data: extra } = await svc
          .from("students")
          .select(rosterColumns)
          .in("id", missingIds)
          .eq("is_test", false);
        allStudents = [
          ...allStudents,
          ...((extra ?? []) as unknown as typeof allStudents),
        ];
      }
    }
    myInstructorTracks = ((myInstrTracksRes.data ?? []) as { track_slug: string }[]).map(
      (r) => r.track_slug
    );

    // People tab: search-first. One capped page of matches (plus count
    // queries) is fetched here, scoped exactly as the old whole-roster
    // filtering was, so the roster never reaches the browser. Enrollments and
    // engagement are fetched for the people on screen only.
    let engagementRes = engagementResEarly;
    if (isPeopleTab) {
      const peopleQuery = parsePeopleQuery(
        { q: peopleQ, role: peopleRole, track: peopleTrack },
        // Only courses the actor may see are valid filters (grant and
        // instructor narrowing), so a hand-edited URL can't widen the scope.
        peopleVisibleTracks(program.tracks.map((t) => t.slug), grantTrackScope, userRole === "instructor" ? myInstructorTracks : []),
      );
      const trackScope = peopleTrackScope(grantTrackScope, userRole === "instructor" ? myInstructorTracks : []);
      const result = await searchPeople(
        svc,
        { programIds, programTrackSlugs, trackScope, actorId },
        peopleQuery,
      );
      allStudents = result.students;
      studentTracks = result.studentTracks;
      instructorTracks = result.instructorTracks;

      // Pending (allowlisted/invited, no account) people follow the same
      // rule: searchable, capped, counted. Managers only: instructors are
      // view-only on their course's roster and can't act on invites.
      const pending =
        canManageStudents(userRole) || isMasterEmail(actorEmail)
          ? await searchPendingPeople(
              program.tracks.map((t) => t.slug),
              peopleQuery,
              // Same small default as the account rows when nothing is typed.
              result.mode === "default" ? RECENT_LEARNER_CAP : undefined,
            )
          : { people: [] as PendingPerson[], total: 0, invited: 0, allowlisted: 0 };
      pendingPeople = pending.people;
      peopleView = {
        query: peopleQuery,
        mode: result.mode,
        shown: result.students.length,
        total: result.total,
        pageCap: PAGE_CAP,
        recentCap: RECENT_LEARNER_CAP,
        pendingShown: pending.people.length,
        pendingTotal: pending.total,
        counts: { ...result.counts, invited: pending.invited, allowlisted: pending.allowlisted },
      };
      if (needsEngagement && result.students.length > 0) {
        engagementRes = await fetchEngagementRows(
          svc,
          programTrackSlugs,
          result.students.map((st) => st.id),
        );
      }
    }
    publicSurveyStats = publicStatsRes;

    alumniEnrollments = (alumniRes.data ?? []) as { track_slug: string; email: string; source: string }[];

    // Compute engagement scores only when the active tab needs them.
    if (engagementRes) {
      const [attendanceRes, submissionsRes, reflectionsRes, videoRes] = engagementRes;
      const attendanceRows = (attendanceRes.data ?? []) as { student_id: string; track: string; week_number: number }[];
      const submissionRows = (submissionsRes.data ?? []) as { student_id: string; track_slug: string; week_number: number }[];
      const reflectionRows = (reflectionsRes.data ?? []) as { student_id: string; track_slug: string; week_number: number }[];
      const videoRows = (videoRes.data ?? []) as { user_id: string; track_slug: string; week_number: number }[];

      // Denominator per LEARNER: units held so far across the courses they're
      // enrolled in. Scoring everyone against the longest course in the
      // program made a 6-day Home for the Summer learner with perfect
      // attendance read 8/25 (6 of Security+'s 19). Audit 2026-08-18, F17.
      const lengths = await (trackLengthsPromise ?? resolveTrackLengths());
      const heldForStudent = (id: string): number => {
        let held = 0;
        for (const st of studentTracks) {
          if (st.student_id !== id) continue;
          held += lengths.get(st.track_slug)?.heldUnits ?? 0;
        }
        return Math.max(held, 1);
      };

      // Canonical engagement (docs/analytics-plan.md): the four did-the-work
      // signals, each worth up to 25 pts → /100. Video replaces the old tutor
      // term so self-paced tracks aren't structurally under-scored.
      const staffCohortSlugs = new Set(program.tracks.filter((t) => t.staffCohort).map((t) => t.slug));
      const learnerIds = new Set(
        studentTracks.filter((st) => staffCohortSlugs.has(st.track_slug)).map((st) => st.student_id),
      );
      for (const s of allStudents) {
        // Staff cohort enrollees are learners on that course (test rows are already excluded).
        if ((s.role !== "student" || s.is_staff) && !learnerIds.has(s.id)) continue;
        const att = new Set(attendanceRows.filter((r) => r.student_id === s.id).map((r) => `${r.track}-${r.week_number}`)).size;
        const sub = new Set(submissionRows.filter((r) => r.student_id === s.id).map((r) => `${r.track_slug}-${r.week_number}`)).size;
        const ref = new Set(reflectionRows.filter((r) => r.student_id === s.id).map((r) => `${r.track_slug}-${r.week_number}`)).size;
        const vid = new Set(videoRows.filter((r) => r.user_id === s.id).map((r) => `${r.track_slug}-${r.week_number}`)).size;

        const denom = heldForStudent(s.id);
        const attScore = Math.min((att / denom) * 25, 25);
        const subScore = Math.min((sub / denom) * 25, 25);
        const refScore = Math.min((ref / denom) * 25, 25);
        const vidScore = Math.min((vid / denom) * 25, 25);

        engagementScores[s.id] = {
          total: Math.round(attScore + subScore + refScore + vidScore),
          attendance: att,
          submissions: sub,
          reflections: ref,
          videos: vid,
        };
      }
    }
    } // end !isDashboardlessProgram

    // These five are independent of each other and were awaited one after the
    // other, so a tab that needs two of them paid two round trips of latency
    // before rendering. Each still runs only under the same condition it
    // always did; they just no longer queue behind each other.
    const [unviewedRes, llRes, insightsRes, analyticsRes, coursesRes, locationsRes, courseContentRes] = await Promise.all([
      isHomeTab && canAccessAdminPanel(userRole)
        ? svc
            .from("assessment_results")
            .select("*", { count: "exact", head: true })
            .is("facilitator_viewed_at", null)
        : Promise.resolve(null),
      canAccessAdminPanel(userRole) && needsLunchLearns
        ? svc
            .from("lunch_learns")
            .select("id, title, presenter, recording_url, description, recorded_at")
            .order("recorded_at", { ascending: false })
        : Promise.resolve(null),
      canViewInsights(userRole) && needsInsightsData
        ? buildInsightsData(programIds, aggregatedSlugs)
        : Promise.resolve(null),
      canViewInsights(userRole) && needsAnalyticsData
        ? getEngagementAnalytics(analyticsCourse).catch(() => null)
        : Promise.resolve(null),
      canViewInsights(userRole) && needsCoursesData
        ? getCoursesAnalytics().catch(() => null)
        : Promise.resolve(null),
      canViewInsights(userRole) && needsAnalyticsData
        ? getLocationsData().catch(() => null)
        : Promise.resolve(null),
      canAccessAdminPanel(userRole) && activeTrackForFetch
        ? getCourseContent(program.slug, activeTrackForFetch.slug).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (unviewedRes) unviewedAssessments = unviewedRes.count ?? 0;
    if (llRes) lunchLearnRecordings = (llRes.data ?? []) as LunchLearnRow[];
    if (insightsRes) insightsData = insightsRes;
    if (analyticsRes) analyticsData = analyticsRes;
    if (coursesRes) coursesData = coursesRes;
    if (locationsRes) locationsData = locationsRes;
    if (courseContentRes) courseContent = courseContentRes;

    // Scoping note for the three above: Survey Insights, Engagement and
    // Courses are all scoped to the CURRENT program (via programIds /
    // analyticsCourse), for super-admins too — no cross-program firehose, and
    // the cohort dropdown only lists this program's cohorts. The BCC-wide
    // Overview strip on Analytics is scoped separately, and
    // Insights uses the same assembly as the PDF export so screen and PDF
    // never drift.

    // Enrolled + active per course for the course-picker list. Computed here
    // rather than on the client, which only has program-scoped students and a
    // browsing timestamp: that undercounts the roster (learners whose
    // students.program_id points at another program) and reports a live Zoom
    // camp as "0 active". Same signals as getCourseEngagement, so the list and
    // the course Overview agree.
    // Only the home course picker reads these stats, and a course tab no longer
    // holds the whole roster to seed them from.
    courseStats = !isHomeTab
      ? {}
      : courseStatsPromise
      ? await courseStatsPromise
      : await getCourseRosterStats(programTrackSlugs, new Date(), {
          enrollments: studentTracks,
          students: allStudents,
        }).catch(() => ({}));

    // Per-course engagement snapshot for the open course tab — the admin
    // feedback loop on the learner streak cards. Only the active course's
    // aggregates are fetched.
    if (isTrackTab) {
      const t = program.tracks.find((tk) => tk.slug === effectiveTab);
      if (t) {
        // Per-learner attendance for the roster badge. Keyed on week+session,
        // not week alone — a course meeting twice a week would otherwise read
        // 100% for someone who only ever comes on Tuesdays. "Held" is derived
        // from check-ins, since the schedule can't say a session actually ran.
        // The roster badge and the engagement snapshot describe the same
        // course but need nothing from each other, so they go together.
        const [attRes, engagementSnapshot] = await activeTrackStatsPromise!;
        const attRows = attRes.data;
        const held = new Set(
          (attRows ?? []).map((r) => `${r.week_number}-${r.session_number}`),
        ).size;
        if (held > 0) {
          const perLearner = new Map<string, Set<string>>();
          for (const r of attRows ?? []) {
            if (!perLearner.has(r.student_id)) perLearner.set(r.student_id, new Set());
            perLearner.get(r.student_id)!.add(`${r.week_number}-${r.session_number}`);
          }
          attendanceRates = { held, attended: {} };
          for (const [id, set] of perLearner) attendanceRates.attended[id] = set.size;
        }
        courseEngagement = engagementSnapshot;
        // Pre-start, "3/16 active · 12 idle" reads as failure when it's a full
        // roster waiting on day one — lead with enrollment instead.
        if (courseEngagement && resolveTrackPhase(t) === "upcoming") {
          courseEngagement = {
            ...courseEngagement,
            upcoming: true,
            startLabel: t.startDateTbd ? null : formatCohortDate(t.startDate),
          };
        }
      }
    }
  }

  // Programs the "No program selected" screen can offer.
  //
  // A super-admin gets all of them. A cross-program admin (Jihan, Linda) gets
  // the ones they were actually granted plus their home program — the picker was
  // gated on canSwitchPrograms, i.e. super_admin only, so a grant-holder landing
  // on that screen saw the empty version with no way out, even though the user
  // menu would have offered them a switcher elsewhere.
  let switchablePrograms: { slug: string; name: string }[] = [];
  if (canSwitchPrograms(userRole)) {
    switchablePrograms = await filterProgramsForViewer([
      ...getJoinablePrograms().map((p) => ({ slug: p.slug, name: p.name })),
      ...(await (dynamicProgramsPromise ?? listDynamicPrograms())),
    ]);
  } else if (canAccessAdminPanel(userRole) && actorId) {
    const granted = new Set(await getGrantedProgramSlugs(actorId));
    const { data: me } = await createServiceClient()
      .from("students")
      .select("programs(slug)")
      .eq("id", actorId)
      .maybeSingle();
    const home = (Array.isArray(me?.programs) ? me?.programs[0] : me?.programs) as
      | { slug: string }
      | undefined;
    if (home?.slug) granted.add(home.slug);
    switchablePrograms = await filterProgramsForViewer([
      ...getJoinablePrograms().map((p) => ({ slug: p.slug, name: p.name })),
      ...(await (dynamicProgramsPromise ?? listDynamicPrograms())),
    ]).then((ps) => ps.filter((p) => granted.has(p.slug)));
  }

  // Platform auth surveys (e.g. the Security+ midpoint check-in) live outside
  // program.surveys, so building this list from the program config alone left
  // the course Surveys tab empty even after a cohort had answered.
  const surveyConfigs = Array.from(
    new Map(surveyList.map((s) => [s.id, s])).values(),
  ).map((s) => ({
    id: s.id,
    title: s.title,
    // Which tracks opt out — the per-track Surveys tab hides these, so a
    // Security+ instructor isn't offered AI Fundamentals surveys.
    skipForTracks: s.skipForTracks,
    // Which tracks the survey is FOR — those always list it, even at zero
    // responses, so an admin can watch a fresh survey fill in.
    appliesToTracks: s.appliesToTracks,
    appliesToPrograms: s.appliesToPrograms,
  }));

  // Public surveys tied to a track (e.g. network-plus-post → Network+).
  // Fetched only when an admin is viewing a track-scoped tab — keeps the
  // home/people/etc tabs unaffected by the extra query.
  let activeTrack: typeof program.tracks[0] | undefined;
  let activeTrackPublicSurveyIds: string[] = [];
  let trackPublicSurveys: { id: string; title: string; count: number }[] = [];
  // Auth surveys this course's enrolled students have actually answered.
  // null = not a track tab (no filtering). The course Surveys tab is an
  // insights list, and the old opt-out (skipForTracks) rule surfaced every
  // program survey under every course — an unrelated survey has no business
  // there, and with zero responses there'd be nothing to view anyway.
  let trackAnsweredSurveyIds: string[] | null = null;
  /** Enrolled LEARNERS in the open course — the denominator for response rate. */
  let trackEnrolledCount = 0;
  // Latest session's pulse (exit survey) completion, for the Surveys tab row.
  let trackPulseLatest: { week: number; session: number; answered: number; enrolled: number } | null = null;
  /** survey id → distinct learners from this course who answered it. */
  let trackSurveyRespondents: Record<string, number> = {};
  /** This course's practice exams + how many enrolled learners attempted. */
  const trackExams: { id: string; title: string; attempted: number }[] = [];

  if (isSupabaseConfigured()) {
    activeTrack = isTrackTab
      ? program.tracks.find((t) => t.slug === effectiveTab)
      : undefined;
    activeTrackPublicSurveyIds = activeTrack?.publicSurveys ?? [];
    if (activeTrack) {
      // Learners only — staff hold enrollments so they can see a course, and
      // counting them would make a response rate read low for a class that
      // fully responded. Same filter the completion rate uses.
      const learnerIds = new Set(
        allStudents
          .filter((s) => activeTrack!.staffCohort || (s.role === "student" && !s.is_staff))
          .map((s) => s.id),
      );
      const trackStudentIds = Array.from(
        new Set(
          studentTracks
            .filter((e) => e.track_slug === activeTrack!.slug)
            .map((e) => e.student_id)
            .filter((id) => learnerIds.has(id)),
        ),
      );
      trackEnrolledCount = trackStudentIds.length;
      if (activeTrack.exitSurveyEnabled) {
        const pulse = await loadExitSurveyCompletion(createServiceClient(), activeTrack.slug);
        trackPulseLatest = pulse.at(-1) ?? null;
      }
      const surveyIds = Array.from(new Set(surveyList.map((sv) => sv.id)));
      if (trackStudentIds.length > 0 && surveyIds.length > 0) {
        const { data: answered } = await createServiceClient()
          .from("survey_responses")
          .select("survey_type, student_id")
          .in("survey_type", surveyIds)
          .in("student_id", trackStudentIds);
        trackAnsweredSurveyIds = Array.from(
          new Set((answered ?? []).map((r) => r.survey_type as string)),
        );
        // Distinct respondents per survey. THE number this page was missing:
        // "15 of 16 answered the pre-survey, 1 of 16 answered the post" is how
        // you notice a cohort never came back — AI Fundamentals sat at 15-vs-1
        // for weeks with nothing anywhere saying so.
        const byS = new Map<string, Set<string>>();
        for (const r of answered ?? []) {
          const id = r.survey_type as string;
          if (!byS.has(id)) byS.set(id, new Set());
          byS.get(id)!.add(r.student_id as string);
        }
        trackSurveyRespondents = Object.fromEntries(
          Array.from(byS, ([id, set]) => [id, set.size]),
        );
      } else {
        trackAnsweredSurveyIds = [];
      }
      // Practice exams sit in the same Surveys list as peer rows, so they
      // carry the same participation shape: distinct enrolled learners with a
      // submitted attempt.
      // One query for every exam on the course, not one per exam in sequence —
      // a course with four practice exams paid four round trips here.
      const exams = examsForTrack(activeTrack.slug);
      const attemptsByExam = new Map<string, Set<string>>();
      if (exams.length > 0 && trackStudentIds.length > 0) {
        const { data: att } = await createServiceClient()
          .from("exam_attempts")
          .select("exam_id, student_id")
          .in("exam_id", exams.map((e) => e.id))
          .not("submitted_at", "is", null)
          .in("student_id", trackStudentIds);
        for (const r of att ?? []) {
          const id = r.exam_id as string;
          if (!attemptsByExam.has(id)) attemptsByExam.set(id, new Set());
          attemptsByExam.get(id)!.add(r.student_id as string);
        }
      }
      for (const exam of exams) {
        trackExams.push({ id: exam.id, title: exam.title, attempted: attemptsByExam.get(exam.id)?.size ?? 0 });
      }
    }
    const publicSurveyCounts = activeTrackPublicSurveyIds.length > 0
      ? await getPublicSurveyCountsByType(activeTrackPublicSurveyIds).catch((e) => {
          console.error("getPublicSurveyCountsByType failed:", e);
          return [] as { survey_type: string; count: number }[];
        })
      : [];
    trackPublicSurveys = activeTrackPublicSurveyIds.map((id) => {
      const cfg = PLATFORM_PUBLIC_SURVEYS[id];
      const stat = publicSurveyCounts.find((r) => r.survey_type === id);
      return {
        id,
        title: cfg?.title ?? id,
        count: stat?.count ?? 0,
      };
    });
  }

  // Serialize track configs for the client component. Home/insights/lunch-learn
  // tabs only show track cards (basic metadata + enrollment counts), not the
  // week/session details. Skipping weeks for those tabs reduces serialized
  // payload dramatically — ~200 weeks + ~400 sessions objects for a typical
  // 5-track, 10-week, 2-session program.
  const needsFullTrackConfig = isTrackTab || effectiveTab === "students" || effectiveTab === "student-work" || effectiveTab === "attendance" || stackAnalytics;
  const allTracks = program.tracks.map((t) => {
    const base = {
      slug: t.slug,
      name: t.name,
      shortName: t.shortName,
      description: t.description,
      type: t.type,
      totalWeeks: t.totalWeeks,
      // Correct current unit for day-gated camps (advances by comingSoonUntil,
      // not the 7-day cycle). Computed here where the full config with weeks[]
      // is available; the admin tabs/attendance default to it instead of
      // computeCurrentWeek, which pins at Day 1 all camp.
      currentUnit: resolveCurrentUnit(t),
      // Which headline number is honest for this course: enrolled before it
      // starts, active while it runs, completion once it's over.
      phase: resolveTrackPhase(t),
      unitLabel: t.unitLabel,
      selfPaced: t.selfPaced,
      sessionsPerWeek: t.sessionsPerWeek,
      instructor: t.instructor,
      companionOf: t.companionOf,
      sessionTimes: t.sessionTimes,
      startDate: t.startDate,
      startDateTbd: t.startDateTbd,
      lastSessionDayOffset: t.lastSessionDayOffset,
      weekSummaries: t.weekSummaries,
      defaultReflectionPrompts: t.defaultReflectionPrompts,
      submissionsEnabled: t.submissionsEnabled,
      reflectionsEnabled: t.reflectionsEnabled,
      exitSurveyEnabled: t.exitSurveyEnabled,
      staffCohort: t.staffCohort,
      sequentialGating: t.sequentialGating,
      officeHours: t.officeHours ?? [],
    };
    if (needsFullTrackConfig) {
      return {
        ...base,
        weeks: t.weeks.map((w) => ({
          week: w.week,
          title: w.title,
          icon: w.icon,
          sessions: w.sessions.map((s) => ({ title: s.title })),
          submissionPrompts: w.submissionPrompts,
        })),
      };
    }
    return { ...base, weeks: [] };
  });

  // Catalyst is an umbrella that aggregates other programs' tracks (Forte's
  // ai-literacy, etc.). In the program-first admin, show only Catalyst's OWN
  // courses here — the aggregated ones are managed under their home program.
  const ownTracks =
    program.slug === "catalyst"
      ? allTracks.filter((t) => {
          const home = getHomeProgramForTrack(t.slug);
          return !home || home.slug === "catalyst";
        })
      : allTracks;

  // Drop courses the super-admin has hidden via Manage Courses — they vanish
  // from the admin home (and catalog) but keep all data and are one click to
  // restore. Works for hardcoded and DB courses alike.
  const hiddenSlugs = await hiddenSlugsPromise;
  const visibleTracks = ownTracks.filter((t) => !hiddenSlugs.has(t.slug));

  // THIS program's hidden courses: feeds the Hidden list on the Courses tab and
  // the "every course is hidden" empty state.
  //
  // It canNOT be derived from ownTracks/visibleTracks: getProgram() has ALREADY
  // dropped hidden courses. Re-resolve the program unfiltered instead, and only
  // where it is shown. Static programs resolve through their config; an
  // admin-created org through fetchDynamicProgram (getProgramBySlug would fall
  // back to Catalyst for an unknown slug and hand back Catalyst's courses).
  let hiddenCourses: HiddenCourse[] = [];
  if (visibleTracks.length === 0 || (isHomeTab && canManageStudents(userRole))) {
    const isStatic = getEveryProgramConfig().some((p) => p.slug === program.slug);
    const full = isStatic
      ? await getProgramWithOverrides(program.slug)
      : await fetchDynamicProgram(program.slug);
    if (full) {
      hiddenCourses = hiddenCoursesFor(
        program.slug,
        full.tracks,
        hiddenSlugs,
        (slug) => getHomeProgramForTrack(slug)?.slug,
      );
    }
  }

  // A course-scoped grant confines someone to the named courses inside a
  // program they don't otherwise belong to — the same narrowing instructors
  // get from their assignments, just sourced from the grant.
  const grantScopedTracks = grantTrackScope
    ? visibleTracks.filter((t) => grantTrackScope.includes(t.slug))
    : visibleTracks;

  // Instructors only see their assigned tracks
  const tracks = userRole === "instructor" && myInstructorTracks.length > 0
    ? grantScopedTracks.filter((t) => myInstructorTracks.includes(t.slug))
    : grantScopedTracks;

  // One row per course on Analytics > Surveys: how many surveys it carries and
  // whether any need a login. Same assignment rule as the course Surveys tab
  // (a survey lists under the courses or programs it names), plus the public
  // surveys the course config lists. Counts come from the live course records.
  const courseSurveySummary = tracks.map((t) => {
    const home = t.companionOf ?? t.slug;
    const authCount = surveyConfigs.filter((sv) => {
      if (sv.skipForTracks?.includes(home)) return false;
      if (!sv.appliesToTracks?.length && !sv.appliesToPrograms?.length) return false;
      return (
        (sv.appliesToTracks ?? []).some((x) => x === t.slug || x === home) ||
        (sv.appliesToPrograms ?? []).includes(program.slug)
      );
    }).length;
    const publicCount = program.tracks.find((x) => x.slug === t.slug)?.publicSurveys?.length ?? 0;
    return { slug: t.slug, name: t.name, surveyCount: authCount + publicCount, loginRequired: authCount > 0 };
  });

  // Instructors see only the PEOPLE in their own courses, not the whole
  // program roster. Without this, the People and Attendance tabs listed every
  // student in the program (tracks were scoped above, students weren't).
  // Enrollments are trimmed to the same tracks so nothing else re-derives the
  // full picture from them.
  // Same for a course-scoped grant: courses were narrowed above, so narrow the
  // people and enrollments too or the roster still lists the whole program.
  if (grantTrackScope) {
    const scope = new Set(grantTrackScope);
    const visibleIds = new Set(
      studentTracks.filter((e) => scope.has(e.track_slug)).map((e) => e.student_id),
    );
    if (actorId) visibleIds.add(actorId);
    allStudents = allStudents.filter((s) => visibleIds.has(s.id));
    studentTracks = studentTracks.filter((e) => scope.has(e.track_slug));
    instructorTracks = instructorTracks.filter((e) => scope.has(e.track_slug));
  }

  if (userRole === "instructor" && myInstructorTracks.length > 0) {
    const myTrackSet = new Set(myInstructorTracks);
    const visibleIds = new Set(
      studentTracks
        .filter((e) => myTrackSet.has(e.track_slug))
        .map((e) => e.student_id),
    );
    if (actorId) visibleIds.add(actorId);
    allStudents = allStudents.filter((s) => visibleIds.has(s.id));
    studentTracks = studentTracks.filter((e) => myTrackSet.has(e.track_slug));
  }

  // Pre-launch checks for courses whose start date is near (2 weeks before
  // through 2 days after). Live on every load, so launch-morning triage is one
  // refresh instead of hand-run queries across three tools.
  const launchReadiness: Record<string, ReadinessCheck[]> = await getLaunchReadinessMany(
    tracks.filter((t) => isInLaunchWindow(t.startDate, t.startDateTbd)).map((t) => t.slug),
  );

  // Needs-you list for the course being viewed only: three small queries per
  // course, so computing it for every tab would tax every admin page load.
  const courseNeeds: Record<string, CourseSidebar> = {};
  const isCourseView = tracks.some((t) => t.slug === effectiveTab);
  if (isCourseView) courseNeeds[effectiveTab] = await getCourseSidebar(effectiveTab);

  // Overview strip on Analytics: super-admins only (the old standalone
  // Overview page was gated by canSwitchPrograms), so admins gain nothing new.
  const overviewPanel: React.ReactNode =
    (effectiveTab === "analytics" || stackAnalytics) && canSwitchPrograms(userRole) ? <OverviewPanel /> : null;

  // Signups sub-view of the course Students dropdown: rendered here (server)
  // because it reads four registration sources, then handed to the client view.
  // Managers only, same gate as the standalone Signups page.
  let signupsPanel: React.ReactNode = null;
  if (isCourseView && initialStudentSubView === "signups" && canManageStudents(userRole)) {
    const actor = await requireManager();
    const allowedTracks = await allowedTrackSlugsForActor(actor, actor.svc);
    const data = await loadSignups(allowedTracks, effectiveTab);
    const model = await computeCourseSignups(data, effectiveTab, signupsSession);
    signupsPanel = (
      <SignupsPanel
        model={model}
        summary
        sessionHref={(id) =>
          `/dashboard/admin?tab=${encodeURIComponent(effectiveTab)}&view=students&sub=signups${id ? `&session=${encodeURIComponent(id)}` : ""}`
        }
      />
    );
  }

  return (
    <div className={`mx-auto w-full max-w-2xl ${isCourseView ? "md:max-w-5xl lg:max-w-6xl" : "md:max-w-5xl"} space-y-6 px-4 sm:px-8 md:px-5 py-8`}>
      <AdminTabs
        cohorts={allCohorts}
        students={allStudents}
        tracks={tracks}
        launchReadiness={launchReadiness}
        courseNeeds={courseNeeds}
        trackExams={trackExams}
        studentTracks={studentTracks}
        instructorTracks={instructorTracks}
        programSlug={program.slug}
        surveyConfigs={surveyConfigs}
        courseSurveySummary={courseSurveySummary}
        trackPublicSurveys={trackPublicSurveys}
        trackAnsweredSurveyIds={trackAnsweredSurveyIds}
        trackEnrolledCount={trackEnrolledCount}
        trackPulseLatest={trackPulseLatest}
        trackSurveyRespondents={trackSurveyRespondents}
        userRole={userRole}
        isMaster={isMasterEmail(actorEmail)}
        assignableRoles={assignableRoles(userRole, isMasterEmail(actorEmail))}
        engagementScores={engagementScores}
        courseStats={courseStats}
        initialTab={initialTab}
        stackAnalytics={stackAnalytics}
        initialTrackView={initialTrackView}
        initialStudentSubView={initialStudentSubView}
        signupsPanel={signupsPanel}
        overviewPanel={overviewPanel}
        lunchLearnRecordings={lunchLearnRecordings}
        insightsData={insightsData}
        switchablePrograms={switchablePrograms}
        hiddenCourses={hiddenCourses}
        analyticsData={analyticsData}
        analyticsCourse={analyticsCourse}
        locationsData={locationsData}
        courseContent={courseContent}
        coursesData={coursesData}
        courseEngagement={courseEngagement}
        attendanceRates={attendanceRates}
        pendingPeople={pendingPeople}
        peopleView={peopleView}
        alumniEnrollments={alumniEnrollments}
        unviewedAssessments={unviewedAssessments ?? 0}
      />
    </div>
  );
}

type EngagementQueryResults = [
  { data: unknown[] | null },
  { data: unknown[] | null },
  { data: unknown[] | null },
  { data: unknown[] | null },
];

/**
 * The four did-the-work signals behind the engagement score. `studentIds`
 * narrows them to the people on screen (People tab); omitted, they cover the
 * whole program (course tabs score a full roster).
 */
async function fetchEngagementRows(
  svc: ReturnType<typeof createServiceClient>,
  programTrackSlugs: string[],
  studentIds?: string[],
): Promise<EngagementQueryResults> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const only = (q: any, col: string): PromiseLike<{ data: unknown[] | null }> =>
    studentIds ? q.in(col, studentIds) : q;
  return Promise.all([
    // Scoped by track slug (globally unique), not program_id stamp:
    // activity recorded under another program's id (apex-domain flows
    // stamp Catalyst) still belongs to this program's courses.
    only(svc.from("attendance").select("student_id, track, week_number").in("track", programTrackSlugs), "student_id"),
    only(svc.from("submissions").select("student_id, track_slug, week_number").in("track_slug", programTrackSlugs).not("submitted_at", "is", null), "student_id"),
    only(svc.from("reflections").select("student_id, track_slug, week_number").in("track_slug", programTrackSlugs).not("submitted_at", "is", null), "student_id"),
    // Video is a did-the-work engagement signal (self-paced tracks have
    // no attendance); tutor chat was ACTIVITY, not engagement, so it no
    // longer feeds the score.
    only(svc.from("week_progress").select("user_id, track_slug, week_number").in("track_slug", programTrackSlugs).not("video_watched_at", "is", null), "user_id"),
  ]);
}

/**
 * Cross-request TTL cache for the program-slugs-to-UUIDs lookup. Program
 * UUIDs never change, so this is safe to cache and saves one Supabase
 * round-trip per admin page navigation.
 *
 * IMPORTANT: only cache non-empty results. An empty result is almost
 * always transient (cold-start auth race, RLS context not yet warm) and
 * caching it for 60 seconds was making the admin home read "0 students
 * across every track" for up to a minute after a deploy. Re-query on the
 * next request instead.
 */
const _progIdCache = new Map<string, { data: { id: string; slug: string }[]; ts: number }>();
async function getCachedProgramIds(
  slugs: string[],
): Promise<{ id: string; slug: string }[]> {
  const key = slugs.sort().join(",");
  const cached = _progIdCache.get(key);
  if (cached && Date.now() - cached.ts < 60_000) return cached.data;
  const svc = createServiceClient();
  const { data, error } = await svc
    .from("programs")
    .select("id, slug")
    .in("slug", slugs);
  const result = (data ?? []) as { id: string; slug: string }[];
  if (error || result.length === 0) {
    if (error) console.error("[admin] getCachedProgramIds query failed:", error);
    return result;
  }
  _progIdCache.set(key, { data: result, ts: Date.now() });
  return result;
}
