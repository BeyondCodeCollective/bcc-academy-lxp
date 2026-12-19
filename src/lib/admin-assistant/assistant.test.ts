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
  it("only links to admin routes, or to nothing when no screen exists", () => {
    for (const h of HOWTOS) expect(h.href === "" || h.href.startsWith("/dashboard/admin")).toBe(true);
  });
  it("ids are unique and every how-to has steps", () => {
    expect(new Set(HOWTOS.map((h) => h.id)).size).toBe(HOWTOS.length);
    for (const h of HOWTOS) expect(h.steps.length).toBeGreaterThan(0);
  });
  it("covers the catalog how-to asks", () => {
    expect(matchHowTos("how do I send an announcement")[0]?.id).toBe("announcement");
    expect(matchHowTos("how do I download certificates")[0]?.id).toBe("certificates");
    expect(matchHowTos("how do I add people to a course")[0]?.id).toBe("add-people");
  });
  it("says so when there is no screen instead of inventing a link", () => {
    const m = matchHowTos("how do I remove someone from a course")[0];
    expect(m?.id).toBe("remove-from-course");
    expect(m?.href).toBe("");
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
