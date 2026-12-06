import { describe, expect, it } from "vitest";
import { validateLandingSlug } from "./landing-slug";

describe("validateLandingSlug", () => {
  it.each(["test", "summer-2027", "a1-b2-c3"])("accepts %s", (s) => {
    expect(validateLandingSlug(s)).toEqual({ ok: true, slug: s });
  });
  it("trims surrounding space", () => {
    expect(validateLandingSlug("  mass  ")).toEqual({ ok: true, slug: "mass" });
  });
  it.each([
    "",
    "   ",
    "https://example.com/apply",
    "example.com/apply",
    "Upper",
    "has space",
    "under_score",
    "-lead",
    "trail-",
    "double--hyphen",
    "a/b",
    "café",
  ])("rejects %j", (s) => {
    expect(validateLandingSlug(s).ok).toBe(false);
  });
});
