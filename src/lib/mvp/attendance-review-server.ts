import "server-only";
import { requireCapability } from "@/app/dashboard/admin/actions-shared";
import { allowedProgramIds, allowedTrackSlugs } from "@/lib/auth/program-access";
import { getHomeProgramForTrack } from "@/lib/programs";
import { resolveScopeTrackSlugs } from "@/lib/programs/scope";
import { buildMvpSchedule, type MvpScheduleInput } from "./schedule";
import { parseMvpReviewDecision, parseMvpReviewScope, type MvpReviewDecision, type MvpReviewScope } from "./attendance-finalization";
import { resolveAttendanceOwnership, type StampedAttendance } from "./attendance-ownership";
import type { MvpAttendanceReview } from "./attendance-verification";

export type MvpSavedReview = MvpAttendanceReview & { supersedes_id: string | null; review_reason: string | null };

// Reauthorize each operation, including corrections and history reads. An
// grant remains bound to its program and course. Sign-off also needs an owner assignment.
async function authorize(decision: MvpReviewScope) {
  const actor = await requireCapability("facilitate_cohort");
  if (!["instructor", "admin", "super_admin"].includes(actor.role)) throw new Error("MVP review access is required.");
  const grants = actor.grants;
  if (actor.role !== "super_admin") {
    const tracks = allowedTrackSlugs(actor.programId, grants, decision.programId);
    if (!allowedProgramIds(actor.programId, grants).includes(decision.programId) ||
        (tracks !== null && !tracks.includes(decision.courseSlug))) throw new Error("MVP review access is required.");
  }
  const program = await actor.svc.from("programs").select("slug").eq("id", decision.programId).single();
  if (program.error || !program.data) throw new Error("Unable to verify review program.");
  const slugs = await resolveScopeTrackSlugs({ ids: [decision.programId], slugs: [program.data.slug] });
  if (!slugs.includes(decision.courseSlug)) throw new Error("Course is not in the selected program.");
  // Current enrollment establishes the scoped learner, not historical eligibility.
  // That separate staff attestation and its evidence reference are mandatory.
  const roster = await actor.svc.from("student_tracks").select("id")
    .eq("program_id", decision.programId).eq("track_slug", decision.courseSlug)
    .eq("student_id", decision.learnerId).limit(1);
  if (roster.error || !roster.data?.length) throw new Error("Unable to verify the learner's enrollment.");
  return actor;
}

