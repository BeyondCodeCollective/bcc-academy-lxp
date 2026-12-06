import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProgramTable } from "./program-table";
import type { MvpProgramRow } from "@/lib/mvp/types";
import { MVP_MISSING_ACTIVE_POLICY_REASON } from "@/lib/mvp/active-learners";
const row: MvpProgramRow = {
  id: "p:c", programId: "p", programName: "Program", courseSlug: "c", courseName: "Course",
  cohortId: null, cohortName: null, status: "active", startDate: null, endDate: null,
  totalParticipants: 4, enrolledBeforeStart: null, started: 4, active: null, completed: null,
  attendanceRate: 100, progressRate: null, completionRate: null, surveyResponseRate: null,
  learnersNeedingCheckIn: null, activeUnavailableReason: MVP_MISSING_ACTIVE_POLICY_REASON,
};
it("explains an unmapped active policy even when recorded attendance is 100%", () => {
  const html = renderToStaticMarkup(createElement(ProgramTable, { programs: [row], defaultOpen: true }));
  expect(html).toContain("Not evaluated");
  expect(html).toContain(MVP_MISSING_ACTIVE_POLICY_REASON);
  expect(html).toContain("100%");
});
it("keeps known zero active learners numeric and hides stale explanations", () => {
  const html = renderToStaticMarkup(createElement(ProgramTable, { programs: [{ ...row, active: 0 }], defaultOpen: true }));
  expect(html).not.toContain("Not evaluated");
  expect(html).not.toContain(MVP_MISSING_ACTIVE_POLICY_REASON);
});

it("shows an empty-review note without hiding recorded attendance", () => {
  const html = renderToStaticMarkup(createElement(ProgramTable, { programs: [{ ...row,
    attendanceReviewNote: "No reviews recorded yet for this course. Recorded attendance is separate from staff-verified attendance." }], defaultOpen: true }));
  expect(html).toContain("No reviews recorded yet");
  expect(html).toContain("100%");
  expect(renderToStaticMarkup(createElement(ProgramTable, { programs: [row], defaultOpen: true }))).not.toContain("No reviews recorded yet");
});

it("keeps details closed until a row is opened", () => {
  const html = renderToStaticMarkup(createElement(ProgramTable, { programs: [row] }));
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toContain("Not evaluated");
  expect(html).not.toContain("Meets 80% attendance");
});
