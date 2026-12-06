import { describe, it, expect } from "vitest";
import { courseJoinUrl, hiddenCoursesFor } from "./course-rows";

describe("courseJoinUrl", () => {
  it("builds the public join link", () => {
    expect(courseJoinUrl("forte", "ai-literacy")).toBe(
      "https://bccacademy.io/join/forte?track=ai-literacy",
    );
  });
});

describe("hiddenCoursesFor", () => {
  const tracks = [
    { slug: "b", name: "Beta" },
    { slug: "a", name: "Alpha" },
    { slug: "c", name: "Gamma" },
  ];
  const home: Record<string, string> = { c: "forte" };

  it("returns only hidden courses, sorted by name", () => {
    expect(hiddenCoursesFor("forte", tracks, new Set(["b", "a"]), () => undefined)).toEqual([
      { slug: "a", name: "Alpha" },
      { slug: "b", name: "Beta" },
    ]);
  });

  it("returns nothing when none are hidden", () => {
    expect(hiddenCoursesFor("forte", tracks, new Set(), () => undefined)).toEqual([]);
  });

  it("keeps Catalyst to its own courses, not aggregated ones", () => {
    const out = hiddenCoursesFor("catalyst", tracks, new Set(["a", "c"]), (s) => home[s]);
    expect(out).toEqual([{ slug: "a", name: "Alpha" }]);
  });

  it("does not filter by home for other programs", () => {
    const out = hiddenCoursesFor("forte", tracks, new Set(["c"]), (s) => home[s]);
    expect(out).toEqual([{ slug: "c", name: "Gamma" }]);
  });
});
