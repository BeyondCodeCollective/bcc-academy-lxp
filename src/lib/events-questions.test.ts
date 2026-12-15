import { describe, expect, it } from "vitest";
import { effectiveHiddenQuestions, optionalQuestionsFor } from "./events";

describe("program-restricted registration questions", () => {
  it("offers the eligibility question only for the restricted program", () => {
    expect(optionalQuestionsFor(true).some((q) => q.key === "eligibility")).toBe(true);
    expect(optionalQuestionsFor(false).some((q) => q.key === "eligibility")).toBe(false);
  });

  it("always hides it on other programs, even when an old row has it enabled", () => {
    expect(effectiveHiddenQuestions([], false)).toContain("eligibility");
    expect(effectiveHiddenQuestions(null, false)).toContain("eligibility");
    expect(effectiveHiddenQuestions(["zip"], false)).toEqual(["zip", "eligibility"]);
  });

  it("leaves the stored list alone for the restricted program", () => {
    expect(effectiveHiddenQuestions(["zip"], true)).toEqual(["zip"]);
    expect(effectiveHiddenQuestions(undefined, true)).toEqual([]);
  });
});
