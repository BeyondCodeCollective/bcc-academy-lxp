import type { MvpAttendanceRecord, MvpSessionSlot } from "./milestones";

export type StampedAttendance = MvpAttendanceRecord & { program_id: string | null };
// Only an audited historical enrollment/cohort link may populate this registry.
// Binding every identifier prevents a correction for one record being reused.
export type HistoricalAttendanceLink = {
  recordId: string; learnerId: string; courseSlug: string; originalProgramId: string | null;
  targetProgramId: string; weekNumber: number; sessionNumber: number;
  evidenceReference: string;
};
export const VERIFIED_HISTORICAL_ATTENDANCE_LINKS: readonly HistoricalAttendanceLink[] = [];
export const ATTENDANCE_OWNERSHIP_REASON =
  "Historical attendance has a different or missing program assignment. Confirm the historical enrollment/cohort and session mapping before evaluating this offering.";

// Server callers provide an authorized roster and full resolved session list.
// Neither current enrollment alone nor check-in entry time proves historical ownership.
export function resolveAttendanceOwnership(input: {
  programId: string; courseSlug: string; learnerIds: readonly string[];
  records: readonly StampedAttendance[]; sessions: readonly MvpSessionSlot[];
  links?: readonly HistoricalAttendanceLink[];
}) {
  const roster = new Set(input.learnerIds);
  const sessions = new Set(input.sessions.map(s => `${s.weekNumber}:${s.sessionNumber}`));
  const accepted: StampedAttendance[] = [];
  const provenance: { recordId: string; originalProgramId: string | null; evidenceReference: string }[] = [];
  let ambiguous = false;
  for (const record of input.records) {
    if (!roster.has(record.student_id) || record.track !== input.courseSlug) continue;
    if (record.program_id === input.programId) { accepted.push(record); continue; }
    const links = (input.links ?? VERIFIED_HISTORICAL_ATTENDANCE_LINKS).filter(link =>
      link.recordId === record.id && link.learnerId === record.student_id && link.courseSlug === record.track &&
      link.originalProgramId === record.program_id && link.weekNumber === record.week_number &&
      link.sessionNumber === record.session_number && link.evidenceReference.trim());
    const targets = new Set(links.map(link => link.targetProgramId));
    if (targets.size === 1 && sessions.has(`${record.week_number}:${record.session_number}`)) {
      if (targets.has(input.programId)) {
        accepted.push(record); // Preserve the stored stamp; never rewrite database evidence.
        provenance.push({ recordId: record.id, originalProgramId: record.program_id, evidenceReference: links[0].evidenceReference });
      }
    } else ambiguous = true;
  }
  // One check-in opportunity per learner/course/session within the resolved offering.
  const unique = new Map<string, StampedAttendance>();
  for (const record of accepted) {
    const key = JSON.stringify([record.student_id, record.track, record.week_number, record.session_number]);
    const previous = unique.get(key);
    if (!previous || (record.program_id === input.programId && previous.program_id !== input.programId)) unique.set(key, record);
  }
  return { attendance: [...unique.values()], provenance, unavailableReason: ambiguous ? ATTENDANCE_OWNERSHIP_REASON : null };
}
