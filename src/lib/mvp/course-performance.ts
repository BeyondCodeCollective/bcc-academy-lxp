import { getMvpStartSlots } from "./start-sessions";
import { buildMvpSchedule, type MvpScheduleInput } from "./schedule";
import { calculateAttendanceMilestone, type MvpAttendanceRecord, type MvpSessionSlot } from "./milestones";
import { calculateMvpPercentage } from "./metrics";
import { evaluateMvpCourseCheckIns } from "./check-ins";
import { verifyMvpMissedSessions, type MvpAttendanceReview } from "./attendance-verification";
import type { MvpAdditionalSignals } from "./check-in-signals";
import { MVP_MISSING_ACTIVE_POLICY_REASON, evaluateMvpActiveLearner, countMvpActiveLearners, type MvpActiveRule } from "./active-learners";

// Status is entered through the existing course session editor. Attendance
// rates here cover explicitly completed sessions, not every elapsed date.
export type MvpSessionDelivery = {
  week_number: number;
  recording_url?: string | null;
  recording_url_2?: string | null;
  recording_url_3?: string | null;
  status: string;
  status_2: string;
  status_3: string;
};

export { getMvpStartSlots } from "./start-sessions";

// Computes each learner independently and combines raw counts, rather than
// averaging rounded percentages. The caller supplies a complete scoped roster.
export function calculateMvpCoursePerformance(
  track: MvpScheduleInput["track"],
  learnerIds: string[],
  attendance: MvpAttendanceRecord[],
  delivery: MvpSessionDelivery[],
  asOf: Date,
  programRowId: string = track?.slug ?? "unknown",
  activeRule: MvpActiveRule | null = null,
  requiredWorkByLearner: ReadonlyMap<string, boolean | null> = new Map(),
  verification?: { programId: string; reviews: readonly MvpAttendanceReview[] },
  additionalSignals: ReadonlyMap<string, MvpAdditionalSignals> = new Map(),
) {
  // Duplicate delivery records cannot independently verify a held session.
  // Fail the check-in evaluation closed rather than trust one conflicting row.
  const ambiguousDelivery = new Set(delivery.map(unit => unit.week_number)).size !== delivery.length;
  const confirmedHeldSessions: MvpSessionSlot[] = delivery.flatMap((unit) =>
    [unit.status, unit.status_2, unit.status_3].flatMap((status, index) =>
      status === "completed" ? [{
        weekNumber: unit.week_number, sessionNumber: index + 1,
        label: `Unit ${unit.week_number}, session ${index + 1}`,
      }] : [],
    ),
  );
  const schedule = buildMvpSchedule({
    track, asOf, verifiedStartSessions: getMvpStartSlots(track),
    confirmedHeldSessions: confirmedHeldSessions.length ? confirmedHeldSessions : null,
  });
  const distinctLearnerIds = [...new Set(learnerIds)];
  const milestones = distinctLearnerIds.map((learnerId) =>
    calculateAttendanceMilestone({
      learnerId, courseSlug: track?.slug ?? "", records: attendance,
      startSessions: schedule.startSessions,
      heldRequiredSessions: schedule.heldRequiredSessions,
    }),
  );
  const attended = milestones.reduce((total, milestone) => total + (milestone.attendedRequiredSessions ?? 0), 0);
  const opportunities = milestones.reduce((total, milestone) => total + (milestone.heldRequiredSessions ?? 0), 0);
  // Attendance qualification is observable evidence, not a claim that all
  // active requirements are satisfied. Missing check-ins remain unfinalized.
  const attendanceQualified = schedule.heldRequiredSessions?.length
    ? milestones.filter((milestone) => (milestone.attendedRequiredSessions ?? 0) * 100 >=
      (milestone.heldRequiredSessions ?? 0) * 80).length : null;
  // Finalization is per learner and required held session, using the latest
  // scoped revision. Partial/conflicting reviews must not certify inactivity.
  const activeEvaluations = milestones.map((milestone, index) => {
    const learnerId = distinctLearnerIds[index];
    const hasReview = verification?.reviews.some(row => row.program_id === verification.programId &&
      row.track_slug === track?.slug && row.student_id === learnerId &&
      !(Date.parse(row.recorded_at) > asOf.getTime()) && schedule.heldRequiredSessions?.some(slot =>
        slot.weekNumber === row.week_number && slot.sessionNumber === row.session_number));
    const finalized = verification && !ambiguousDelivery ? verifyMvpMissedSessions({
      programId: verification.programId, courseSlug: track?.slug ?? "", learnerId,
      heldRequiredSessions: schedule.heldRequiredSessions, reviews: verification.reviews, attendance, asOf,
    }).finalizedAttendance : null;
    const attended = ambiguousDelivery ? null : finalized?.attended ?? (hasReview ? null : milestone.attendedRequiredSessions);
    const held = ambiguousDelivery ? null : finalized?.held ?? (hasReview ? null : milestone.heldRequiredSessions);
    return evaluateMvpActiveLearner(activeRule, {
      eventAttended: attended && attended > 0 ? true : finalized ? false : null,
      attendedRequiredSessions: attended,
      heldRequiredSessions: held,
      attendanceFinalized: finalized !== null,
      requiredWorkOnTime: requiredWorkByLearner.get(learnerId) ?? null,
    });
  });
  return {
    heldRequiredSessions: ambiguousDelivery ? null : schedule.heldRequiredSessions,
    activeByLearner: new Map(distinctLearnerIds.map((id, index) => [id, activeEvaluations[index].active])),
    attendanceQualified,
    active: !activeRule || !schedule.heldRequiredSessions?.length ? null : countMvpActiveLearners(activeEvaluations),
    activeUnavailableReason: !activeRule ? MVP_MISSING_ACTIVE_POLICY_REASON
      : !schedule.heldRequiredSessions?.length ? "No verified required sessions have been held."
      : activeEvaluations.find((item) => item.unavailableReason)?.unavailableReason ?? null,
    checkIns: evaluateMvpCourseCheckIns(programRowId, track?.slug ?? "", distinctLearnerIds, attendance, ambiguousDelivery ? null : schedule.heldRequiredSessions, asOf, verification, additionalSignals),
    startedLearnerIds: schedule.startSessions === null ? null : distinctLearnerIds.filter((_, index) => milestones[index].hasStartEvidence),
    started: schedule.startSessions === null ? null : milestones.filter((milestone) => milestone.hasStartEvidence).length,
    attendanceRate: schedule.heldRequiredSessions === null ? null : calculateMvpPercentage(attended, opportunities),
  };
}
