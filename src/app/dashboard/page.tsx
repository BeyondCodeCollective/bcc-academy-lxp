import { redirect } from "next/navigation";
import { LearningHome } from "@/components/bcc/learning-home";
import { after } from "next/server";
import { cookies, headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { createClient, createServiceClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { computeCurrentWeek, trackHasStarted, easternDayKey, formatCohortDate } from "@/lib/utils";
import { numberedUnitCount, unitDisplayMap } from "@/lib/programs/unit-display";
import Link from "next/link";
import { WelcomeVideo } from "@/components/welcome-video";
import { OnboardingForm } from "@/components/onboarding-form";
import { LunchLearnHub } from "@/components/lunch-learn-hub";
import { sendsAdminHome, usesLunchLearnHub } from "@/lib/dashboard-home";
import { TrackGrid } from "@/components/track-grid";
import { getProgram, getProgramWithOverrides, resolveHomeProgramSlug } from "@/lib/programs/server";
import { getViewerBrandSlugs } from "@/lib/programs/brand-server";
import { buttonClass } from "@/components/ui";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import type { ProgramConfig, TrackConfig } from "@/lib/programs/types";
import { canAccessAdminPanel, canManageStudents } from "@/lib/roles";
import { visibleCourseSlugs } from "@/lib/dashboard-visibility";
import { getSessionContext } from "@/lib/auth/session";
import { getPreviewTrackSlug, getPreviewTrackSlugs, LUNCH_LEARN_PREVIEW_SLUG } from "@/lib/auth/preview-mode";
import { resolveCurrentUser } from "@/lib/current-user";
import { getEnrolledTracks, collapseCompanionSlugs } from "@/lib/enrollment";
import { getHiddenTrackSlugs } from "@/lib/programs/hidden";
import { WeekIcon } from "@/components/week-icon";
import { DashboardBento } from "@/components/dashboard-bento";
import { NextUpPanel } from "@/components/next-up-panel";
import { touchpointCandidates, resolveTouchpoint } from "@/lib/course-touchpoint";
import { isTutorAvailable } from "@/lib/programs";
import { programHasResources } from "@/lib/resources";
import { MyProgressCard, type MyProgressCardProps } from "@/components/my-progress-card";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { getLearnerProgress } from "@/lib/learner-progress";
import { HomeBand } from "@/components/home-band";
import { scheduledSessions, nextSession, weekRail, bandSentence } from "@/lib/home-band";
import { BCC_INTAKE_SURVEY_ID, surveySkippedForTracks, surveyTargetsLearner } from "@/lib/surveys/platform";
import { isSurveyEnabledForLearner } from "@/lib/surveys/features";
import { isMasterEmail, isStaffEmail } from "@/lib/auth/admins";
import { administersProgram } from "@/lib/auth/program-access";
import { runningLearnerCourse } from "@/lib/auth/learner-first";
import { completePendingSetup } from "@/lib/auth/deferred-setup";
import { heldChecklistTrackSlug } from "@/lib/onboarding/held";
import { surveyWaitsForFirstSession, surveyNotOpenYet, hasAttendedAnySession } from "@/lib/onboarding/survey-timing";
import { isAssessmentEnabledForLearner } from "@/lib/assessment/features";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string; track?: string; view?: string }>;
}) {
  const { setup, track: joinTrack, view } = await searchParams;
  const program = await getProgram();
  // BCC hosts: "Your learning" is home for every learner. No redirect drops them into one course.
  const onBccHost = brandForHeaders(await headers()) === "bcc";

  // Staff users (BGC/BCC employees, not admins) see the Lunch & Learns hub
  // directly when they hit /dashboard — they have no tracks to land on, and
  // the L&L grid is their actual home. Admins still see the regular dashboard.
  const ctx = isSupabaseConfigured() ? await getSessionContext() : null;
  const role = ctx?.student?.role ?? "";
  const email = ctx?.student?.email ?? ctx?.userEmail ?? null;
  // Sign-up setup (enrollment, welcome email) for admin-panel roles runs here,
  // before the admin redirects below. It only ran in the learner render, so an
  // admin who registered for a course (Jaileen, Field Ready) was never enrolled.
  // Runs for everyone arriving with ?setup=1, so the landing below can open
  // the course they just joined.
  const adminSetupDone = setup === "1" && !!ctx?.userId;
  if (adminSetupDone && ctx?.userId) {
    await completePendingSetup(
      ctx.userId,
      email ?? "",
      program,
      joinTrack ?? null,
      ctx.student?.cohort_id,
      role,
      ctx.student?.welcome_seen_at,
    );
    // Same hold check the learner render ran after setup.
    if (!canAccessAdminPanel(role)) {
      const heldTrack = await heldChecklistTrackSlug(ctx.userId);
      if (heldTrack) redirect(`/dashboard/track/${heldTrack}`);
    }
  }
  // Admin-panel roles count as admins only in a program they actually run.
  // In another program's course (a Catalyst instructor in the Field Ready
  // staff cohort) they are a learner; sending them to /dashboard/admin there
  // bounced back here forever (the "blinking" login page).
  // Staff taking a current course (Field Ready staff cohort) land on the
  // student view of it (pre-survey first), not the admin panel or L&L hub. In another program's context,
  // switch-program repoints the cookie and opens the course.
  // Field Ready (weeks open one at a time) learners of any role: coming back
  // to bccacademy.io opens their current week, not the dashboard home.
  // Master accounts run the platform first: they land on the admin panel even
  // while taking a course, and reach it from the preview pill.
  const current = ctx?.userId && !isMasterEmail(email) ? await runningLearnerCourse(ctx.userId) : null;
  const learnerCourse =
    current &&
    (canAccessAdminPanel(role) || !!ctx?.student?.is_staff || setup === "1" || current.weekGated)
      ? current.slug
      : null;
  if (learnerCourse) {
    const home = await resolveHomeProgramSlug(learnerCourse);
    if (!onBccHost && home && home !== program.slug) {
      redirect(`/dashboard/switch-program?track=${encodeURIComponent(learnerCourse)}`);
    }
    // Arriving from sign-in or the confirmation email link (?setup=1): open
    // the course itself (pre-survey first), not the dashboard home.
    if (!onBccHost && (setup === "1" || current?.weekGated)) {
      redirect(`/dashboard/track/${encodeURIComponent(learnerCourse)}`);
    }
  }
  const adminHere =
    !learnerCourse &&
    canAccessAdminPanel(role) &&
    (!ctx?.userId ||
      (await administersProgram({ userId: ctx.userId, role, email, programSlug: program.slug })));
  const isAdmin = adminHere;
  // Staff flag: prefer the resolved students.is_staff (covers DB-listed staff on
  // mixed domains), falling back to the email check.
  const isStaff = ctx?.student?.is_staff ?? isStaffEmail(email);
  const previewSlugTop = await getPreviewTrackSlug(role);
  const previewingLunchLearns = previewSlugTop === LUNCH_LEARN_PREVIEW_SLUG;
  // Staff home is Lunch & Learns under Black Girls Code; also honor the Catalyst
  // umbrella so a staffer who lands there (host-driven program) still sees L&L,
  // never an empty learner dashboard.
  const isUmbrellaProgram =
    program.slug === "catalyst" || program.slug === "bcc-academy" || program.slug === "bgc";
  if (usesLunchLearnHub({ onBccHost, isAdmin, isStaff, isUmbrellaProgram, previewingLunchLearns })) {
    const firstName = ctx?.student?.first_name || "";
    return <LunchLearnHub isAdmin={false} firstName={firstName} />;
  }

  // Admins land on the admin panel, not the learner home — Home IS the admin
  // dashboard for staff. The learner "Your sessions" home is for enrolled
  // learners; admins see it by switching to student/preview mode (which sets
  // a preview slug, so this redirect doesn't fire).
  // Two homes on every host: admins get the admin home. On BCC hosts the avatar menu's
  // "Learner view" (?view=learner) shows an admin the learner dashboard instead.
  if (sendsAdminHome({ isAdmin, previewingCourse: !!previewSlugTop, onBccHost, view })) {
    redirect("/dashboard/admin");
  }

  if (onBccHost && ctx?.userId) {
    // Preview as student: the cookie must reach this home too, or picking a course changes nothing.
    const previewCourse = program.tracks.some((t) => t.slug === previewSlugTop) ? previewSlugTop : null;
    return <LearningHome userId={ctx.userId} email={email} firstName={ctx.student?.first_name ?? ""} previewSlug={previewCourse} isStaff={isStaff} />;
  }

  // Defense-in-depth: programs with no tracks (e.g. Catalyst marketing apex)
  // don't have a learner dashboard. Middleware normally redirects these off
  // /dashboard, but a cached response or misrouted request could still land
  // here with a student record from another program — which would render the
  // wrong UI.
  if (program.tracks.length === 0) {
    if (isAdmin) {
      redirect("/dashboard/admin");
    }
    // Marketing domain (bccacademy.io) has no tracks. If a non-admin
    // lands here without a program-override cookie, redirecting to "/"
    // creates an infinite loop (proxy sends authed users from "/" back
    // to "/dashboard"). ENROLLED learners self-heal through switch-program
    // (same as the layout — both must target the same place, because layout
    // and page redirects render concurrently and race; when this one won the
    // race it stranded a real learner on the login page, 2026-08-07).
    // Only the truly enrollment-less get the login page.
    if (program.slug === "marketing") {
      if (ctx?.userId) {
        const { data: enrollments } = await createServiceClient()
          .from("student_tracks")
          .select("track_slug")
          .eq("student_id", ctx.userId);
        // On a brand host only an in-brand enrollment heals (switch-program
        // refuses the rest, so redirecting there would loop).
        const brandSlugs = await getViewerBrandSlugs();
        for (const e of enrollments ?? []) {
          if (brandSlugs) {
            const home = await resolveHomeProgramSlug(e.track_slug);
            if (!home || !brandSlugs.has(home)) continue;
          }
          redirect(`/dashboard/switch-program?track=${encodeURIComponent(e.track_slug)}`);
        }
      }
      redirect("/login?status=not-enrolled");
    }
    const survey = program.surveys?.[0];
    redirect(survey ? `/survey/${survey.id}` : "/");
  }

  return (
    <div className="mx-auto w-full max-w-2xl md:max-w-5xl px-4 sm:px-8 md:px-5 py-8">
      <DashboardContent program={program} setup={adminSetupDone ? undefined : setup} joinTrack={joinTrack} adminHere={adminHere && !onBccHost} />
    </div>
  );
}

