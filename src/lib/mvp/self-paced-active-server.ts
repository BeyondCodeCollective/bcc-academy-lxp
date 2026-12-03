import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import { loadLearnerActivity } from "./learner-activity";
import { evaluateMvpSelfPacedActivity, type MvpSelfPacedActivity } from "./self-paced-active";
import type { MvpActiveResult } from "./active-learners";

// Exact offering pairs only. Scope confirmation is still pending; no live entries.
export const MVP_CONFIRMED_SELF_PACED_OFFERINGS: readonly { programSlug: string; courseSlug: string }[] = [];
export function isMvpSelfPacedConfirmed(programSlug: string, courseSlug: string) {
  return MVP_CONFIRMED_SELF_PACED_OFFERINGS.some(p => p.programSlug === programSlug && p.courseSlug === courseSlug);
}
export const SELF_PACED_PENDING = "Self-paced Active evaluation is pending confirmation of this offering's scope.";

// Called only after the dashboard has authorized the offering and eligible roster.
export async function loadMvpSelfPacedActive(db: ReturnType<typeof createServiceClient>, input: {
  programId: string; programSlug: string; courseSlug: string; learnerIds: string[]; asOf: Date;
}): Promise<{ results: Map<string, MvpActiveResult>; unavailableReason: string | null }> {
  const ids = [...new Set(input.learnerIds)];
  const unavailable = (reason: string) => ({ results: new Map(ids.map(id => [id, { active: null, unavailableReason: reason }])), unavailableReason: reason });
  if (!isMvpSelfPacedConfirmed(input.programSlug, input.courseSlug)) return unavailable(SELF_PACED_PENDING);
  try {
    const directory = await loadLearnerActivity(db, ids.map(id => ({ id, enrollments: [{ programId: input.programId, courseSlug: input.courseSlug }] })), input.asOf);
    const results = new Map(directory.map(learner => {
      const activities: MvpSelfPacedActivity[] = learner.enrollments[0].weeklyMilestones.flatMap(week =>
        (["submission", "reflection", "markedWatched"] as const).map(kind => {
          const evidence = week[kind];
          const at = evidence.state === "unavailable" ? "invalid" : evidence.at;
          return { programId: input.programId, courseSlug: input.courseSlug, learnerId: learner.id,
            kind: kind === "markedWatched" ? "video" : kind,
            ...(kind === "markedWatched" ? { markedWatchedAt: at } : { submittedAt: at }) };
        }));
      return [learner.id, evaluateMvpSelfPacedActivity({ ...input, learnerId: learner.id, activities, evidenceComplete: true })] as const;
    }));
    return { results, unavailableReason: null };
  } catch {
    // Do not turn failed/partial evidence reads into an inactive roster.
    return unavailable("Self-paced content activity could not be fully loaded. Try refreshing.");
  }
}

export function summarizeMvpSelfPacedActive(loaded: Awaited<ReturnType<typeof loadMvpSelfPacedActive>>, learnerIds: string[]) {
  const ids = [...new Set(learnerIds)];
  const activeByLearner = new Map(ids.map(id => [id, loaded.results.get(id)?.active ?? null]));
  const reason = loaded.unavailableReason ?? ids.map(id => loaded.results.get(id)?.unavailableReason).find(Boolean) ??
    (ids.some(id => !loaded.results.has(id)) ? "Self-paced activity evidence is missing." : null);
  return { activeByLearner, active: reason || [...activeByLearner.values()].some(value => value === null)
    ? null : [...activeByLearner.values()].filter(Boolean).length, activeUnavailableReason: reason };
}
