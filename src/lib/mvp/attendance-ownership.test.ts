import { expect, it } from "vitest";
import { resolveAttendanceOwnership, ATTENDANCE_OWNERSHIP_REASON, type HistoricalAttendanceLink, type StampedAttendance } from "./attendance-ownership";
const record: StampedAttendance = { id: "r", program_id: "old", student_id: "u", track: "c", week_number: 1, session_number: 1, checked_in_at: null };
const link: HistoricalAttendanceLink = { recordId: "r", learnerId: "u", courseSlug: "c", originalProgramId: "old", targetProgramId: "p", weekNumber: 1, sessionNumber: 1, evidenceReference: "Approved historical cohort membership" };
const input = { programId: "p", courseSlug: "c", learnerIds: ["u"], records: [record], sessions: [{ weekNumber: 1, sessionNumber: 1, label: "First session" }] };
it("flags mismatches even when current enrollment matches; never guesses from timestamps", () => {
  expect(resolveAttendanceOwnership(input)).toMatchObject({ attendance: [], unavailableReason: ATTENDANCE_OWNERSHIP_REASON });
});
it("accepts explicitly supported historical evidence and preserves provenance", () => {
  expect(resolveAttendanceOwnership({ ...input, links: [link] })).toEqual({ attendance: [record],
    provenance: [{ recordId: "r", originalProgramId: "old", evidenceReference: link.evidenceReference }], unavailableReason: null });
});
it("deduplicates reconciled and exact check-ins without rewriting the stored stamp", () => {
  const exact = { ...record, id: "exact", program_id: "p" };
  const result = resolveAttendanceOwnership({ ...input, records: [record, record, exact], links: [link] });
  expect(result.attendance).toEqual([exact]);
  expect(record.program_id).toBe("old");
});
it("flags conflicting historical ownership or missing session mapping", () => {
  expect(resolveAttendanceOwnership({ ...input, links: [link, { ...link, targetProgramId: "other" }] }).unavailableReason).toBeTruthy();
  expect(resolveAttendanceOwnership({ ...input, sessions: [], links: [link] }).unavailableReason).toBeTruthy();
});
it("does not borrow another learner/course/record's historical link", () => {
  for (const wrong of [{ ...link, learnerId: "other" }, { ...link, courseSlug: "other" }, { ...link, recordId: "other" }, { ...link, evidenceReference: "" }]) {
    expect(resolveAttendanceOwnership({ ...input, links: [wrong] }).unavailableReason).toBeTruthy();
  }
});
it("never returns records outside the authorized roster/course", () => {
  expect(resolveAttendanceOwnership({ ...input, records: [{ ...record, student_id: "outside" }, { ...record, track: "other" }] }))
    .toEqual({ attendance: [], provenance: [], unavailableReason: null });
});
it("keeps explicitly resolved other offerings separate", () => {
  expect(resolveAttendanceOwnership({ ...input, links: [{ ...link, targetProgramId: "other" }] }))
    .toEqual({ attendance: [], provenance: [], unavailableReason: null });
});