async function DashboardContent({
  program,
  setup,
  joinTrack,
  adminHere,
}: {
  program: ProgramConfig;
  setup?: string;
  joinTrack?: string;
  adminHere: boolean;
}) {
  const cookieStore = await cookies();
  const currentUser = await resolveCurrentUser(cookieStore);
  if (!currentUser) redirect("/");

  const firstName = currentUser.firstName;
  const userRole = currentUser.userRole;
  // BCC hosts never print the BCC Academy / program marketing name.
  const onBccHost = brandForHeaders(await headers()) === "bcc";
  const shownName = onBccHost ? "Beyond Code Collective" : program.name;
  let cohortName = program.defaultCohort.displayName;
  let cohortStartDate = program.defaultCohort.startDate;
  let noCohort = false;
  let needsOnboarding = false;
  let enrolledTrackSlugs: string[] = [];
  let learnerProgress: MyProgressCardProps | null = null;
  let pendingSurveys: { id: string; title: string; description: string }[] = [];
  // True when the learner's program defines a required course survey for them
  // (completed or not) — such learners never see the generic intake.
  let hasCourseSurvey = false;
  let assessmentEnabled = false;
  let activeAnnouncements: { id: string; message: string; track_slug: string | null; created_at: string }[] = [];
  let assessmentCompleted = false;
  // Enrollments whose track belongs to a different program than the current
  // session — e.g. a Forte AI Literacy student also enrolled in a Catalyst
  // track. Rendered as a separate course list with a program switch.
  let otherProgramCourses: {
    track: TrackConfig;
    programName: string;
  }[] = [];
  // Logged-in user id, hoisted for the "What's New" feed (built below, after
  // tracks resolve). Null for demo sessions.
  let feedUserId: string | null = null;
  // Tracks an INSTRUCTOR is actually assigned to teach (instructor_tracks).
  // null for everyone else. Instructors hold access_admin_panel, so before
  // this they fell into the admin branch below and saw every course in the
  // program — including rosters for cohorts they don't teach — which is the
  // opposite of the documented rule (CLAUDE.md: assigned tracks only).
  let instructorTrackSlugs: string[] | null = null;

  if (!currentUser.isDemo) {
    const ctx = await getSessionContext();
    if (!ctx) redirect("/");

    const { userId, student } = ctx;
    feedUserId = userId;

    // Assigned tracks, intersected with this program's courses further down.
    // Not filtered by program_id here: program.tracks is already the program's
    // course list, so the intersection does that job and this survives a
    // grant filed under a sibling program id.
    if (userRole === "instructor") {
      const svcForAssignments = createServiceClient();
      const { data: assigned } = await svcForAssignments
        .from("instructor_tracks")
        .select("track_slug")
        .eq("student_id", userId);
      instructorTrackSlugs = (assigned ?? []).map(
        (r) => (r as { track_slug: string }).track_slug,
      );
    }

    // Deferred setup: cohort, track enrollment, survey claims, welcome email
    // runs on first dashboard paint after login instead of blocking the callback.
    // Triggered by ?setup=1 in the redirect URL from the auth callback — naturally
    // one-time (no persistence on client-side nav or refresh).
    if (setup === "1") {
      await completePendingSetup(
        userId,
        currentUser.email ?? "",
        program,
        joinTrack ?? null,
        student?.cohort_id,
        student?.role ?? "student",
        student?.welcome_seen_at,
      );
      // A held-checklist learner's FIRST render races the layout's
      // confinement gate: completePendingSetup created the enrollment just
      // now, AFTER the layout checked and saw none — so a fresh MASS signup
      // landed on the open dashboard instead of their checklist. Re-check
      // now that the enrollment exists.
      if (!canAccessAdminPanel(student?.role ?? "")) {
        const heldTrack = await heldChecklistTrackSlug(userId);
        if (heldTrack) redirect(`/dashboard/track/${heldTrack}`);
      }
    }

    const { cohorts: cohort, cohort_id: cohortId } = student ?? {};
    const hasCohortId = !!cohortId;

    const welcomeDone = !!student?.welcome_seen_at;
    needsOnboarding = !welcomeDone;

    const rawPreviewSlugs = await getPreviewTrackSlugs(userRole);
    const previewSlugs = rawPreviewSlugs.filter((s) =>
      program.tracks.some((t) => t.slug === s),
    );
    const previewSlug = previewSlugs.length > 0;
    const isAdminUser = canAccessAdminPanel(userRole) && !previewSlug && !onBccHost;

    // Only non-admin students need Supabase queries — admins see none of
    // this data (cohort, enrollment, surveys, announcements).
    if (!isAdminUser) {
      const supabase = await createClient();

      const [defaultCohortRes, enrolledTracks, completedSurveysRes, allTrackRowsRes] = await Promise.all([
        hasCohortId
          ? Promise.resolve({ data: null })
          : supabase
              .from("cohorts")
              .select("id")
              .order("created_at", { ascending: true })
              .limit(1)
              .maybeSingle(),
        getEnrolledTracks(supabase, userId, program),
        supabase
            .from("survey_responses")
            .select("survey_type")
            .eq("student_id", userId)
            .not("completed_at", "is", null),
        supabase
            .from("student_tracks")
            .select("track_slug")
            .eq("student_id", userId),
      ]);

      // Backfill a missing cohort_id. Two reasons this never worked: the
      // builder was voided, so it issued no request at all; and the anon
      // client can't update `students` anyway (RLS grants UPDATE to admins
      // only). Use the service client inside after(), matching how
      // deferred-setup.ts writes the same column.
      if (!hasCohortId && defaultCohortRes.data) {
        const cohortId = defaultCohortRes.data.id;
        after(async () => {
          await createServiceClient()
            .from("students")
            .update({ cohort_id: cohortId })
            .eq("id", userId);
        });
      }

      if (cohort) {
        cohortName = cohort.display_name || cohort.name;
        cohortStartDate = cohort.start_date ?? cohortStartDate;
      } else if (!hasCohortId && !defaultCohortRes.data) {
        noCohort = true;
      }

      enrolledTrackSlugs = previewSlug
        ? previewSlugs
        : enrolledTracks.map((t) => t.slug);

      if (!previewSlug) {
        // Dedupe by track slug — defensive against any stray duplicate
        // enrollment rows so a course never renders twice.
        const otherSlugs = Array.from(
          new Set((allTrackRowsRes.data ?? []).map((r) => r.track_slug as string)),
        );
        // DB-aware home-program resolution: Course-Builder tracks (e.g.
        // comptia-security) have no TS config entry, so a config-only lookup
        // dropped them here — a learner whose session resolved the wrong
        // program (stale program-override cookie) then saw the "track is
        // being finalized" shell instead of their course.
        otherProgramCourses = (
          await Promise.all(
            otherSlugs
              .filter((s) => !program.tracks.some((t) => t.slug === s))
              .map(async (s) => {
                const homeSlug = await resolveHomeProgramSlug(s);
                if (!homeSlug) return null;
                const home = await getProgramWithOverrides(homeSlug);
                const track = home.tracks.find((t) => t.slug === s);
                return track ? { track, programName: home.name } : null;
              }),
          )
        ).filter((c): c is NonNullable<typeof c> => c !== null);
      }

      if (!previewSlug) {
        const completedTypes = new Set(
          (completedSurveysRes.data ?? []).map((r) => r.survey_type)
        );
        const isStaff = currentUser.isStaff || isStaffEmail(currentUser.email ?? null);

        // Intake survey is OPT-IN — only fires when toggled on for this program
        // or one of the learner's tracks (admin Features page), same as the
        // pathway assessment. Off by default. The redirect itself happens
        // BELOW, after cohort surveys: a course's own required survey (e.g.
        // the HFS pre-survey) outranks the generic intake — firing intake
        // first stacked two surveys onto a student's first login (2026-08-07).
        const surveyEnabled = await isSurveyEnabledForLearner(program.slug, enrolledTrackSlugs);

        {
          const { getHomeProgramForTrack } = await import("@/lib/programs");

          // Build the set of home programs from enrolled tracks AND the
          // allowlist. Using both sources means a Forte student who ends up
          // on the Catalyst dashboard (wrong cookie, previous Catalyst
          // enrollment, routing race) still has "forte" in the set and the
          // skipForPrograms: ["forte"] check fires correctly.
          // getHomeProgramForTrack only knows TS-config courses, so a
          // builder-created course resolved to nothing — which an allowlist
          // reads as "not their program" and would quietly withhold a survey
          // they should get. resolveHomeProgramSlug covers both kinds.
          const enrolledHomePrograms = new Set(
            (
              await Promise.all(
                enrolledTrackSlugs.map(
                  async (slug) =>
                    getHomeProgramForTrack(slug)?.slug ??
                    (await resolveHomeProgramSlug(slug)),
                ),
              )
            ).filter((s): s is string => !!s),
          );

          // Allowlist tracks too: a just-registered learner's enrollment may not
          // have completed yet, but their allowlist reflects what they signed up
          // for — so an event-course registrant (game-on) skips the cohort survey.
          const allowlistTrackSlugs: string[] = [];
          if (currentUser.email) {
            const svc = createServiceClient();
            const { data: allowRows } = await svc
              .from("allowed_signup_emails")
              .select("track_slug")
              .eq("email", currentUser.email.toLowerCase());
            for (const row of allowRows ?? []) {
              allowlistTrackSlugs.push(row.track_slug as string);
              const home = getHomeProgramForTrack(row.track_slug as string)?.slug;
              if (home) enrolledHomePrograms.add(home);
            }
          }
          // A companion (MASS) inherits its course's survey exemptions.
          const surveyTrackSlugs = collapseCompanionSlugs(
            [...enrolledTrackSlugs, ...allowlistTrackSlugs],
            program.tracks,
          );

          // Candidate surveys come from the learner's ENROLLED courses' home
          // programs, not just the browsing program: the apex domain resolves
          // to `marketing` (empty surveys), which made every course-registered
          // survey invisible on bccacademy.io — HFS learners got the generic
          // intake instead of their own pre-survey (2026-08-07).
          const { getProgramBySlug } = await import("@/lib/programs");
          const candidateSurveys = [
            ...(program.surveys ?? []),
            ...[...enrolledHomePrograms].flatMap(
              (slug) => getProgramBySlug(slug).surveys ?? [],
            ),
          ].filter(
            // Dedupe by id — a learner browsing their own home program would
            // otherwise see each survey twice.
            (s, i, all) => all.findIndex((x) => x.id === s.id) === i,
          );

          const applicableRequired = (isStaff ? [] : candidateSurveys).filter((s) => {
            if (!s.required) return false;
            if (surveyNotOpenYet(s)) return false;
            // Allowlist first: a survey that names its programs is only ever
            // for those learners, whatever the skip lists say.
            if (!surveyTargetsLearner(s, enrolledHomePrograms, surveyTrackSlugs)) return false;
            if (s.skipForPrograms?.some((p) => enrolledHomePrograms.has(p))) return false;
            if (surveySkippedForTracks(s.skipForTracks, surveyTrackSlugs)) return false;
            return true;
          });
          // A learner whose program defines ANY required survey for them never
          // gets the generic intake — completed or not, the course's own
          // instrument owns their survey moment.
          hasCourseSurvey = applicableRequired.length > 0;
          // Surveys flagged afterFirstSession stay hidden (no card, no redirect)
          // until the learner has attended a session.
          const hasAttended = applicableRequired.some((s) => s.afterFirstSession)
            ? await hasAttendedAnySession(userId)
            : true;
          pendingSurveys = applicableRequired
            .filter((s) => !completedTypes.has(s.id) && !surveyWaitsForFirstSession(s, hasAttended))
            .map((s) => ({ id: s.id, title: s.title, description: s.description }));

          // Opt-in: only auto-redirect to a required cohort survey when the
          // program/track has survey_enabled on (Tools/Features page). Off by default.
          if (pendingSurveys.length > 0 && surveyEnabled) {
            redirect(`/dashboard/survey/${pendingSurveys[0].id}`);
          }
        }

        // Generic intake only for learners whose program defines NO required
        // course survey for them (see the ordering note above) — a course with
        // its own instrument owns the survey moment entirely.
        if (
          !isStaff &&
          surveyEnabled &&
          !completedTypes.has(BCC_INTAKE_SURVEY_ID) &&
          !hasCourseSurvey
        ) {
          redirect(`/dashboard/survey/${BCC_INTAKE_SURVEY_ID}`);
        }

        // Assessment onboarding prompt — check program OR track-level flag
        assessmentEnabled = await isAssessmentEnabledForLearner(program.slug, enrolledTrackSlugs);
        if (assessmentEnabled) {
          const svcForAssessment = createServiceClient();
          const { count } = await svcForAssessment
            .from("assessment_results")
            .select("*", { count: "exact", head: true })
            .eq("student_id", userId);
          assessmentCompleted = (count ?? 0) > 0;
        }
      }
    }
  }

  void cohortStartDate;

  const rawPreviewSlugsOuter = await getPreviewTrackSlugs(userRole);
  const previewSlugsOuter = rawPreviewSlugsOuter.filter((s) =>
    program.tracks.some((t) => t.slug === s),
  );
  // First previewed slug — existing single-course consumers (the "Previewing
  // as" label, engagement guard) key off it; null when preview is off.
  const previewSlugOuter = previewSlugsOuter[0] ?? null;
  const isAdmin = canAccessAdminPanel(userRole) && adminHere && !previewSlugOuter;
  // Companions collapse into their course: a Security+ learner is enrolled in
  // comptia-security AND its MASS wraparound, but that's ONE course — the
  // course page already folds MASS into the Security+ schedule. Without the
  // collapse this counted as two courses, so the single-course redirect never
  // fired and every Security+ learner landed on this bare shell (with a
  // separate MASS card) instead of their course.
  // Only collapse when the parent course is ALSO enrolled — a learner somehow
  // enrolled in just the wraparound must keep seeing it, or the redirect would
  // send them into a course whose enrollment gate bounces them right back.
  // Hide/Show is meant to retire a course, but it only ever filtered ADMIN
  // surfaces — so a retired course stayed on its learners' home, "Happening
  // next", and calendar while being invisible to the staff who retired it
  // (Tech & AI Hangout, moved to Slack, did exactly this). Hidden now means
  // hidden for everyone; enrollment rows and history are untouched, so
  // un-hiding restores the course intact.
  const learnerHiddenSlugs = await getHiddenTrackSlugs();
  const enrolledTrackSlugsVisible = enrolledTrackSlugs.filter(
    (s) => !learnerHiddenSlugs.has(s),
  );
  // Cross-program enrollments obey the same rule — a retired course shouldn't
  // survive by being filed under another program.
  otherProgramCourses = otherProgramCourses.filter(
    (c) => !learnerHiddenSlugs.has(c.track.slug),
  );
  const enrolledSet = new Set(enrolledTrackSlugsVisible);
  const visibleSlugs = new Set(
    enrolledTrackSlugsVisible.map((s) => {
      const parent = program.tracks.find((t) => t.slug === s)?.companionOf;
      return parent && enrolledSet.has(parent) ? parent : s;
    }),
  );
  // The rule itself lives in lib/dashboard-visibility so it can be unit
  // tested — an instructor holds access_admin_panel, so `isAdmin` is true for
  // them and assignment has to win over it.
  const allowedSlugs = new Set(
    visibleCourseSlugs({
      programSlugs: program.tracks.map((t) => t.slug),
      enrolledSlugs: [...visibleSlugs],
      assignedSlugs: instructorTrackSlugs,
      isAdmin,
      seesWholeProgram: canManageStudents(userRole),
    }),
  );
  const visibleTracks = program.tracks.filter((t) => allowedSlugs.has(t.slug));
  // A learner whose only course lives under a different program than the
  // session resolved (stale program-override cookie — e.g. after browsing
  // another program's pages in the same browser) shouldn't see an empty
  // shell. Route them through switch-program, which repoints the program
  // cookies at their course's home program and lands on the course —
  // self-healing the stale cookie for every later visit.
  if (!isAdmin && visibleTracks.length === 0 && otherProgramCourses.length === 1) {
    redirect(
      `/dashboard/switch-program?track=${encodeURIComponent(otherProgramCourses[0].track.slug)}`,
    );
  }

  // "Track is being finalized" only when the learner truly has no courses
  // anywhere — cross-program courses render as a course list below.
  const notEnrolled =
    !isAdmin && visibleTracks.length === 0 && otherProgramCourses.length === 0;

  // Single-course students never see the bare dashboard home — their course
  // overview IS their home. Land them there consistently, every time (email
  // login, clicking Home, returning later), so they don't get a one-time
  // "Welcome back" shell they then never see again. The overview page is an
  // oriented landing (curriculum-at-a-glance week grid + "Open Week N" CTA),
  // not a deep drop into a lesson.
  // Held back while an enabled pathway assessment is incomplete (its prompt
  // renders here) or when the student also has courses in other programs (the
  // cross-program list renders here and would otherwise never be seen).
  if (
    !isAdmin &&
    visibleTracks.length === 1 &&
    otherProgramCourses.length === 0 &&
    (!assessmentEnabled || assessmentCompleted)
  ) {
    redirect(singleCourseDestination(visibleTracks[0], false));
  }

  // Real engagement card — streak + lessons watched + last active, across every
  // course the learner is enrolled in. Fetched only once we know the home will
  // actually render (past the single-course redirect) and never in
  // preview-as-student, where the data would be the admin's own activity.
  if (feedUserId && !isAdmin && !previewSlugOuter) {
    const progressSlugs = Array.from(
      new Set([
        ...enrolledTrackSlugsVisible,
        ...otherProgramCourses.map((c) => c.track.slug),
      ]),
    );
    learnerProgress = await getLearnerProgress(feedUserId, progressSlugs);
  }

  // Fetch active announcements for this program
  {
    const svc = createServiceClient();
    const { data: programRow } = await svc
      .from("programs")
      .select("id")
      .eq("slug", program.slug)
      .single();
    if (programRow) {
      const { data } = await svc
        .from("announcements")
        .select("id, message, track_slug, created_at")
        .eq("program_id", programRow.id)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(5);
      activeAnnouncements = (data ?? []) as typeof activeAnnouncements;
    }
  }

  const now = new Date();
  // Card list ≠ redirect list. The COLLAPSED set above decides whether this
  // page renders at all (Security+ alone must still skip it — MASS doesn't
  // make someone "multi-course"). But once the home does render, every
  // enrolled course gets a card, wraparound included — Fonz's call
  // (2026-07-10): a hidden MASS just reads as missing.
  const cardTracks = isAdmin
    ? visibleTracks
    : program.tracks.filter((t) => enrolledSet.has(t.slug));
  // Real session titles for the "Happening next" panel, so it reads
  // "AI Fundamentals · Prompt Engineering" like the course page — not
  // "AI Fundamentals · Week 1". The course page passes titleByWeek into
  // touchpointCandidates; the home used to omit it and fall back to the
  // generic topic. One query over the card tracks builds a per-track map.
  const titleByTrackWeek = new Map<string, Map<number, string>>();
  {
    const svc = createServiceClient();
    const { data: titleRows } = await svc
      .from("session_content")
      .select("track, week_number, title")
      .in("track", cardTracks.map((t) => t.slug))
      .not("title", "is", null);
    for (const r of titleRows ?? []) {
      if (!r.title) continue;
      const m = titleByTrackWeek.get(r.track as string) ?? new Map<number, string>();
      m.set(r.week_number as number, r.title as string);
      titleByTrackWeek.set(r.track as string, m);
    }
  }

  // "Happening next" across EVERY enrolled course — the multi-course home's
  // answer to "what do I do right now?". Same live > today > upcoming logic
  // as the course page, but each candidate is labeled with its COURSE (a
  // home visitor is choosing between courses, not between sessions of one).
  // Placeholder topics (topic === unit label) collapse to just the course
  // name — no "Week 1: Week 1".
  const nextUp = resolveTouchpoint(
    cardTracks
      .filter((t) => t.type !== "single-event")
      .flatMap((track) =>
        touchpointCandidates(track, titleByTrackWeek.get(track.slug)).map((c) => ({
          ...c,
          unitLabel: c.isMass
            ? c.unitLabel
            : c.title && c.title !== c.unitLabel
              ? `${track.shortName} · ${c.title}`
              : track.shortName,
          title: "",
        })),
      ),
    now,
  );
  // Small tasks ride inside the panel as quiet rows instead of stacking a
  // full-width banner each (four banners buried the panel, 2026-07-12).
  const homeTodos = [
    ...pendingSurveys.map((s) => ({
      label: s.title,
      href: `/dashboard/survey/${s.id}`,
    })),
    ...(!isAdmin && assessmentEnabled && !assessmentCompleted
      ? [
          {
            label: "Complete your pathway profile",
            detail: "10–15 min",
            href: "/dashboard/assessment",
          },
        ]
      : []),
  ];
  const trackStates = cardTracks.map((track) => {
    const started = trackHasStarted(track, now);
    const currentWeek = track.selfPaced
      ? started ? 1 : 0
      : started
        ? computeCurrentWeek(track.startDate, track.totalWeeks, track.lastSessionDayOffset)
        : 0;
    return { track, started, currentWeek };
  });


  if (noCohort) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">
            Welcome{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-sm text-ink">
            You&apos;re signed in &mdash; your cohort hasn&apos;t started yet.
          </p>
        </div>
        <div className="panel p-6 sm:p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center bg-muted-bg text-2xl">
            <WeekIcon
              icon={program.tracks[0]?.weekSummaries[0]?.icon ?? "📚"}
              emoji={program.tracks[0]?.emojiIcons}
              size={26}
            />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-ink">
            Hang tight!
          </h2>
          <p className="mt-2 text-sm text-ink-soft max-w-sm mx-auto">
            Your program cohort is being set up. You&apos;ll see your full dashboard here once it&apos;s ready.
          </p>
        </div>
      </div>
    );
  }

  // An instructor with no assignments. They hold access_admin_panel, so
  // `notEnrolled` (which is learner-only) never fires for them and they would
  // otherwise land on the full dashboard with an empty course grid — or, worse,
  // be told to sign a participation agreement. Say the true thing instead.
  if (
    instructorTrackSlugs !== null &&
    visibleTracks.length === 0 &&
    otherProgramCourses.length === 0
  ) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">
            Welcome{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">{shownName}</p>
        </div>
        <div className="panel p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">No courses assigned yet</h2>
          <p className="mt-2 max-w-prose text-sm text-ink-soft">
            You are set up as an instructor for {shownName}, but no courses
            have been assigned to you. An admin can assign them from Manage
            Courses, and they will appear here as soon as they do.
          </p>
          <Link href="/dashboard/admin" className={`${buttonClass("secondary", "md")} mt-4`}>
            Go to the admin panel
          </Link>
        </div>
      </div>
    );
  }

  if (notEnrolled) {
    // Actionable welcome instead of the old "Your track is being finalized"
    // shell, which read like an error and confused unenrolled users — e.g.
    // agreement-only invitees who signed in with no course yet. Give them the
    // one thing they may still need to do (sign the agreement) and an honest
    // account of where their courses are.
    let agreementSigned = false;
    if (feedUserId && program.slug === "catalyst") {
      const { data: agr } = await createServiceClient()
        .from("survey_responses")
        .select("completed_at")
        .eq("student_id", feedUserId)
        .eq("survey_type", "catalyst-participation-agreement")
        .maybeSingle();
      agreementSigned = !!agr?.completed_at;
    }
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">
            Welcome{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">{shownName}</p>
        </div>

        {!agreementSigned && program.slug === "catalyst" && (
          <div className="panel p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-ink">Participation Agreement</h2>
            <p className="mt-2 text-sm text-ink-soft">
              Review and sign your participation agreement. It takes about two
              minutes.
            </p>
            <Link
              href="/dashboard/agreement"
              className={`${buttonClass("primary", "md")} mt-4`}
            >
              Review &amp; Sign
              <ArrowRight size={16} weight="bold" />
            </Link>
          </div>
        )}

        <div className="panel p-6 sm:p-8">
          <p className="text-sm font-medium text-ink">
            {agreementSigned
              ? "You're all set. No courses assigned yet."
              : "No courses assigned yet."}
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            When your program team enrolls you in a course, it will appear
            here. Questions?{" "}
            <Link href="/dashboard/help" className="underline hover:text-ink">
              Visit the help center
            </Link>{" "}
            or email info@bccacademy.io.
          </p>
        </div>
      </div>
    );
  }

  // What each learner has ACTUALLY done, per track.
  //
  // The progress bar used to be `currentSessionNumber - 1`, i.e. how far the
  // CALENDAR had moved. It never read attendance or watched recordings, so
  // every learner in a course saw the identical percentage — someone who came
  // to six classes and someone who came to none both read 38% — and it climbed
  // on its own every week. That's what got called out, and rightly.
  //
  // A session counts as done if the learner attended it OR watched its
  // recording. Missing class and catching up on the replay is doing the work,
  // and a bar that ignored the replay would push people away from the thing we
  // just built.
  const doneUnitsByTrack: Record<string, Set<number>> = {};
  if (feedUserId && isSupabaseConfigured() && cardTracks.length > 0) {
    const slugs = cardTracks.map((t) => t.slug);
    const svcDone = createServiceClient();
    const [attRows, watchedRows] = await Promise.all([
      svcDone
        .from("attendance")
        .select("track, week_number")
        .eq("student_id", feedUserId)
        .in("track", slugs)
        .not("checked_in_at", "is", null),
      svcDone
        .from("week_progress")
        .select("track_slug, week_number")
        .eq("user_id", feedUserId)
        .in("track_slug", slugs)
        .not("video_watched_at", "is", null),
    ]);
    for (const r of (attRows.data ?? []) as { track: string; week_number: number }[]) {
      (doneUnitsByTrack[r.track] ??= new Set()).add(r.week_number);
    }
    for (const r of (watchedRows.data ?? []) as { track_slug: string; week_number: number }[]) {
      (doneUnitsByTrack[r.track_slug] ??= new Set()).add(r.week_number);
    }
  }

  // Bento tiles for the learner home: weekly tracks ordered started-first
  // then by length, the active one becomes the hero.
  const showResourcesTile = await programHasResources(program.slug, [...visibleSlugs], isAdmin);
  const bentoTracks = trackStates
    .filter(({ track }) => track.type !== "single-event")
    .sort((a, b) =>
      a.started === b.started ? b.track.totalWeeks - a.track.totalWeeks : a.started ? -1 : 1,
    )
    .map(({ track, started, currentWeek }) => ({
      slug: track.slug,
      name: track.name,
      instructor: track.instructor,
      // When it meets — session_times is kept current by the admin schedule
      // editor, which derives it from the applied dates/times.
      schedule: track.sessionTimes?.[0],
      // Speak the track's own units. Security+ is 17 internal units — a kickoff
      // plus 16 sessions — and the learner is only ever told about the 16.
      numberedUnits: numberedUnitCount(track.weekSummaries, track.totalWeeks),
      unitNoun: (track.unitLabel ?? "Week").toLowerCase(),
      // Sessions this learner attended or watched the recording of. Counted
      // against the DISPLAYED units, so an extra (a kickoff) never inflates the
      // bar — it carries no number and isn't part of the 16.
      unitsDone: (() => {
        const display = unitDisplayMap(track.weekSummaries, track.unitLabel ?? "Week");
        const done = doneUnitsByTrack[track.slug];
        if (!done) return 0;
        let n = 0;
        for (const week of done) {
          if (display.get(week)?.number != null) n += 1;
        }
        return n;
      })(),
      currentWeek: currentWeek || 1,
      started,
      currentTopic:
        track.weekSummaries[(currentWeek || 1) - 1]?.topic ??
        track.weekSummaries[0]?.topic ??
        "",
    }));
  // The band. Same component and same question as the admin home — "what's
  // going on" — answered from this learner's own enrollments. The sentence is
  // the answer; the rail underneath is the evidence for it.
  const bandTracks = [...visibleTracks, ...otherProgramCourses.map((c) => c.track)];
  const bandSessions = scheduledSessions(bandTracks);
  const bandNext = nextSession(bandSessions, now);
  const bandRail = weekRail(bandSessions, now);
  const { headline: bandHeadline, sub: bandSub } = bandSentence(bandNext, now, !!nextUp);

  const bentoOtherCourses = otherProgramCourses.map((c) => ({
    trackSlug: c.track.slug,
    trackName: c.track.name,
    instructor: c.track.instructor,
    programName: c.programName,
  }));

  return (
    <div className="space-y-8 sm:space-y-10">
      {needsOnboarding && (
        <OnboardingForm
          program={program}
          // "Here's what you're signed up for" must list ALL enrollments —
          // including tracks from other programs — or the modal's contents
          // change depending on which program cookie the session holds.
          visibleTracks={[
            ...visibleTracks,
            ...otherProgramCourses.map((c) => c.track),
          ]}
        />
      )}

      <div>
        <HomeBand
          eyebrow={`${firstName ? `Welcome back, ${firstName}` : "Welcome back"} · ${formatCohortDate(
            easternDayKey(now),
            { weekday: "long", month: "long", day: "numeric" },
            "en-US",
          )}`}
          headline={bandHeadline}
          sub={bandSub || (nextUp ? "" : bandTracks.length > 0 ? bandTracks.map((t) => t.name).join(" · ") : cohortName)}
          rail={bandRail}
          stats={[
            ...(bandTracks.length > 0
              ? [
                  {
                    value: String(bandTracks.length),
                    label: bandTracks.length === 1 ? "Course" : "Courses",
                  },
                ]
              : []),
            ...(homeTodos.length > 0
              ? [{ value: String(homeTodos.length), label: "To do", urgent: true }]
              : []),
          ]}
        />
        {previewSlugOuter && (
          <p className="mt-1.5 text-sm font-medium text-primary">
            Previewing as student enrolled in{" "}
            {previewSlugsOuter
              .map((s) => program.tracks.find((t) => t.slug === s)?.name ?? s)
              .join(" + ")}
          </p>
        )}
      </div>

      <AnnouncementBanner
        announcements={activeAnnouncements}
        trackNames={Object.fromEntries(program.tracks.map((t) => [t.slug, t.shortName]))}
      />

      {nextUp && <NextUpPanel touchpoint={nextUp} todos={homeTodos} />}

      {learnerProgress && <MyProgressCard {...learnerProgress} />}

      {/* No panel to fold into (nothing scheduled) — fall back to survey
         cards / the profile banner so the tasks stay reachable. */}
      {!nextUp &&
        pendingSurveys.map((survey) => <SurveyCard key={survey.id} survey={survey} />)}

      {!nextUp && !isAdmin && assessmentEnabled && !assessmentCompleted && (
        <div className="rounded-lg bg-accent/10 border border-accent/20 px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-ink text-sm">Complete your pathway profile</p>
            <p className="text-xs text-ink/60 mt-0.5">Takes about 10–15 minutes. Helps us give you better support.</p>
          </div>
          <Link
            href="/dashboard/assessment"
            className="flex-shrink-0 rounded-lg bg-accent text-white text-sm font-semibold px-4 py-2"
          >
            Start
          </Link>
        </div>
      )}

      {program.welcomeVideo && (
        <WelcomeVideo
          videoSrc={program.welcomeVideo}
          title={`Welcome to ${shownName}`}
          presenter={program.welcomeVideoPresenter}
        />
      )}

      {/* Learner home: bento composition (hero course + progress + quick
         tiles) for everyone, admins included — your personal /dashboard is
         a learner surface. The filterable management grid lives in the admin
         panel. Fallback to the grid only when there are no weekly tracks to
         build a bento from (e.g. an admin not enrolled in any course). */}
      {bentoTracks.length > 0 ? (
        <DashboardBento
          tracks={bentoTracks}
          otherCourses={bentoOtherCourses}
          programName={shownName}
          showTutor={isTutorAvailable(program)}
          showResources={showResourcesTile}
          dedupeHref={nextUp?.href}
          excludeHref={nextUp?.href}
        />
      ) : (
        trackStates.filter(({ track }) => track.type !== "single-event").length > 0 && (
          <TrackGrid
            tracks={trackStates
              .filter(({ track }) => track.type !== "single-event")
              .map(({ track, started }) => ({
                track: {
                  slug: track.slug,
                  name: track.name,
                  instructor: track.instructor,
                  totalWeeks: track.totalWeeks,
                  sessionsPerWeek: track.sessionsPerWeek,
                  weekOneTopic: track.weekSummaries[0]?.topic ?? "",
                  phase: track.phase,
                },
                started,
              }))}
          />
        )
      )}

      {/* Upcoming single-event tracks only. Past events read as orphans on
         the dashboard — they have no week to navigate into and no ongoing
         action — so hide them once the event date has passed. They remain
         reachable via direct track URL for anyone with the link. */}
      {trackStates
        .filter(
          ({ track }) =>
            track.type === "single-event" &&
            // Visible through the whole day of the event in ET. Comparing to
            // `new Date(startDate)` (midnight UTC) hid the card at 8pm ET the
            // evening BEFORE it happened.
            easternDayKey(new Date()) <= track.startDate.slice(0, 10),
        )
        .map(({ track }) => (
          <SingleEventCard key={track.slug} track={track} />
        ))}
    </div>
  );
}