// Independently resolve the canonical schedule. Missing settings fail closed;
// elapsed dates alone do not prove delivery, and optional extras never qualify.
async function verifyHeldSession(actor: Awaited<ReturnType<typeof authorize>>, decision: MvpReviewDecision, asOf: Date) {
  const home = getHomeProgramForTrack(decision.courseSlug);
  const base = home?.tracks.find(track => track.slug === decision.courseSlug);
  let ownerId = decision.programId;
  if (home) {
    const owner = await actor.svc.from("programs").select("id").eq("slug", home.slug).single();
    if (owner.error || !owner.data) throw new Error("Unable to verify schedule owner.");
    ownerId = owner.data.id;
  }
  const columns = "start_date, total_weeks, sessions_per_week, last_session_day_offset, unit_label, week_summaries, self_paced";
  const result = await actor.svc.from("track_overrides").select(columns).eq("program_id", ownerId).eq("track_slug", decision.courseSlug).maybeSingle();
  if (result.error) throw new Error("Unable to verify schedule.");
  let o = result.data;
  if (!o && ownerId !== decision.programId) {
    const fallback = await actor.svc.from("track_overrides").select(columns)
      .eq("program_id", decision.programId).eq("track_slug", decision.courseSlug).maybeSingle();
    if (fallback.error) throw new Error("Unable to verify shared course schedule.");
    o = fallback.data;
  }
  const startDate = o?.start_date ?? base?.startDate;
  const totalWeeks = o?.total_weeks ?? base?.totalWeeks;
  const sessionsPerWeek = o?.sessions_per_week ?? base?.sessionsPerWeek;
  // Builder courses leave the offset unset; the platform reads that as 0 (programs/server.ts).
  const lastSessionDayOffset = o?.last_session_day_offset ?? base?.lastSessionDayOffset ?? 0;
  const track: MvpScheduleInput["track"] = startDate && totalWeeks != null && sessionsPerWeek != null && lastSessionDayOffset != null ? {
    slug: decision.courseSlug, name: decision.courseSlug, shortName: decision.courseSlug,
    startDate, totalWeeks, sessionsPerWeek, lastSessionDayOffset,
    startDateTbd: o?.start_date ? false : base?.startDateTbd,
    selfPaced: o?.self_paced ?? base?.selfPaced, unitLabel: o?.unit_label ?? base?.unitLabel,
    weekSummaries: o?.week_summaries ?? base?.weekSummaries ?? [],
  } : null;
  const schedule = buildMvpSchedule({ track, asOf, verifiedStartSessions: null, confirmedHeldSessions: null });
  if (!schedule.scheduledRequiredSessions?.some(slot => slot.weekNumber === decision.weekNumber && slot.sessionNumber === decision.sessionNumber)) {
    throw new Error("Only required sessions already held can be reviewed.");
  }
  // Session content is keyed by course slug, not its potentially stale program stamp.
  const delivery = await actor.svc.from("session_content").select("status, status_2, status_3")
    .eq("track", decision.courseSlug).eq("week_number", decision.weekNumber).limit(2);
  const field = (["status", "status_2", "status_3"] as const)[decision.sessionNumber - 1];
  if (delivery.error || delivery.data?.length !== 1 || delivery.data[0][field] !== "completed") {
    throw new Error("Session delivery must be verified without conflicting records.");
  }
  // Read the same learner/course evidence as the dashboard. Never infer historical
  // ownership from current enrollment or silently drop a conflicting stamp.
  const records: StampedAttendance[] = [];
  let cursor: string | null = null;
  while (true) {
    let query = actor.svc.from("attendance")
      .select("id, program_id, student_id, track, week_number, session_number, checked_in_at")
      .eq("track", decision.courseSlug).eq("student_id", decision.learnerId).order("id").limit(500);
    if (cursor) query = query.gt("id", cursor);
    const page = await query;
    if (page.error || !Array.isArray(page.data)) throw new Error("Unable to verify check-in ownership.");
    if (!page.data.length) break;
    const next: string = page.data[page.data.length - 1].id;
    if (!next || (cursor !== null && next <= cursor)) throw new Error("Check-in pagination did not advance.");
    records.push(...page.data as StampedAttendance[]);
    cursor = next;
  }
  const ownership = resolveAttendanceOwnership({ programId: decision.programId, courseSlug: decision.courseSlug,
    learnerIds: [decision.learnerId], records, sessions: schedule.scheduledRequiredSessions ?? [] });
  if (ownership.unavailableReason) throw new Error(ownership.unavailableReason);
  if (decision.outcome === "absent" && ownership.attendance.some(row =>
    row.week_number === decision.weekNumber && row.session_number === decision.sessionNumber)) {
    throw new Error("Resolve conflicting check-in evidence before confirming absence.");
  }
}

type Submission = {
  id: string; decision: MvpReviewDecision; submitted_by: string; submitted_at: string;
  finalized_review_id: string | null;
};

async function isOwner(actor: Awaited<ReturnType<typeof authorize>>, programId: string) {
  const result = await actor.svc.from("mvp_attendance_review_owners").select("student_id")
    .eq("program_id", programId).eq("student_id", actor.userId).maybeSingle();
  if (result.error) throw new Error("Unable to verify program-owner assignment.");
  return !!result.data;
}

function rpcError(error: { code?: string } | null, data: unknown) {
  if (error?.code === "40001") throw new Error("Attendance review changed. Reload before submitting or signing off.");
  if (error || !data) throw new Error("Attendance review was not saved.");
}

// Pending evidence lives outside the finalized table used by KPI readers.
export async function submitMvpAttendanceReview(input: unknown) {
  const decision = parseMvpReviewDecision(input);
  const actor = await authorize(decision);
  await verifyHeldSession(actor, decision, new Date());
  const result = await actor.svc.rpc("submit_mvp_attendance_review", { p_decision: decision, p_actor: actor.userId });
  rpcError(result.error, result.data);
  return { id: (result.data as Submission).id };
}

