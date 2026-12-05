import type { SurveyConfig } from "@/lib/programs/types";
import { getEveryProgramConfig } from "@/lib/programs";
import { PLATFORM_AUTH_SURVEYS, surveyTargetsLearner } from "./platform";
import { getSurveySchema } from "./schemas";

/**
 * Should the public /survey/<id> route hand this signed-in learner to the
 * authenticated /dashboard/survey/<id> instead?
 *
 * Yes when the learner is enrolled somewhere, the signed-in wizard can render
 * the survey (it has a schema), and the survey's own targeting covers their
 * program or course. That keeps their answer tied to their account and cohort
 * instead of re-asking name and email. Anyone with no enrollment, and any
 * survey the wizard cannot render, stays on the public form.
 */
export function enrolledLearnerSurveyPath(
  surveyId: string,
  enrolledHomeProgramSlugs: Iterable<string>,
  enrolledTrackSlugs: string[],
): string | null {
  if (enrolledTrackSlugs.length === 0) return null;
  if (!getSurveySchema(surveyId)) return null;
  const config: SurveyConfig | undefined =
    PLATFORM_AUTH_SURVEYS[surveyId] ??
    getEveryProgramConfig()
      .flatMap((p) => p.surveys ?? [])
      .find((s) => s.id === surveyId);
  if (!config) return null;
  if (!surveyTargetsLearner(config, enrolledHomeProgramSlugs, enrolledTrackSlugs)) return null;
  return `/dashboard/survey/${surveyId}`;
}
