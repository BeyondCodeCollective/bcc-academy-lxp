import "server-only";
import { getMvpDeliveryReviewReason } from "./delivery-review";
import { loadMvpSelfPacedActiveBatch, summarizeMvpSelfPacedActive } from "./self-paced-active-server";
import { hasMissingEnrollmentAttendance } from "./missing-enrollment";
import { resolveAttendanceOwnership, type StampedAttendance } from "./attendance-ownership";
import { buildKpiDataReview } from "./kpi-data-review";
import { buildKpiCoverage, buildMvpActiveCoverage } from "./kpi-coverage";
import { protectMvpGeography, isSmallMvpCount, MVP_SUPPRESSION_REASON } from "./privacy";
import { loadMvpParticipants } from "./participant-queries";
import type { MvpLinkedCohort } from "./cohort-queries";
import { buildMvpStaffReview } from "./staff-review";
import { buildMvpOverviewParticipation } from "./overview-participation";
import { loadMvpEvents } from "./event-queries";
import { calculateMvpGeography, type MvpGeographyProfile } from "./geography";
import { calculateMvpAssessment, calculateMvpVideoProgress } from "./learning-metrics";
import { buildMvpAdditionalSignals, getMvpSignalPolicy } from "./check-in-signals";
import { loadMvpSignalEvidence } from "./check-in-signal-queries";
import { calculateMvpProgramSummaries, type MvpProgramSummaryInput } from "./program-summary";
import { calculateMvpSessionsRemaining } from "./sessions-remaining";
import { calculateMvpLocations } from "./location-summary";
import { getMvpOfferingActiveConfig, toMvpActiveRule } from "./active-config";
import { loadApprovedActiveConfigs } from "./reporting-policy-store";
import { loadMvpSubmissions } from "./submission-queries";
import { evaluateMvpRequiredWork } from "./required-work";
import { parseMvpDateWindow, matchesMvpDateWindow } from "./date-window";
import { calculateMvpAges } from "./demographics";
import { calculateMvpIncome, type MvpIncomeResponse } from "./household-income";
import { loadMvpIncome } from "./income-queries";

