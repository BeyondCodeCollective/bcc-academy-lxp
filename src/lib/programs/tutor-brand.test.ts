import { describe, expect, it } from "vitest";
import { getProgramBySlug, isTutorAvailable } from "./index";
import { MARKETING_SLUG } from "./marketing";

// Brand split audit row 15: the marketing context (apex and learn.wearebcc.org)
// and BGC must never offer the AI tutor; /api/tutor gates on isTutorAvailable
// before it ever falls back to `program.tracks[0]`.
describe("AI tutor availability", () => {
  it("is off on the marketing context", () => {
    expect(isTutorAvailable(getProgramBySlug(MARKETING_SLUG))).toBe(false);
  });
  it("is off for BGC", () => {
    expect(isTutorAvailable(getProgramBySlug("bgc"))).toBe(false);
  });
});
