import { describe, expect, it } from "vitest";
import { enrolledLearnerSurveyPath } from "./enrolled-redirect";

describe("enrolledLearnerSurveyPath", () => {
  it("sends an enrolled learner to the signed-in survey", () => {
    expect(enrolledLearnerSurveyPath("bcc-learner-intake", ["catalyst"], ["mass-sept-2026"])).toBe(
      "/dashboard/survey/bcc-learner-intake",
    );
  });

  it("keeps people with no enrollment on the public form", () => {
    expect(enrolledLearnerSurveyPath("bcc-learner-intake", [], [])).toBeNull();
  });

  it("ignores surveys the signed-in wizard has no schema for", () => {
    expect(enrolledLearnerSurveyPath("no-such-survey", ["catalyst"], ["mass-sept-2026"])).toBeNull();
  });

  it("does not redirect a learner the survey does not cover", () => {
    expect(
      enrolledLearnerSurveyPath("field-ready-staff-pre", ["catalyst"], ["mass-sept-2026"]),
    ).toBeNull();
    expect(
      enrolledLearnerSurveyPath("field-ready-staff-pre", ["catalyst"], ["field-ready-staff-cohort"]),
    ).toBe("/dashboard/survey/field-ready-staff-pre");
  });
});