import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { allowedProgramIds, allowedTrackSlugs, effectiveRoleInProgram, type ProgramGrant } from "@/lib/auth/program-access";
import { canViewMvp, canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { getEveryProgramConfig, getHomeProgramForTrack } from "@/lib/programs";
import { parseMvpLearnerFilter, selectMvpLearners } from "./learner-filter";
import type { MvpDashboardData, MvpProgramRow } from "./types";
import type { MvpScheduleInput } from "./schedule";
import { calculateMvpCoursePerformance, type MvpSessionDelivery } from "./course-performance";
import { calculateMvpStartSummary, type MvpOfferingStarts } from "./start-summary";
import { calculateMvpCompletion } from "./completion";
import { calculateMvpCompletionSummary, type MvpOfferingCompletions } from "./completion-summary";
import { resolveMvpOfferingDates, resolveMvpLifecycle, countMvpUpcomingEnrollments } from "./lifecycle";
import { loadMvpSurveyOutcomes, type MvpSurveyOutcomeGroup } from "./survey-queries";
import {
  loadAllTrackOverrides, loadProgramIdsBySlug, loadDeliveryByTrack, loadEnrollmentsByTrack,
  loadAttendanceByTrack, loadEnrollmentLinks, loadReviewsByCourse, loadLinkedCohortsByCourse,
} from "./batch-reads";

// This data slice accepts program/course/profile-location/date filters. Unsupported
// filters are rejected instead of labeling unfiltered results as filtered.
// Birth dates and household income are sensitive and nothing renders them yet,
// so they are read only when a caller asks for the demographic summaries.
export async function getMvpDashboardData(
  params: Record<string, string | string[] | undefined>,
  { includeDemographics = false, includeLocations = false, includeEvents = false, includeCohorts = false, includeParticipants = false }: { includeDemographics?: boolean; includeLocations?: boolean; includeEvents?: boolean; includeCohorts?: boolean; includeParticipants?: boolean } = {},
): Promise<MvpDashboardData> {
  const context = await getSessionContext();
  const role = context?.student?.role ?? "student";
  if (!context || !canViewMvp(role) || await isPreviewingAsStudent(role)) {
    throw new Error("MVP access is required.");
  }
  function selection(key: string): string | null {
    const value = params[key];
    if (Array.isArray(value)) throw new Error("Choose one value per filter.");
    return value || null;
  }
  const programId = selection("programId");
  const courseSlug = selection("courseSlug");
  if (includeParticipants && (!programId || !canManageStudents(role))) throw new Error("Choose one authorized program for participant details.");
  const participants: Awaited<ReturnType<typeof loadMvpParticipants>> = [];
  // Keep the existing URL contract; city now means the full profile location,
  // not a verified city. Match trimmed text exactly, without geocoding guesses.
  const location = selection("city")?.trim() || null;
  const availableLocations = new Set<string>();
  const learnerLocations: Array<{ id: string; location: string | null }> = [];
  const geographyProfiles: MvpGeographyProfile[] = [];
  const demographicLearners = new Map<string, { id: string; dateOfBirth: string | null }>();
  const dateWindow = parseMvpDateWindow(selection("startDate"), selection("endDate"));
  const learnerStatus = parseMvpLearnerFilter(selection("learnerStatus"));

type MvpCourseRecords = {
  learnerIds: string[];
  attendance: StampedAttendance[];
};

// The per-course reads fetched learners in batches of 100 in roster order, so
// keep that order for anything grouped from the combined reads.
function inRosterBatchOrder<T extends { student_id: string }>(rows: T[], learnerIds: string[]): T[] {
  const batch = new Map(learnerIds.map((id, index) => [id, Math.floor(index / 100)]));
  return rows.filter((row) => batch.has(row.student_id))
    .sort((a, b) => batch.get(a.student_id)! - batch.get(b.student_id)!);
}

  // Read grants directly so a database failure cannot become a permissive
  // fallback. Existing helpers resolve home-program and course-level access.
  const db = createServiceClient();
  const asOf = new Date();
  let homeId: string | null = null;
  let grants: ProgramGrant[] = [];
  if (role !== "super_admin") {
    const [home, access] = await Promise.all([
      db.from("students").select("program_id").eq("id", context.userId).single(),
      db.from("staff_program_access").select("program_id, role, track_slug").eq("student_id", context.userId),
    ]);
    if (home.error || access.error) throw new Error("Unable to verify program access.");
    homeId = home.data.program_id;
    grants = (access.data ?? []).map((grant) => ({
      programId: grant.program_id,
      role: grant.role as ProgramGrant["role"],
      trackSlug: grant.track_slug,
    }));
  }

  // Only grants carrying MVP permission may expand program or course scope.
  // An instructor grant must not borrow permission from another course's
  // admin grant, including when the instructor grant covers a whole program.
  const mvpGrants = grants.filter((grant) => canViewMvp(grant.role));
  const allowed = allowedProgramIds(homeId, mvpGrants).filter((id) =>
    canViewMvp(effectiveRoleInProgram(role, homeId, mvpGrants, id)),
  );
  // Independent of the program list, so start them together with it.
  const earlyReads = Promise.all([
    db.from("hidden_courses").select("track_slug"), loadAllTrackOverrides(db), loadProgramIdsBySlug(db),
  ]);
  earlyReads.catch(() => undefined); // surfaced below; avoids an unhandled rejection if programs fail first
  let programQuery = db.from("programs").select("id, slug, name").order("id");
  if (role !== "super_admin") programQuery = programQuery.in("id", allowed);
  const programResult = role !== "super_admin" && allowed.length === 0
    ? { data: [], error: null }
    : await programQuery;
  if (programResult.error) throw new Error("Unable to load programs.");
  const programs = programResult.data ?? [];
  // Approved reporting policies only. A missing row or a draft yields no config,
  // which the dashboard shows as the "Missing approved ... policy mapping" state.
  const approvedConfigs = await loadApprovedActiveConfigs(db, programs);
  if (programId && !programs.some((program) => program.id === programId)) {
    throw new Error("The selected program is unavailable.");
  }

  // Merge configured courses with database names/dates and builder courses.
  // Rows are course aggregates; cohort metrics are not inferred from profiles.
  const rows: MvpProgramRow[] = [];
  const configs = getEveryProgramConfig();
  // Hiding is global per course slug (see getHiddenTrackSlugs); read it here
  // so a failed lookup errors instead of quietly showing retired courses.
  const [hidden, allOverrides, programIdsBySlug] = await earlyReads;
  if (hidden.error) throw new Error("Unable to load hidden courses.");
  const hiddenSlugs = new Set((hidden.data ?? []).map((row) => row.track_slug as string));
  // Course definitions are read once; every per-program and per-offering
  // lookup below is served from this list.
  const overrideFor = new Map(allOverrides.map((row) => [`${row.program_id}:${row.track_slug}`, row]));
  const staffCohortSlugs = new Set(allOverrides.filter((row) => row.staff_cohort === true).map((row) => row.track_slug));
  for (const program of programs) {
    const overrides = { data: allOverrides.filter((row) => row.program_id === program.id) };
    const courses = new Map<string, { name: string; startDate: string | null }>();
    for (const track of configs.find((config) => config.slug === program.slug)?.tracks ?? []) {
      courses.set(track.slug, {
        name: track.name,
        startDate: track.startDateTbd ? null : track.startDate || null,
      });
    }
    for (const track of overrides.data) {
      const previous = courses.get(track.track_slug);
      courses.set(track.track_slug, {
        name: track.name ?? previous?.name ?? track.track_slug,
        startDate: track.start_date ?? previous?.startDate ?? null,
      });
    }
    const trackScope = role === "super_admin" ? null : allowedTrackSlugs(homeId, mvpGrants, program.id);
    for (const [slug, course] of courses) {
      if (hiddenSlugs.has(slug) || (trackScope && !trackScope.includes(slug))) continue;
      rows.push({
        id: `${program.id}:${slug}`, programId: program.id, programName: program.name,
        courseSlug: slug, courseName: course.name, cohortId: null, cohortName: null,
        status: "unknown", startDate: course.startDate, endDate: null,
        totalParticipants: null, enrolledBeforeStart: null, started: null, active: null,
        completed: null, attendanceRate: null, progressRate: null, completionRate: null,
        surveyResponseRate: null, learnersNeedingCheckIn: null,
      });
    }
  }
  if (courseSlug && (!programId || !rows.some((row) => row.programId === programId && row.courseSlug === courseSlug))) {
    throw new Error("The selected course is unavailable.");
  }

  // Select authorized offerings before applying date overlap. Rosters remain
  // scoped by program/course pairs with canonical learner exclusions.
  const candidateRows = rows.filter((row) =>
    (!programId || row.programId === programId) && (!courseSlug || row.courseSlug === courseSlug),
  );

  // Load records only for authorized, selected offerings. Cache by program
// and course so separate program rosters never share an entry.
const courseRecords = new Map<string, MvpCourseRecords>();
const offeringStarts: MvpOfferingStarts[] = [];
const offeringCompletions: MvpOfferingCompletions[] = [];
const programSummaryInputs: MvpProgramSummaryInput[] = [];
const completionReasons = new Set<string>();
const activeReasons = new Set<string>();
const checkInEvaluations: import("./check-ins").MvpCheckInEvaluation[] = [];
const surveyOutcomes: MvpSurveyOutcomeGroup[] = [];
const selectedRows: MvpProgramRow[] = [];
const unmappedCoverageRows: MvpProgramRow[] = [];
const kpiCompletionReasons = new Map<string, string>();
const selfPacedOfferingIds = new Set<string>();
const activeLearnersByOffering = new Map<string, string[] | null>();
let undatedExcluded = 0;
let statusUnknownExcluded = 0;
const activityScopes = new Map<string, string[]>();

// Schedule resolution depends only on the row and the preloaded definitions.
// Delivered sessions, rosters, attendance and reviews for the offerings that
// overlap the date window are then read once for all of them, not per course.
const scheduled = candidateRows.map((row) => {
  if (!row.courseSlug) return null;
    // Resolve the canonical course owner's overrides, including shared courses.
    // Missing required builder settings remain unknown instead of using defaults.
    const home = getHomeProgramForTrack(row.courseSlug);
    const base = home?.tracks.find((track) => track.slug === row.courseSlug);
    let ownerId = row.programId;
    if (home) {
      const owner = programIdsBySlug.get(home.slug);
      if (!owner) throw new Error("Unable to resolve course schedule ownership.");
      ownerId = owner;
    }
    let o = overrideFor.get(`${ownerId}:${row.courseSlug}`) ?? null;
    if (!o && ownerId !== row.programId) o = overrideFor.get(`${row.programId}:${row.courseSlug}`) ?? null;
    const startDate = o?.start_date ?? base?.startDate;
    const totalWeeks = o?.total_weeks ?? base?.totalWeeks;
    const sessionsPerWeek = o?.sessions_per_week ?? base?.sessionsPerWeek;
    // Builder courses leave the offset unset; the platform reads that as 0 (programs/server.ts).
  const dayOffset = o?.last_session_day_offset ?? base?.lastSessionDayOffset ?? 0;
    const track: MvpScheduleInput["track"] = startDate && totalWeeks != null && sessionsPerWeek != null && dayOffset != null ? {
      slug: row.courseSlug, name: row.courseName ?? row.courseSlug, shortName: row.courseName ?? row.courseSlug,
      startDate, totalWeeks, sessionsPerWeek, lastSessionDayOffset: dayOffset,
      startDateTbd: o?.start_date ? false : base?.startDateTbd,
      unitLabel: o?.unit_label ?? base?.unitLabel,
      weekSummaries: (o?.week_summaries as typeof base extends undefined ? never : NonNullable<typeof base>["weekSummaries"] | null | undefined) ?? base?.weekSummaries ?? [],
      selfPaced: o?.self_paced ?? base?.selfPaced,
    } : null;

  const offeringDates = resolveMvpOfferingDates({
    startDate, totalWeeks: totalWeeks ?? undefined,
    startDateTbd: o?.start_date ? false : base?.startDateTbd,
    selfPaced: o?.self_paced ?? base?.selfPaced,
    weekSummaries: (o?.week_summaries as NonNullable<typeof base>["weekSummaries"] | null | undefined) ?? base?.weekSummaries ?? [],
  });
  return { track, overlap: matchesMvpDateWindow(offeringDates, dateWindow) };
});
const selectedCandidates = candidateRows.filter((row, index) => row.courseSlug && scheduled[index]!.overlap === true);
const selectedSlugs = [...new Set(selectedCandidates.map((row) => row.courseSlug!))];
const selectedProgramIds = [...new Set(selectedCandidates.map((row) => row.programId))];
const profileColumns = `${includeDemographics ? ", date_of_birth" : ""}${includeDemographics || includeLocations ? ", zip, state" : ""}`;
const cohortsByCourse = includeCohorts ? loadLinkedCohortsByCourse(db, selectedProgramIds, selectedSlugs) : Promise.resolve(new Map<string, MvpLinkedCohort[]>());
cohortsByCourse.catch(() => undefined);
const [deliveryBySlug, enrollmentRows, attendanceRows, enrollmentLinks, reviewRows] = await Promise.all([
  loadDeliveryByTrack(db, selectedSlugs),
  loadEnrollmentsByTrack(db, selectedSlugs, profileColumns),
  loadAttendanceByTrack(db, selectedSlugs),
  loadEnrollmentLinks(db, selectedSlugs),
  loadReviewsByCourse(db, selectedProgramIds, selectedSlugs),
]);
const groupBy = <T,>(rows: T[], key: (row: T) => string) => {
  const map = new Map<string, T[]>();
  for (const row of rows) { const k = key(row); const list = map.get(k); if (list) list.push(row); else map.set(k, [row]); }
  return map;
};
const enrollmentsByCourse = groupBy(enrollmentRows, (row) => `${row.program_id}:${row.track_slug}`);
const attendanceBySlug = groupBy(attendanceRows, (row) => row.track as string);
const enrolledBySlug = new Map([...groupBy(enrollmentLinks, (row) => row.track_slug)].map(([slug, list]) => [slug, new Set(list.map((row) => row.student_id))]));
const reviewsByCourse = groupBy(reviewRows, (row) => `${row.program_id}:${row.track_slug}`);

// Same roster rules the per-course read applied: no test profiles; outside
// staff cohorts only students who are not staff.
function loadCourseRecords(courseSlug: string, courseProgramId: string): MvpCourseRecords {
  const learnerIds = new Set<string>();
  const staffCohort = staffCohortSlugs.has(courseSlug);
  for (const enrollment of enrollmentsByCourse.get(`${courseProgramId}:${courseSlug}`) ?? []) {
    type Profile = { location?: unknown; date_of_birth?: unknown; zip?: unknown; state?: unknown; role?: unknown; is_staff?: unknown; is_test?: unknown };
    const embedded = enrollment.students as unknown as Profile | Profile[];
    const profile = Array.isArray(embedded) ? embedded[0] : embedded;
    if (!profile || (profile.is_test !== null && profile.is_test !== false)) continue;
    if (!staffCohort && (profile.role !== "student" || (profile.is_staff !== null && profile.is_staff !== false))) continue;
    const learnerLocation = typeof profile?.location === "string" ? profile.location.trim() : "";
    if (learnerLocation) availableLocations.add(learnerLocation);
    if (!location || learnerLocation === location) {
      if (includeDemographics || includeLocations) learnerLocations.push({ id: enrollment.student_id, location: learnerLocation || null });
      if (includeDemographics || includeLocations) geographyProfiles.push({ id: enrollment.student_id, location: learnerLocation || null,
        zip: typeof profile?.zip === "string" ? profile.zip : null, state: typeof profile?.state === "string" ? profile.state : null });
      learnerIds.add(enrollment.student_id);
      if (includeDemographics) demographicLearners.set(enrollment.student_id, { id: enrollment.student_id,
        dateOfBirth: typeof profile?.date_of_birth === "string" ? profile.date_of_birth : null });
    }
  }
  const ids = [...learnerIds];
  return { learnerIds: ids, attendance: inRosterBatchOrder(attendanceBySlug.get(courseSlug) ?? [], ids) };
}

// Resolve the same authorized rosters once before batching content evidence.
for (const row of selectedCandidates) {
  const key = `${row.programId}:${row.courseSlug}`;
  if (!courseRecords.has(key)) courseRecords.set(key, loadCourseRecords(row.courseSlug!, row.programId));
}
const selfPacedActivity = await loadMvpSelfPacedActiveBatch(db, candidateRows.flatMap((row, index) => {
  if (!row.courseSlug || scheduled[index]?.overlap !== true || !scheduled[index]?.track?.selfPaced) return [];
  return [{ programId: row.programId, programSlug: programs.find(program => program.id === row.programId)!.slug,
    courseSlug: row.courseSlug, learnerIds: courseRecords.get(`${row.programId}:${row.courseSlug}`)!.learnerIds }];
}), asOf);

const courseSurveyReads: Array<{ row: MvpProgramRow; read: ReturnType<typeof loadMvpSurveyOutcomes> }> = [];
// Independent per offering, so they run together instead of one per loop turn.
const missingEnrollmentChecks = new Map(selectedCandidates.map((row) => {
  const check = hasMissingEnrollmentAttendance(db,
    (attendanceBySlug.get(row.courseSlug!) ?? []).filter((record) => record.program_id === row.programId).map((record) => record.student_id),
    enrolledBySlug.get(row.courseSlug!) ?? new Set<string>(), location);
  check.catch(() => undefined);
  return [`${row.programId}:${row.courseSlug}` as string, check] as const;
}));
const prefetched = scheduled.map((entry, index) => entry && {
  ...entry, delivery: (entry.overlap === true ? deliveryBySlug.get(candidateRows[index].courseSlug!) ?? [] : []) as MvpSessionDelivery[],
});

for (const [rowIndex, row] of candidateRows.entries()) {
  if (!row.courseSlug) {
    // Keep every unevaluated coverage entry visible to staff without loading an unmapped roster.
    unmappedCoverageRows.push(row);
    offeringStarts.push({ programId: row.programId, startedLearnerIds: null });
    offeringCompletions.push({ programId: row.programId, completedLearnerIds: null });
    continue;
  }


  // Apply the approved overlap rule before loading any learner evidence so
  // every aggregate and location option describes the same selected offerings.
  const { track, overlap, delivery } = prefetched[rowIndex]!;
  if (overlap !== true) {
    if (overlap === null) undatedExcluded++;
    continue;
  }
  selectedRows.push(row);
  row.deliveryReviewReason = getMvpDeliveryReviewReason(track, delivery, asOf);
  if (track?.selfPaced === true) selfPacedOfferingIds.add(row.id);
  const program = programs.find((item) => item.id === row.programId)!;
  if (includeParticipants && !canManageStudents(effectiveRoleInProgram(role, homeId, mvpGrants, program.id))) {
    throw new Error("Participant roster access is required.");
  }
  const recordsKey = `${row.programId}:${row.courseSlug}`;
  const activitySlugs = (activityScopes.get(program.id) ?? [...new Set([
    ...configs.filter((config) => config.slug === program.slug).flatMap((config) => config.tracks.map((item) => item.slug)),
    ...allOverrides.filter((item) => item.program_id === program.id).map((item) => item.track_slug),
  ])]);
  if (!activitySlugs.includes(row.courseSlug)) throw new Error("Unable to establish the course activity scope.");
  const [linkedCohorts, loadedRecords] = await Promise.all([
    includeCohorts ? cohortsByCourse.then((byCourse) => byCourse.get(recordsKey) ?? []) : undefined,
    courseRecords.get(recordsKey) ?? loadCourseRecords(row.courseSlug, row.programId),
  ]);
  if (includeCohorts) row.linkedCohorts = linkedCohorts!;
  activityScopes.set(program.id, activitySlugs);
  if (!activitySlugs.includes(row.courseSlug)) throw new Error("Unable to establish the course activity scope.");
  row.missingEnrollmentReason = await missingEnrollmentChecks.get(recordsKey)!
    ? "Attendance recorded without matching course enrollment. Historical eligibility needs review. These records are excluded from KPI totals and cannot be classified by learner status until resolved."
    : null;
  const ownership = resolveAttendanceOwnership({ programId: row.programId, courseSlug: row.courseSlug,
    learnerIds: loadedRecords.learnerIds, records: loadedRecords.attendance,
    sessions: (track?.weekSummaries ?? []).flatMap(unit => {
      if (!unit.date || !Number.isFinite(Date.parse(unit.date))) return [];
      const count = track?.unitLabel === "Session" || unit.label ? 1 : track?.sessionsPerWeek ?? 0;
      return Array.from({ length: count }, (_, index) => ({ weekNumber: unit.week, sessionNumber: index + 1, label: unit.label ?? "Session" }));
    }),
  });
  row.attendanceOwnershipReason = ownership.unavailableReason;
  let records = { ...loadedRecords, attendance: ownership.attendance };
  if (ownership.unavailableReason && !track?.selfPaced) {
    // Preserve the authorized offering and its review reason even under a status
    // filter; unknown attendance must not turn into a known empty population.
    courseRecords.set(recordsKey, records);
    row.totalParticipants = learnerStatus === "all" ? records.learnerIds.length : null;
    row.started = row.completed = row.active = row.attendanceQualified = row.attendanceRate = row.completionRate = row.learnersNeedingCheckIn = null;
    row.activeUnavailableReason = ownership.unavailableReason;
    const lifecycle = resolveMvpLifecycle(track, asOf, false);
    row.status = lifecycle.status; row.startDate = lifecycle.startDate; row.endDate = lifecycle.endDate;
    row.enrolledBeforeStart = null;
    if (learnerStatus !== "all") statusUnknownExcluded += records.learnerIds.length;
    activeReasons.add(ownership.unavailableReason);
    completionReasons.add(ownership.unavailableReason);
    kpiCompletionReasons.set(row.id, ownership.unavailableReason);
    offeringStarts.push({ programId: row.programId, startedLearnerIds: null });
    offeringCompletions.push({ programId: row.programId, completedLearnerIds: null });
    programSummaryInputs.push({ programId: row.programId, programName: row.programName, offeringId: row.id,
      enrolledLearnerIds: learnerStatus === "all" ? records.learnerIds : [], startedLearnerIds: null, completedLearnerIds: null });
    continue;
  }
  courseRecords.set(recordsKey, records);
  row.totalParticipants = records.learnerIds.length;

  // Read submission metadata only for offerings with confirmed requirements.
  // Date filters select offerings, never truncate their submission history.
  const activeConfig = getMvpOfferingActiveConfig(program.slug, row.courseSlug, approvedConfigs);
  const activeRule = toMvpActiveRule(activeConfig);
  const requiredWork = new Map<string, boolean | null>();
  const readsRequiredWork = activeConfig?.kind === "cohort" && activeConfig.requiredAssignments !== null;
  const configuredSignals = getMvpSignalPolicy(program.slug, row.courseSlug);
  // Video checkpoints are valid only for explicitly self-paced offerings.
  const signalPolicy = configuredSignals && !track?.selfPaced ? { ...configuredSignals, progress: undefined } : configuredSignals;
  // Submissions, attendance reviews and signal evidence are independent reads.
  const [submissions, reviews, signalEvidence] = await Promise.all([
    readsRequiredWork && activeConfig.requiredAssignments?.length
      ? loadMvpSubmissions(db, row.courseSlug, records.learnerIds) : [] as Awaited<ReturnType<typeof loadMvpSubmissions>>,
    inRosterBatchOrder(reviewsByCourse.get(recordsKey) ?? [], records.learnerIds),
    loadMvpSignalEvidence(db, row.courseSlug, records.learnerIds, signalPolicy, track?.selfPaced === true),
  ]);
  if (readsRequiredWork) {
    for (const learnerId of records.learnerIds) {
      requiredWork.set(learnerId, evaluateMvpRequiredWork(activeConfig, learnerId, submissions, asOf));
    }
  }
  // Evaluate membership against the full scoped roster first, then recompute
  // every learner-derived result using only matching learners in this offering.
  const verification = { programId: row.programId, reviews };
  const additionalSignals = new Map(records.learnerIds.map(learnerId => [learnerId,
    buildMvpAdditionalSignals({ learnerId, courseSlug: row.courseSlug!, asOf, activeConfig, submissions,
      policy: signalPolicy, ...signalEvidence })]));
  const fullPerformance = calculateMvpCoursePerformance(track, records.learnerIds, records.attendance, delivery, asOf, row.id, activeRule, requiredWork, verification, additionalSignals);
  const selfPacedActive = selfPacedActivity.get(recordsKey);
  if (selfPacedActive) Object.assign(fullPerformance, summarizeMvpSelfPacedActive(selfPacedActive, records.learnerIds));
  const fullCompletion = calculateMvpCompletion(track, records.learnerIds, records.attendance, delivery, asOf);
  const fullLifecycle = resolveMvpLifecycle(track, asOf, fullCompletion.completed !== null);
  const membership = selectMvpLearners(learnerStatus, records.learnerIds, {
    active: fullPerformance.activeByLearner,
    started: fullPerformance.startedLearnerIds,
    completed: fullCompletion.completedLearnerIds,
    upcoming: fullLifecycle.status === "unknown" ? null : fullLifecycle.status === "starting_soon",
    checkIns: fullPerformance.checkIns.evaluations,
  });
  statusUnknownExcluded += membership.unknownCount;
  // With no status filter the roster is unchanged, so the full-roster results below are reused.
  const rosterUnchanged = membership.ids.length === records.learnerIds.length && membership.ids.every((id, index) => id === records.learnerIds[index]);
  records = { ...records, learnerIds: membership.ids };
  courseRecords.set(recordsKey, records);
  row.totalParticipants = records.learnerIds.length;
  row.attendanceReviewNote = records.learnerIds.length > 0 && reviews.length === 0
    ? "No reviews recorded yet for this course. Recorded attendance is separate from staff-verified attendance." : null;
  // Survey reads for every course run together after the loop; results keep
  // loop order.
  const courseSurveyRead = loadMvpSurveyOutcomes(db, {
    programRowId: row.id, programId: row.programId, programSlug: program.slug,
    courseSlug: row.courseSlug, learnerIds: records.learnerIds,
    surveys: configs.find((config) => config.slug === program.slug)?.surveys ?? [], asOf,
  });
  courseSurveyRead.catch(() => undefined);
  courseSurveyReads.push({ row, read: courseSurveyRead });
  row.assessmentSummary = calculateMvpAssessment(records.learnerIds, signalPolicy?.assessment?.examId ?? null, signalEvidence.exams, asOf);
  row.assessmentAveragePercent = row.assessmentSummary.averagePercent;
  row.videoProgress = calculateMvpVideoProgress(records.learnerIds, row.courseSlug,
    signalPolicy?.progress?.requiredWeeks ?? null, signalEvidence.videos, asOf);
  row.progressRate = row.videoProgress.percent;
  const performance = rosterUnchanged ? fullPerformance
    : calculateMvpCoursePerformance(track, records.learnerIds, records.attendance, delivery, asOf, row.id, activeRule, requiredWork, verification, additionalSignals);
  if (selfPacedActive && !rosterUnchanged) Object.assign(performance, summarizeMvpSelfPacedActive(selfPacedActive, records.learnerIds));
  activeLearnersByOffering.set(row.id, performance.active === null ? null
    : [...performance.activeByLearner].filter(([, active]) => active === true).map(([id]) => id));
  const remaining = calculateMvpSessionsRemaining(track, delivery, asOf);
  if (includeParticipants) participants.push(...await loadMvpParticipants(db, {
    offering: row, programSlug: program.slug, learnerIds: records.learnerIds, asOf,
    heldSessions: performance.heldRequiredSessions, attendance: records.attendance, reviews: verification.reviews,
    activeByLearner: performance.activeByLearner,
  }));
  row.sessionsRemaining = remaining.remaining;
  row.sessionsRemainingReason = remaining.unavailableReason;
  row.attendanceQualified = performance.attendanceQualified;
  row.active = performance.active;
  row.activeUnavailableReason = !track?.selfPaced && activeConfig?.kind === "cohort" && activeConfig.requiredAssignments === null
    ? "Missing approved assignment/checkpoint requirements and deadline rules (including time zone) for this offering."
    : performance.activeUnavailableReason;
  if (row.activeUnavailableReason) activeReasons.add(row.activeUnavailableReason);
  checkInEvaluations.push(...performance.checkIns.evaluations);
  row.learnersNeedingCheckIn = performance.checkIns.learnersNeedingCheckIn;
  row.started = performance.started;
  row.attendanceRate = performance.attendanceRate;
  const completion = rosterUnchanged ? fullCompletion : calculateMvpCompletion(track, records.learnerIds, records.attendance, delivery, asOf);
  row.completed = completion.completed;
  offeringCompletions.push({ programId: row.programId, completedLearnerIds: completion.completedLearnerIds });
  row.completionRate = completion.completionRate;
  const lifecycle = resolveMvpLifecycle(track, asOf, completion.completed !== null);
  row.status = lifecycle.status;
  row.startDate = lifecycle.startDate;
  row.endDate = lifecycle.endDate;
  row.enrolledBeforeStart = lifecycle.status === "starting_soon" ? records.learnerIds.length : null;
  if (completion.unavailableReason) {
    completionReasons.add(completion.unavailableReason);
    kpiCompletionReasons.set(row.id, completion.unavailableReason);
  }
  offeringStarts.push({ programId: row.programId, startedLearnerIds: performance.startedLearnerIds });
  programSummaryInputs.push({ programId: row.programId, programName: row.programName, offeringId: row.id,
    enrolledLearnerIds: records.learnerIds, startedLearnerIds: performance.startedLearnerIds,
    completedLearnerIds: completion.completedLearnerIds });
}

  for (const { row, read } of courseSurveyReads) {
    const courseSurveys = await read;
    surveyOutcomes.push(courseSurveys);
    row.surveyResponseRate = courseSurveys.anySurveyResponseRate ?? null;
    row.surveyParticipation = courseSurveys.participation ?? [];
  }
  const startSummary = calculateMvpStartSummary(offeringStarts);
  // Program-wide answers are not course outcomes. Only whole-program admins
  // may see them, and course-filtered requests omit them rather than mislabeling
  // unfiltered totals. Keep the response program stamp as an access boundary.
  if (!courseSlug && !dateWindow.start && !dateWindow.end) {
    for (const program of programs.filter((item) => !programId || item.id === programId)) {
      if (role !== "super_admin" && allowedTrackSlugs(homeId, mvpGrants, program.id) !== null) continue;
      const programRows = selectedRows.filter((row) => row.programId === program.id);
      if (!programRows.length) continue;
      const learnerIds = [...new Set(programRows.flatMap((row) =>
        row.courseSlug ? courseRecords.get(`${row.programId}:${row.courseSlug}`)?.learnerIds ?? [] : []))];
      const surveys = configs.find((config) => config.slug === program.slug)?.surveys ?? [];
      if (!surveys.some((survey) => !survey.appliesToTracks?.length && !survey.skipForTracks?.length)) continue;
      surveyOutcomes.push(await loadMvpSurveyOutcomes(db, {
        programRowId: `program:${program.id}`, programId: program.id, programSlug: program.slug,
        courseSlug: null, learnerIds, surveys, asOf,
      }));
    }
  }
  const completionSummary = calculateMvpCompletionSummary(offeringCompletions);
  // Deduplicate across courses, but query each program with its own roster so
  // multi-program enrollment cannot broaden the response access boundary.
  const incomeResponses: MvpIncomeResponse[] = [];
  for (const id of includeDemographics ? new Set(selectedRows.map((row) => row.programId)) : []) {
    const ids = [...new Set(selectedRows.filter((row) => row.programId === id).flatMap((row) =>
      row.courseSlug ? courseRecords.get(`${row.programId}:${row.courseSlug}`)?.learnerIds ?? [] : []))];
    incomeResponses.push(...await loadMvpIncome(db, id, ids));
  }
  const upcomingEnrollments = countMvpUpcomingEnrollments(selectedRows);
  const selectedLearnerIds = new Set([...courseRecords.values()].flatMap((records) => records.learnerIds));
  // A selected location's roster total would reveal its suppressed cell even
  // if the geographic chart itself were omitted. Do not return that payload.
  if (location && (isSmallMvpCount(selectedLearnerIds.size) || [...courseRecords.values()].some(
    records => isSmallMvpCount(new Set(records.learnerIds).size)))) throw new Error(MVP_SUPPRESSION_REASON);
  for (const id of demographicLearners.keys()) if (!selectedLearnerIds.has(id)) demographicLearners.delete(id);

  // Events remain a separate, opt-in source; course-only grants never expand
  // to program-wide event access and ticket counts never alter learner KPIs.
  const events = includeEvents ? await loadMvpEvents(db, programs.filter(program =>
    (!programId || program.id === programId) && (role === "super_admin" || allowedTrackSlugs(homeId, mvpGrants, program.id) === null)
  ).map(program => program.id), { programId, courseSlug, city: location, learnerStatus, startDate: dateWindow.start, endDate: dateWindow.end }, asOf) : undefined;

  const activeCoverage = buildMvpActiveCoverage([...selectedRows, ...unmappedCoverageRows].map(row => activeLearnersByOffering.get(row.id) ?? null));
  return protectMvpGeography({
    scopeLabel: programId ? programs.find((program) => program.id === programId)!.name
      : role === "super_admin" ? "Organization overview" : "Your accessible programs",
    appliedFilters: { programId, courseSlug, city: location, learnerStatus, startDate: dateWindow.start, endDate: dateWindow.end },
    filterOptions: {
      programs: programs.map(({ id, name }) => ({ id, name })),
      courses: rows.map((row) => ({ programId: row.programId, slug: row.courseSlug!, name: row.courseName! })),
      cities: [...availableLocations].sort((a, b) => a.localeCompare(b, "en-US")),
    },
    summary: {
      ...startSummary, ...completionSummary, upcomingEnrollments,
      uniqueActiveLearners: activeCoverage.evaluated === activeCoverage.total ? activeCoverage.value : null, activeCoverage,
      coverage: buildKpiCoverage(offeringStarts, offeringCompletions, selectedRows),
    },
    programs: selectedRows, commitments: [], checkInEvaluations, surveyOutcomes,
    ...(includeParticipants && { participants }),
    overviewParticipation: buildMvpOverviewParticipation(selectedRows, surveyOutcomes),
    staffReview: buildMvpStaffReview(selectedRows, checkInEvaluations),
    kpiDataReview: buildKpiDataReview([...selectedRows, ...unmappedCoverageRows], kpiCompletionReasons, selfPacedOfferingIds),
    ...(events && { events }),
    ...((includeDemographics || includeLocations) && { geography: calculateMvpGeography(geographyProfiles.filter(profile => selectedLearnerIds.has(profile.id))) }),
    programSummaries: calculateMvpProgramSummaries(programSummaryInputs),
    historicalCoverage: {
      status: "unavailable", allTimeUniqueLearnersStarted: null, allTimeUniqueLearnersCompleted: null,
      reason: "Current rosters do not reconstruct removed enrollments. Alumni enrollments do not establish verified starts or completions.",
    },
    cohortCoverage: { status: "unavailable",
      reason: "Course activity is not linked to historical cohort membership; profile cohort assignments cannot establish cohort-specific results." },
    ...((includeDemographics || includeLocations) && { locations: calculateMvpLocations(learnerLocations.filter((learner) => selectedLearnerIds.has(learner.id))) }),
    ...(includeDemographics && { demographics: [calculateMvpAges([...demographicLearners.values()], asOf),
      calculateMvpIncome([...demographicLearners.keys()], incomeResponses)] }),
    freshness: { fetchedAt: new Date().toISOString(), sourceUpdatedAt: null, lastValidatedAt: null, lastValidatedBy: null },
    metricDefinitions: [
      { key: "progressRate", label: "Configured required-video progress", denominator: "Selected learners × configured required video weeks",
        definition: "Recorded watched learner/week pairs divided by configured required-video opportunities. This is not overall course completion or attendance.",
        unavailableReason: selectedRows.some(row => row.progressRate === null) ? "A self-paced required-video mapping and valid progress records are needed." : null },
      { key: "assessmentAveragePercent", label: "Latest mapped assessment average", denominator: "Learners with a valid latest completed mapped attempt",
        definition: "Mean of learner percentages on the mapped assessment; one latest completed attempt per learner. Missing or invalid attempts are excluded; coverage counts accompany each offering.",
        unavailableReason: selectedRows.some(row => row.assessmentAveragePercent == null) ? "A mapped assessment and valid completed attempts are needed." : null },
      { key: "surveyResponseRate", label: "Responded to any mapped course survey", denominator: "Selected eligible current learners",
        definition: "Distinct selected learners completing at least one explicitly course-mapped survey divided by the selected roster. This does not mean all surveys completed; per-survey rates are supplied separately.",
        unavailableReason: selectedRows.some(row => row.surveyResponseRate === null) ? "No explicitly mapped survey or no eligible learners." : null },
      { key: "sessionsRemaining", label: "Required sessions remaining", denominator: "Complete required teaching schedule",
        definition: "Required sessions not yet verified as delivered, including overdue sessions. Optional extras and future completed flags do not reduce the count.",
        unavailableReason: selectedRows.some((row) => row.sessionsRemaining == null) ? "Some offerings lack complete schedules or verified delivery status." : null },
      { key: "learnerStatus", label: "Learner status selection", denominator: null,
        definition: "Status is evaluated within each offering. Results include only verified matches and use their full-offering evidence. Enrolled before start means current enrollment in a future offering; it does not reconstruct historical enrollment dates. Statuses may overlap.",
        unavailableReason: statusUnknownExcluded ? `${statusUnknownExcluded} learner/offering participation(s) excluded because the selected status cannot be verified. These learners are not classified as inactive; zero matches does not mean nobody qualifies.` : null },
      { key: "attendanceQualified", label: "Meets 80% attendance", denominator: "Required sessions verified as held so far",
        definition: "Current learners with recorded attendance at 80% or more of required sessions verified as held so far, across the selected offering—not only the filter dates. This is the attendance criterion only, not full active status. Future sessions, optional extras, and duplicate check-ins do not add credit.",
        unavailableReason: selectedRows.some((row) => row.attendanceQualified == null) ? "Some offerings have no verified held-session denominator." : null },
      { key: "active", label: "Active learners", denominator: null,
        definition: "Distinct current learners meeting their offering’s configured Active rule. Confirmed self-paced offerings use qualifying submitted work or marked-watched acknowledgments recorded by the evaluation time; acknowledgments are not proof of viewing. Cohort offerings use their approved attendance and required-work rules. Partial totals count only fully evaluated offerings and show coverage; the complete total remains unavailable when any offering is unknown.",
        unavailableReason: activeReasons.size ? [...activeReasons].join(" ") : null },
      { key: "dateWindow", label: "Selected program dates", denominator: null,
        definition: "Dates select overlapping course offerings. Results cover each selected offering in full, using evidence available now—not only activity during the selected dates. Program-wide surveys are omitted when dates are selected because they cannot be attributed to a dated offering.",
        unavailableReason: undatedExcluded ? `${undatedExcluded} offering(s) excluded because their schedule cannot establish date overlap.` : null },
      { key: "uniqueLearnersCompleted", label: "Learners with a course completion", denominator: null,
        definition: "Distinct current learners with at least one verified attendance-based course completion across the selected accessible courses. This is not graduation from an entire program or an all-time historical count. Dashboard partial totals include only evaluable courses and show evaluation coverage; they are lower bounds, not complete totals. Export summary values remain Unavailable when the complete total is unknown.",
        unavailableReason: completionSummary.uniqueLearnersCompleted === null ? "At least one selected course cannot yet be evaluated for completion; the dashboard shows a labeled partial total with evaluated-course coverage when evidence is available. This is a lower bound, not the full total; when no courses can be evaluated, the result remains Unavailable." : null },
      { key: "programParticipationsCompleted", label: "Learner/program pairs with a course completion", denominator: null,
        definition: "Distinct learner/program pairs with at least one verified course completion. Multiple completed courses in one program count once per learner; completion of all program requirements is not established. Dashboard partial totals include only evaluable courses and show evaluation coverage; they are lower bounds, not complete totals. Export summary values remain Unavailable when the complete total is unknown.",
        unavailableReason: completionSummary.programParticipationsCompleted === null ? "At least one selected course cannot yet be evaluated for completion; the dashboard shows a labeled partial total with evaluated-course coverage when evidence is available. This is a lower bound, not the full total; when no courses can be evaluated, the result remains Unavailable." : null },
      { key: "status", label: "Course lifecycle", denominator: null,
        definition: "Starting soon means a future scheduled start, without a fixed look-ahead window. Active covers the dated schedule. Completed requires the scheduled end to have passed and required delivery to be verified. Undated and self-paced courses may remain unknown.",
        unavailableReason: selectedRows.some((row) => row.status === "unknown") ? "Some courses lack complete schedule or delivery information." : null },
      { key: "upcomingEnrollments", label: "Upcoming enrollments", denominator: null,
        definition: "Current enrollment counts across selected future courses; repeat learners may count in multiple courses. No enrollment target comparison is implied. Dashboard partial totals include only evaluable courses and show evaluation coverage; they are lower bounds, not complete totals. Export summary values remain Unavailable when the complete total is unknown.",
        unavailableReason: upcomingEnrollments === null ? "Some selected courses lack lifecycle or enrollment information; the dashboard shows a labeled partial total with evaluated-course coverage when evidence is available. This is a lower bound, not the full total; when no courses can be evaluated, the result remains Unavailable." : null },
      { key: "learnersNeedingCheckIn", label: "Learners needing a check-in", denominator: null,
        definition: "Evaluates verified missed sessions and configured overdue mandatory work, assessment cutoffs and self-paced video checkpoints. Only mapped rules are evaluated; missing attendance alone does not confirm absence.",
        unavailableReason: checkInEvaluations.some((item) => item.checkInStatus === "not_evaluated")
          ? "Some learners require verified absence/eligibility information before this count can be calculated." : null },
      { key: "completed", label: "Course completions", denominator: null,
        definition: "Current enrolled learners with at least 80% attendance across the full required course schedule, after every required session is marked completed. This does not issue or count certificates.",
        unavailableReason: completionReasons.size ? [...completionReasons].join(" ") : null },
      { key: "completionRate", label: "Course completion rate", denominator: "Current eligible learner roster for the course",
        definition: "Attendance-based course completions divided by current course participants. Historical enrollment changes are not reconstructed.",
        unavailableReason: completionReasons.size ? [...completionReasons].join(" ") : null },
      { key: "uniqueLearnersStarted", label: "Unique learners started", denominator: null,
        definition: "Distinct current learners with kickoff/first-session attendance across the selected accessible courses. This is recorded evidence, not a historical all-time service count. Dashboard partial totals include only evaluable courses and show evaluation coverage; they are lower bounds, not complete totals. Export summary values remain Unavailable when the complete total is unknown.",
        unavailableReason: startSummary.uniqueLearnersStarted === null ? "At least one selected course lacks a verified start mapping; the dashboard shows a labeled partial total with evaluated-course coverage when evidence is available. This is a lower bound, not the full total; when no courses can be evaluated, the result remains Unavailable." : null },
      { key: "programParticipationsStarted", label: "Program participations started", denominator: null,
        definition: "Distinct learner/program pairs with recorded kickoff/first-session attendance. Multiple courses in the same program count once per learner. Dashboard partial totals include only evaluable courses and show evaluation coverage; they are lower bounds, not complete totals. Export summary values remain Unavailable when the complete total is unknown.",
        unavailableReason: startSummary.programParticipationsStarted === null ? "At least one selected course lacks a verified start mapping; the dashboard shows a labeled partial total with evaluated-course coverage when evidence is available. This is a lower bound, not the full total; when no courses can be evaluated, the result remains Unavailable." : null },
      { key: "totalParticipants", label: "Participants", denominator: null,
      definition: "Current course enrollment records for students, excluding staff and test accounts. This is not a people-served count. Courses include historical definitions; lifecycle filtering is not connected yet.", unavailableReason: null },
      { key: "started", label: "Started", denominator: null,
        definition: "Current learners with recorded attendance at an explicitly dated kickoff or first teaching session. For multi-session teaching units, only session 1 of the earliest dated unit qualifies. Check-ins must match the selected program, course, and learner.",
        unavailableReason: selectedRows.some((row) => row.started === null) ? "Some course start mappings are unavailable." : null },
      { key: "attendanceRate", label: "Recorded session attendance", denominator: "Current learners multiplied by eligible sessions explicitly marked completed",
        definition: "Attendance across required sessions explicitly marked completed in the course editor. This may cover only part of the delivered program and uses the current roster, not historical eligibility.",
        unavailableReason: selectedRows.some((row) => row.attendanceRate === null) ? "Some courses lack a verified schedule, completed sessions, or a nonempty roster." : null }],
  });
}
