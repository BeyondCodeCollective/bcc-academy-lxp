import "server-only";
import { getSessionContext } from "@/lib/auth/session";
import { isPreviewingAsStudent } from "@/lib/auth/preview-mode";
import { allowedProgramIds, allowedTrackSlugs, type ProgramGrant } from "@/lib/auth/program-access";
import { canViewMvp, canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { loadLearnerOptions } from "./learner-options";
import { loadLearnerRoster, parseLearnerQuery, type LearnerQueryParams } from "./learner-roster";
import { paginateLearners, parseLearnerPagination } from "./learner-pagination";
import { parseLearnerSort, sortLearners } from "./learner-sort";
import { loadLearnerProgress } from "./learner-progress";
import { loadLearnerActivity } from "./learner-activity";
import { loadLearnerSessionContext, summarizeLearnerSessionContext } from "./learner-summary";
import { loadLearnerAttendance } from "./learner-attendance";
import { evaluateLearnerCheckIns } from "./learner-check-ins";
import { filterLearnersByChart } from "./learner-chart-filter";
import { parseChartSelection } from "./learner-chart-selection";

export type LearnerProgramScope = {
  id: string; name: string; slug: string;
  // null means program-wide access; never interpret [] as unrestricted.
  courseSlugs: string[] | null;
};

// Filter options depend only on the authorized scope, which is re-read on every
// request and is part of the key, so a grant change takes effect immediately.
const OPTIONS_TTL_MS = 30_000;
const optionsCache = new Map<string, { at: number; value: Promise<Awaited<ReturnType<typeof loadLearnerOptions>>> }>();
function loadCachedLearnerOptions(db: Parameters<typeof loadLearnerOptions>[0], userId: string, programs: LearnerProgramScope[]) {
  const key = JSON.stringify([userId, programs.map(p => [p.id, p.courseSlugs])]);
  const now = Date.now();
  for (const [k, entry] of optionsCache) if (now - entry.at > OPTIONS_TTL_MS) optionsCache.delete(k);
  const hit = optionsCache.get(key);
  if (hit) return hit.value;
  if (optionsCache.size >= 50) optionsCache.delete(optionsCache.keys().next().value as string);
  const value = loadLearnerOptions(db, programs);
  value.catch(() => { if (optionsCache.get(key)?.value === value) optionsCache.delete(key); });
  optionsCache.set(key, { at: now, value });
  return value;
}

// Server-only entry point. Every roster request rechecks access; no caller can
// supply a trusted scope or bypass student-preview restrictions.
async function loadAuthorizedLearnerContext(params: LearnerQueryParams = {}) {
  const context = await getSessionContext();
  const role = context?.student?.role ?? "student";
  if (!context?.userId || !canViewMvp(role) || !canManageStudents(role) || await isPreviewingAsStudent(role)) {
    throw new Error("Learner access is required.");
  }
  if (Array.isArray(params.programId) || (params.programId !== undefined && typeof params.programId !== "string")) {
    throw new Error("Choose one program.");
  }
  const requested = params.programId?.trim() || null;
  const filters = parseLearnerQuery(params);
  const requestedPage = parseLearnerPagination(params);
  const sorting = parseLearnerSort(params);
  const chartSelection = parseChartSelection(params.chartSelection);
  const db = createServiceClient();
  let homeId: string | null = null;
  const grants: ProgramGrant[] = [];
  if (role !== "super_admin") {
    const home = await db.from("students").select("program_id").eq("id", context.userId).single();
    if (home.error || !home.data || (home.data.program_id !== null && typeof home.data.program_id !== "string")) throw new Error("Unable to verify learner access.");
    homeId = home.data.program_id;
    let cursor: string | null = null;
    while (true) {
      let query = db.from("staff_program_access").select("id, program_id, role, track_slug")
        .eq("student_id", context.userId).order("id").limit(500);
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query;
      if (error || !Array.isArray(data)) throw new Error("Unable to verify learner access.");
      if (!data.length) break;
      for (const row of data) {
        if (typeof row.id !== "string" || typeof row.program_id !== "string" || !["admin", "instructor"].includes(row.role) || (row.track_slug !== null && typeof row.track_slug !== "string")) throw new Error("Unable to verify learner access.");
        // Instructor grants cannot broaden an admin course grant.
        if (canViewMvp(row.role) && canManageStudents(row.role)) grants.push({ programId: row.program_id, role: row.role, trackSlug: row.track_slug });
      }
      const next: string = data[data.length - 1].id;
      if (!next || (cursor !== null && next <= cursor)) throw new Error("Learner access pagination did not advance.");
      cursor = next;
    }
  }
  const allowed = allowedProgramIds(homeId, grants);
  if (role !== "super_admin" && requested && !allowed.includes(requested)) throw new Error("The selected program is unavailable.");
  const programs: LearnerProgramScope[] = [];
  let cursor: string | null = null;
  if (role === "super_admin" || allowed.length) while (true) {
    let query = db.from("programs").select("id, name, slug").order("id").limit(500);
    if (role !== "super_admin") query = query.in("id", allowed);
    if (requested) query = query.eq("id", requested);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) throw new Error("Unable to load authorized learner programs.");
    if (!data.length) break;
    for (const row of data) {
      if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.slug !== "string" || (role !== "super_admin" && !allowed.includes(row.id)) || (requested && row.id !== requested)) throw new Error("Unable to load authorized learner programs.");
      programs.push({ id: row.id, name: row.name, slug: row.slug, courseSlugs: role === "super_admin" ? null : allowedTrackSlugs(homeId, grants, row.id) });
    }
    const next: string = data[data.length - 1].id;
    if (!next || (cursor !== null && next <= cursor)) throw new Error("Learner program pagination did not advance.");
    cursor = next;
  }
  if (requested && !programs.some(program => program.id === requested)) throw new Error("The selected program is unavailable.");
  const options = await loadCachedLearnerOptions(db, context.userId, programs);
  return { db, userId: context.userId, programs, options, filters, requestedPage, sorting, requested, chartSelection };
}