/**
 * Where a single-course learner lands. ONE place for the week-vs-overview
 * decision so the callback / dashboard / layout can't disagree.
 *   • fromLogin (fresh email magic-link, ?setup=1) → the live week (the
 *     session/Zoom) — fewest clicks to content. Returning mid-cohort students
 *     hit the current calendar week; not-yet-started / self-paced → Week 1.
 *   • any other visit (Home click, admin preview) → the course overview.
 * Clamped to an existing week so a config mismatch can't loop /dashboard.
 */
function singleCourseDestination(track: TrackConfig, fromLogin: boolean): string {
  if (fromLogin) {
    const started = trackHasStarted(track);
    const week =
      started && !track.selfPaced
        ? computeCurrentWeek(track.startDate, track.totalWeeks, track.lastSessionDayOffset)
        : 1;
    if (track.weeks.some((w) => w.week === week)) {
      return `/dashboard/track/${track.slug}/${week}`;
    }
  }
  return `/dashboard/track/${track.slug}`;
}

function SurveyCard({
  survey,
}: {
  survey: { id: string; title: string; description: string };
}) {
  return (
    <Link
      href={`/dashboard/survey/${survey.id}`}
      className="group block border-l-2 border-amber-500 bg-amber-50 px-4 py-3 sm:px-5 sm:py-4 transition-colors hover:bg-amber-100/70"
    >
      <div className="flex items-center justify-between gap-3 mb-1">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-amber-700">
          Required survey
        </p>
        <span className="text-xs font-medium text-amber-800 transition-transform group-hover:translate-x-0.5">
          Take it &rarr;
        </span>
      </div>
      <p className="text-sm font-semibold text-amber-900">{survey.title}</p>
      <p className="mt-0.5 text-xs text-amber-700 leading-relaxed">
        {survey.description}
      </p>
    </Link>
  );
}

function SingleEventCard({ track }: { track: TrackConfig }) {
  return (
    <Link
      href={`/dashboard/track/${track.slug}/1`}
      className="group block"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <h2 className="text-[15px] font-semibold text-ink leading-snug truncate">
          {track.name}
        </h2>
      </div>
      <p className="mt-0.5 text-xs text-ink-faint">
        with {track.instructor}
      </p>
    </Link>
  );
}
