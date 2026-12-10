import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({}) }));

import { resourcesForCourse } from "./course-content";
import { rollUpLocations } from "./locations-data";

const res = (id: string, track_slug: string | null) =>
  ({ id, title: id, description: null, url: null, category: null, icon: null, sort_order: 0, track_slug });

describe("resourcesForCourse", () => {
  it("keeps program-wide rows and this course, drops other courses", () => {
    const out = resourcesForCourse([res("a", null), res("b", "x"), res("c", "y")], "x");
    expect(out.map((r) => r.id)).toEqual(["a", "b"]);
  });
  it("is empty when nothing applies, which hides the section", () => {
    expect(resourcesForCourse([res("c", "y")], "x")).toEqual([]);
  });
});

describe("rollUpLocations", () => {
  it("skips test and staff rows and counts by state with per-program split", () => {
    const names = new Map([["p1", "Catalyst"], ["p2", "Beyond the Game"]]);
    const out = rollUpLocations(
      [
        { zip: "30301", program_id: "p1", is_test: false, is_staff: false },
        { zip: "30302", program_id: "p2", is_test: false, is_staff: false },
        { zip: "30303", program_id: "p1", is_test: true, is_staff: false },
        { zip: null, program_id: "p1", is_test: false, is_staff: false },
      ],
      names,
    );
    expect(out.totalParticipants).toBe(3);
    expect(out.withZip).toBe(2);
    expect(out.states[0].count).toBe(2);
    expect(out.states[0].programs).toHaveLength(2);
  });
});