// Approval selects immutable stored evidence; clients cannot replace its outcome.
export async function finalizeMvpAttendanceReview(input: unknown): Promise<MvpSavedReview> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid sign-off.");
  const { submissionId, ...scopeInput } = input as Record<string, unknown>;
  if (typeof submissionId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(submissionId)) throw new Error("Invalid submission.");
  const scope = parseMvpReviewScope(scopeInput);
  const actor = await authorize(scope);
  if (!await isOwner(actor, scope.programId)) throw new Error("Assigned program-owner sign-off is required.");
  const loaded = await submissionQuery(actor, scope).eq("id", submissionId).single();
  if (loaded.error || !loaded.data) throw new Error("Unable to load submitted evidence.");
  const submission = loaded.data as Submission;
  if (submission.submitted_by === actor.userId) throw new Error("Another assigned program owner must sign off on your evidence.");
  if (submission.finalized_review_id) throw new Error("This submission has already been finalized. Reload the review.");
  const decision = parseMvpReviewDecision(submission.decision);
  if (Object.entries(scope).some(([key, value]) => decision[key as keyof MvpReviewScope] !== value)) throw new Error("Submission scope does not match.");
  await verifyHeldSession(actor, decision, new Date());
  const result = await actor.svc.rpc("approve_mvp_attendance_review", {
    p_submission: submissionId, p_actor: actor.userId, p_held_at: new Date().toISOString(),
  });
  rpcError(result.error, result.data);
  return result.data as MvpSavedReview;
}

function submissionQuery(actor: Awaited<ReturnType<typeof authorize>>, scope: MvpReviewScope) {
  return actor.svc.from("mvp_attendance_review_submissions")
    .select("id, decision, submitted_by, submitted_at, finalized_review_id")
    .eq("program_id", scope.programId).eq("track_slug", scope.courseSlug).eq("student_id", scope.learnerId)
    .eq("week_number", scope.weekNumber).eq("session_number", scope.sessionNumber);
}

export async function readMvpAttendanceReviewWorkflow(input: unknown) {
  const scope = parseMvpReviewScope(input);
  const actor = await authorize(scope);
  const canFinalize = await isOwner(actor, scope.programId);
  const history = await readMvpAttendanceReviewHistory(scope);
  const submissions: Submission[] = [];
  let cursor: string | null = null;
  while (true) {
    let query = submissionQuery(actor, scope).order("id").limit(500);
    if (cursor) query = query.gt("id", cursor);
    const result = await query;
    if (result.error || !Array.isArray(result.data)) throw new Error("Unable to load submitted attendance evidence.");
    if (!result.data.length) break;
    const next: string = result.data[result.data.length - 1].id;
    if (!next || (cursor !== null && next <= cursor)) throw new Error("Submission pagination did not advance.");
    submissions.push(...result.data as Submission[]);
    cursor = next;
  }
  return {
    revision: history.at(-1)?.revision ?? 0,
    submissions: submissions.map(row => ({ id: row.id, decision: parseMvpReviewDecision(row.decision),
      submittedAt: row.submitted_at, submittedBy: row.submitted_by, finalized: !!row.finalized_review_id,
      canFinalize: canFinalize && row.submitted_by !== actor.userId && !row.finalized_review_id })),
    history: history.map(row => ({ revision: row.revision, outcome: row.outcome, reason: row.review_reason,
      recordedBy: row.recorded_by, recordedAt: row.recorded_at })),
  };
}

// Complete per-learner/session audit history; unknown/missing migration errors
// do not masquerade as an empty history. The original reviews remain intact.
export async function readMvpAttendanceReviewHistory(input: unknown): Promise<MvpSavedReview[]> {
  const decision = parseMvpReviewScope(input);
  const actor = await authorize(decision);
  const history: MvpSavedReview[] = [];
  let cursor = 0;
  while (true) {
    const result = await actor.svc.from("mvp_attendance_reviews").select("*")
      .eq("program_id", decision.programId).eq("track_slug", decision.courseSlug).eq("student_id", decision.learnerId)
      .eq("week_number", decision.weekNumber).eq("session_number", decision.sessionNumber)
      .gt("revision", cursor).order("revision").limit(500);
    if (result.error || !Array.isArray(result.data)) throw new Error("Unable to load attendance review history.");
    if (!result.data.length) return history;
    const next = result.data[result.data.length - 1].revision;
    if (!Number.isSafeInteger(next) || next <= cursor) throw new Error("Review history pagination did not advance.");
    history.push(...result.data as MvpSavedReview[]);
    cursor = next;
  }
}