// Options-only page entry point: rechecks access/preview mode, but never reads
// the learner roster or activity. No caller-supplied permission scope is trusted.
export async function getMvpLearnerFilterOptions() {
  return (await loadAuthorizedLearnerContext()).options;
}

// Resolve membership before reading evidence. A browser-supplied ID is never
// an authorization grant, and directory pagination does not constrain this read.
export async function getMvpLearnerEvidence(learnerId: string, params: LearnerQueryParams = {}) {
  const { db, programs, options, filters, chartSelection } = await loadAuthorizedLearnerContext(params);
  if (typeof learnerId !== "string" || !learnerId.trim() || learnerId.length > 200) throw new Error("Invalid learner.");
  const roster = await loadLearnerRoster(db, options, filters);
  const learner = roster.find(row => row.id === learnerId);
  if (!learner) return null;
  const asOf = new Date();
  const population = chartSelection ? roster : [learner];
  const sessions = await loadLearnerSessionContext(db, population, asOf);
  const activity = await loadLearnerActivity(db, population, asOf);
  const attendance = await loadLearnerAttendance(db, activity, sessions.heldByOffering, asOf);
  const evaluated = evaluateLearnerCheckIns(attendance, programs, asOf).map(row => ({ ...row,
    enrollments: row.enrollments.filter(e => filters.status === "all" || e.status === filters.status),
  })).filter(row => row.enrollments.length > 0);
  const selected = chartSelection ? filterLearnersByChart(evaluated, chartSelection).learners : evaluated;
  const enrollments = selected.find(row => row.id === learnerId)?.enrollments ?? [];
  if (!enrollments.length) return null;
  // Only metadata from the safe attendance/activity/check-in projections leaves
  // this boundary. No raw records, review notes, content, or storage URLs.
  return { id: learner.id, asOf: asOf.toISOString(), enrollments: enrollments.map(e => ({
    programId: e.programId, programName: e.programName, courseSlug: e.courseSlug, courseName: e.courseName,
    status: e.status, hasStartEvidence: e.hasStartEvidence, attendanceUnavailableReason: e.attendanceUnavailableReason,
    attendanceSessions: e.attendanceSessions?.map(s => ({ weekNumber: s.weekNumber, sessionNumber: s.sessionNumber, state: s.state })) ?? null,
    weeklyMilestones: e.weeklyMilestones.map(w => ({ weekNumber: w.weekNumber,
      submission: { at: w.submission.at, state: w.submission.state },
      reflection: { at: w.reflection.at, state: w.reflection.state },
      markedWatched: { at: w.markedWatched.at, state: w.markedWatched.state } })),
    checkIn: e.checkIn,
  })) };
}

