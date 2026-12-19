import { describe, it, expect } from "vitest";
import { manageGroupsFor } from "./manage-menu-items";

const items = (role: string, isMaster: boolean) =>
  manageGroupsFor({ role, isMaster }).flatMap((g) => g.items);
const labels = (role: string, isMaster: boolean) => items(role, isMaster).map((i) => i.label);

describe("manageGroupsFor", () => {
  it("gives a master all ten items in three groups", () => {
    const groups = manageGroupsFor({ role: "super_admin", isMaster: true });
    expect(groups.map((g) => g.label)).toEqual(["Content", "People", "Platform"]);
    expect(labels("super_admin", true)).toEqual([
      "Courses", "Landing pages", "Photos",
      "Applications", "Signups", "Events", "Code Along submissions",
      "Program access and organizations", "Insights", "Program features",
    ]);
  });

  it("gives a super_admin everything except the master-only page", () => {
    expect(labels("super_admin", false)).toEqual([
      "Courses", "Landing pages", "Photos",
      "Applications", "Signups", "Events", "Code Along submissions",
      "Insights", "Program features",
    ]);
    expect(labels("super_admin", false)).not.toContain("Program access and organizations");
  });

  it("gives a program admin six items they can open", () => {
    expect(labels("admin", false)).toEqual(["Courses", "Landing pages", "Applications", "Signups", "Events", "Code Along submissions"]);
  });

  it("points Insights at the page the actor can open", () => {
    const href = (role: string, isMaster: boolean) => items(role, isMaster).find((i) => i.label === "Insights")?.href;
    expect(href("super_admin", true)).toBe("/dashboard/admin/platform-analytics");
    expect(href("super_admin", false)).toBe("/dashboard/admin/mvp");
  });

  it("drops the removed items from the menu", () => {
    const all = labels("super_admin", true);
    for (const gone of ["Announcements", "Resources", "Participant locations", "Participation agreements", "AI tutor handoffs", "Organizations", "Platform health"]) {
      expect(all).not.toContain(gone);
    }
  });

  it("hides the whole menu from a student", () => {
    expect(manageGroupsFor({ role: "student", isMaster: false })).toEqual([]);
  });
});
