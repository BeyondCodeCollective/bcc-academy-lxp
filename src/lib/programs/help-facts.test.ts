import { describe, it, expect } from "vitest";
import { helpCourseFacts } from "./help-facts";

const track = (o = {}) => ({ startDate: "2026-11-19", totalWeeks: 1, weekSummaries: [], ...o });

describe("helpCourseFacts", () => {
  it("returns the course's own dates and length for one course", () => {
    expect(helpCourseFacts([track()])).toEqual({ startDate: "2026-11-19", length: "1 week" });
  });
  it("pluralizes and honors unitLabel", () => {
    expect(helpCourseFacts([track({ totalWeeks: 3, unitLabel: "Day" })])?.length).toBe("3 days");
  });
  it("omits a date the team has not confirmed", () => {
    expect(helpCourseFacts([track({ startDateTbd: true })])?.startDate).toBeNull();
  });
  it("returns null for no course or several", () => {
    expect(helpCourseFacts([])).toBeNull();
    expect(helpCourseFacts([track(), track()])).toBeNull();
  });
});