// The evaluated roster depends on who is asking, their authorized scope and the
// filters, never on sort or page. Cache it briefly so sort, page and repeat
// searches skip the evidence loaders. Access is rechecked on every request
// before the cache is consulted, and the scope is part of the key.
const EVALUATED_TTL_MS = 30_000;
const EVALUATED_MAX = 50;
type EvaluatedSet = Awaited<ReturnType<typeof evaluateLearnersData>>;
const evaluatedCache = new Map<string, { at: number; value: Promise<EvaluatedSet> }>();

export function clearLearnerEvaluationCache() { evaluatedCache.clear(); optionsCache.clear(); }

async function evaluateLearnersData(context: Awaited<ReturnType<typeof loadAuthorizedLearnerContext>>) {
  const { db, programs, options, filters, chartSelection } = context;
  const matching = await loadLearnerRoster(db, options, filters);
  const asOf = new Date();
  // The check-in count and status filters require complete scoped evidence.
  // Batch loaders must finish before counting; only the returned directory is paginated.
  // Schedule context and activity are independent reads, so they load together.
  const [sessionContext, activity] = await Promise.all([
    loadLearnerSessionContext(db, matching, asOf),
    loadLearnerActivity(db, matching, asOf),
  ]);
  const attendance = await loadLearnerAttendance(db, activity, sessionContext.heldByOffering, asOf);
  const evaluated = evaluateLearnerCheckIns(attendance, programs, asOf);
  const baseFiltered = filters.status === "all" ? evaluated : evaluated.map(learner => ({ ...learner,
    enrollments: learner.enrollments.filter(enrollment => enrollment.status === filters.status),
  })).filter(learner => learner.enrollments.length > 0);
  const { learners: filtered, charts } = filterLearnersByChart(baseFiltered, chartSelection);
  const needsCheckIn = new Set(filtered.filter(learner => learner.enrollments.some(enrollment =>
    enrollment.status === "needs_check_in" && enrollment.checkIn.attentionFlags.length > 0)).map(learner => learner.id)).size;
  const summary = { ...(filters.status === "all" && !chartSelection ? sessionContext.summary : summarizeLearnerSessionContext(filtered, sessionContext.heldByOffering, asOf)), needsCheckIn };
  return { filtered, charts, summary };
}

export async function getMvpLearnersData(params: LearnerQueryParams = {}) {
  const context = await loadAuthorizedLearnerContext(params);
  const { userId, programs, options, filters, requestedPage, sorting, requested, chartSelection } = context;
  const key = JSON.stringify([userId, programs.map(p => [p.id, p.courseSlugs]), filters, chartSelection ?? null]);
  const now = Date.now();
  for (const [k, entry] of evaluatedCache) if (now - entry.at > EVALUATED_TTL_MS) evaluatedCache.delete(k);
  let hit = evaluatedCache.get(key);
  if (!hit) {
    if (evaluatedCache.size >= EVALUATED_MAX) evaluatedCache.delete(evaluatedCache.keys().next().value as string);
    const value = evaluateLearnersData(context);
    // A failed evaluation is never cached, so an error never lingers as the answer.
    value.catch(() => { if (evaluatedCache.get(key)?.value === value) evaluatedCache.delete(key); });
    hit = { at: now, value };
    evaluatedCache.set(key, hit);
  }
  const { filtered, charts, summary } = await hit.value;
  const page = paginateLearners(sortLearners(filtered, sorting), requestedPage);
  const directory = await loadLearnerProgress(page.directory, programs);
  return { state: "directory_ready" as const, programs, options, filters, sorting, selectedProgramId: requested, directory, pagination: page.pagination, summary, attendanceBySession: charts.attendance, weeklyMilestones: charts.milestones };
}
