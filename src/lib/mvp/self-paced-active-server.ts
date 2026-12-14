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

type Offering = { programId: string; programSlug: string; courseSlug: string; learnerIds: string[] };
type LoadedActivity = { results: Map<string, MvpActiveResult>; unavailableReason: string | null };
export const selfPacedOfferingKey = (input: Pick<Offering, "programId" | "courseSlug">) => `${input.programId}:${input.courseSlug}`;

// Called only after authorization and roster exclusions. One shared loader pass
// retains exact program/course membership while batching its database reads.
export async function loadMvpSelfPacedActiveBatch(
  db: ReturnType<typeof createServiceClient>, offerings: Offering[], asOf: Date,
): Promise<Map<string, LoadedActivity>> {
  const loaded = new Map<string, LoadedActivity>();
  const confirmed = new Map<string, Offering>();
  const unavailable = (input: Offering, reason: string): LoadedActivity => ({
    results: new Map([...new Set(input.learnerIds)].map(id => [id, { active: null, unavailableReason: reason }])),
    unavailableReason: reason,
  });
  for (const input of offerings) {
    const key = selfPacedOfferingKey(input);
    if (!isMvpSelfPacedConfirmed(input.programSlug, input.courseSlug)) loaded.set(key, unavailable(input, SELF_PACED_PENDING));
    else {
      const previous = confirmed.get(key);
      confirmed.set(key, { ...input, learnerIds: [...new Set([...(previous?.learnerIds ?? []), ...input.learnerIds])] });
    }
  }
  if (!confirmed.size) return loaded;
  const roster = new Map<string, { id: string; enrollments: { programId: string; courseSlug: string }[] }>();
  for (const input of confirmed.values()) for (const id of input.learnerIds) {
    const learner = roster.get(id) ?? { id, enrollments: [] };
    learner.enrollments.push({ programId: input.programId, courseSlug: input.courseSlug });
    roster.set(id, learner);
  }
  try {
    const directory = roster.size ? await loadLearnerActivity(db, [...roster.values()], asOf) : [];
    const learners = new Map(directory.map(learner => [learner.id, learner]));
    for (const [key, input] of confirmed) {
      const results = new Map<string, MvpActiveResult>();
      for (const id of input.learnerIds) {
        const enrollment = learners.get(id)?.enrollments.find(item => item.programId === input.programId && item.courseSlug === input.courseSlug);
        if (!enrollment) continue; // Summarizer preserves absent evidence as unknown.
        const activities: MvpSelfPacedActivity[] = enrollment.weeklyMilestones.flatMap(week =>
          (["submission", "reflection", "markedWatched"] as const).map(kind => {
            const evidence = week[kind];
            const at = evidence.state === "unavailable" ? "invalid" : evidence.at;
            return { programId: input.programId, courseSlug: input.courseSlug, learnerId: id,
              kind: kind === "markedWatched" ? "video" : kind,
              ...(kind === "markedWatched" ? { markedWatchedAt: at } : { submittedAt: at }) };
          }));
        results.set(id, evaluateMvpSelfPacedActivity({ ...input, asOf, learnerId: id, activities, evidenceComplete: true }));
      }
      loaded.set(key, { results, unavailableReason: null });
    }
  } catch {
    for (const [key, input] of confirmed) loaded.set(key, unavailable(input, "Self-paced content activity could not be fully loaded. Try refreshing."));
  }
  return loaded;
}

export async function loadMvpSelfPacedActive(db: ReturnType<typeof createServiceClient>, input: Offering & { asOf: Date }): Promise<LoadedActivity> {
  return (await loadMvpSelfPacedActiveBatch(db, [input], input.asOf)).get(selfPacedOfferingKey(input))!;
}

export function summarizeMvpSelfPacedActive(loaded: Awaited<ReturnType<typeof loadMvpSelfPacedActive>>, learnerIds: string[]) {
  const ids = [...new Set(learnerIds)];
  const activeByLearner = new Map(ids.map(id => [id, loaded.results.get(id)?.active ?? null]));
  const reason = loaded.unavailableReason ?? ids.map(id => loaded.results.get(id)?.unavailableReason).find(Boolean) ??
    (ids.some(id => !loaded.results.has(id)) ? "Self-paced activity evidence is missing." : null);
  return { activeByLearner, active: reason || [...activeByLearner.values()].some(value => value === null)
    ? null : [...activeByLearner.values()].filter(Boolean).length, activeUnavailableReason: reason };
}
