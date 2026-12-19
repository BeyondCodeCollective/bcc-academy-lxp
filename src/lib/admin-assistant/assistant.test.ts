import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { matchHowTos, HOWTOS } from "./howtos";
import { resolveCourses } from "./tools";

describe("matchHowTos", () => {
  it("finds the new course how-to for cohort questions", () => {
    expect(matchHowTos("how do I add a cohort")[0]?.id).toBe("add-course");
  });
  it("returns nothing for unrelated text", () => {
    expect(matchHowTos("what is the weather")).toEqual([]);
  });
  it("only links to admin routes", () => {
    for (const h of HOWTOS) expect(h.href.startsWith("/dashboard/admin")).toBe(true);
  });
});

describe("resolveCourses", () => {
  const courses = [
    { slug: "code-along", name: "Code Along" },
    { slug: "security-plus", name: "Security+" },
  ];
  it("matches by name or slug", () => {
    expect(resolveCourses(courses, "Code Along")).toHaveLength(1);
    expect(resolveCourses(courses, "code-along")).toHaveLength(1);
  });
  it("returns all when no course given", () => {
    expect(resolveCourses(courses, undefined)).toHaveLength(2);
  });
  it("returns none for an unknown course", () => {
    expect(resolveCourses(courses, "Underwater Basket Weaving")).toHaveLength(0);
  });
});
