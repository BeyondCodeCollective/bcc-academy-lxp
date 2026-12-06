import { describe, expect, it } from "vitest";
import { shouldUseRail } from "./nav-rail";

describe("shouldUseRail", () => {
  it("uses the rail for one or two items with no secondary nav", () => {
    expect(shouldUseRail(1, false)).toBe(true);
    expect(shouldUseRail(2, false)).toBe(true);
  });
  it("keeps the full sidebar from three items up", () => {
    expect(shouldUseRail(3, false)).toBe(false);
    expect(shouldUseRail(5, false)).toBe(false);
  });
  it("keeps the full sidebar when a week list or switcher is showing", () => {
    expect(shouldUseRail(1, true)).toBe(false);
  });
});
