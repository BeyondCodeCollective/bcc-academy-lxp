import type { MvpActiveResult } from "./active-learners";

export type MvpSelfPacedActivity = {
  programId: string;
  courseSlug: string;
  learnerId: string;
  // Only the three explicitly recognized kinds qualify. Other activity is ignored.
  kind: string;
  // Adapters map submitted_at, never created_at/updated_at (draft saves).
  submittedAt?: string | null;
  // Maps video_watched_at: a self-reported acknowledgment, not playback telemetry.
  markedWatchedAt?: string | null;
};

// Pure evidence evaluator only. Callers must separately enforce authorization,
// learner eligibility and confirmed offering policy before using this in KPIs.
// No offerings are activated by this module.
export function evaluateMvpSelfPacedActivity(input: {
  programId: string;
  courseSlug: string;
  learnerId: string;
  asOf: Date;
  activities: readonly MvpSelfPacedActivity[];
  // True only after all three evidence sources have been read completely.
  evidenceComplete: boolean;
}): MvpActiveResult {
  const now = input.asOf.getTime();
  if (!Number.isFinite(now)) throw new Error("Invalid self-paced evaluation date.");
  if (![input.programId, input.courseSlug, input.learnerId].every(value => value.trim() && value === value.trim())) {
    throw new Error("Self-paced activity requires an exact program, course and learner scope.");
  }
  let uncertain = !input.evidenceComplete;
  for (const activity of input.activities) {
    if (activity.programId !== input.programId || activity.courseSlug !== input.courseSlug || activity.learnerId !== input.learnerId) continue;
    let at: string | null | undefined;
    if (activity.kind === "video") at = activity.markedWatchedAt;
    else if (activity.kind === "submission" || activity.kind === "reflection") at = activity.submittedAt;
    else continue;
    // Null means no acknowledgment/submission (including drafts). Undefined is
    // malformed evidence: do not silently turn an absent selected column into zero.
    if (at === null) continue;
    if (typeof at !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(at) || !Number.isFinite(Date.parse(at)) || Date.parse(at) > now) {
      uncertain = true;
      continue;
    }
    // Any valid positive evidence suffices, even if another source is unavailable.
    return { active: true, unavailableReason: null };
  }
  return uncertain
    ? { active: null, unavailableReason: "Complete, valid content activity evidence is needed to determine whether this learner has started." }
    : { active: false, unavailableReason: null };
}

// Aggregate one authorized, eligible offering roster. Deduplicate the roster,
// not just activity rows, and never add learners discovered only in evidence.
export function countMvpSelfPacedLearners(input: {
  programId: string;
  courseSlug: string;
  learnerIds: readonly string[];
  activities: readonly MvpSelfPacedActivity[];
  asOf: Date;
  // For this exact offering, learners whose three sources were fully read.
  // Omitted learners are unknown unless positive evidence establishes Active.
  completeLearnerIds: readonly string[];
}): {
  active: number | null;
  confirmedActive: number;
  confirmedNoActivity: number;
  unknown: number;
  totalLearners: number;
} {
  if (!Number.isFinite(input.asOf.getTime())) throw new Error("Invalid self-paced evaluation date.");
  if (![input.programId, input.courseSlug, ...input.learnerIds].every(value => value.trim() && value === value.trim())) {
    throw new Error("Self-paced counts require exact program, course and learner scope.");
  }
  const learners = new Set(input.learnerIds);
  const complete = new Set(input.completeLearnerIds);
  const byLearner = new Map<string, MvpSelfPacedActivity[]>();
  for (const activity of input.activities) {
    if (activity.programId !== input.programId || activity.courseSlug !== input.courseSlug || !learners.has(activity.learnerId)) continue;
    const rows = byLearner.get(activity.learnerId) ?? [];
    rows.push(activity);
    byLearner.set(activity.learnerId, rows);
  }
  let confirmedActive = 0;
  let confirmedNoActivity = 0;
  let unknown = 0;
  for (const learnerId of learners) {
    const result = evaluateMvpSelfPacedActivity({
      programId: input.programId, courseSlug: input.courseSlug, learnerId,
      asOf: input.asOf, activities: byLearner.get(learnerId) ?? [], evidenceComplete: complete.has(learnerId),
    });
    if (result.active === true) confirmedActive++;
    else if (result.active === false) confirmedNoActivity++;
    else unknown++;
  }
  // Preserve known contributions separately; do not label a partial count total.
  return { active: unknown ? null : confirmedActive, confirmedActive, confirmedNoActivity, unknown, totalLearners: learners.size };
}

export const MVP_SELF_PACED_ACTIVE_DEFINITION = "For confirmed self-paced offerings, any lesson/video marked as watched, submitted assignment, or submitted reflection qualifies. Marked as watched is self-reported, not measured video playback. Drafts, resource opens, login, and enrollment alone do not qualify. Unconfirmed offerings remain not evaluated.";
