import { describe, it, expect } from "vitest";
import { manageGroupsFor } from "./manage-menu-items";

const labels = (role: string, isMaster: boolean, slug?: string) =>
  manageGroupsFor({ role, isMaster }, slug).flatMap((g) => g.items.map((i) => i.label));

describe("manageGroupsFor", () => {
  it("gives a program admin only pages they can open", () => {
    const l = labels("admin", false, "forte");
    expect(l).toContain("Manage courses");
    expect(l).not.toContain("Photo library");
    expect(l).not.toContain("Settings");
    expect(l).not.toContain("Platform health");
    expect(l).not.toContain("Participant locations");
  });

  it("shows locations only in hub programs", () => {
    expect(labels("admin", false, "catalyst")).toContain("Participant locations");
  });

  it("adds cross-program pages for super_admin and platform pages for master", () => {
    expect(labels("super_admin", false, "forte")).toEqual(expect.arrayContaining(["Photo library", "Settings"]));
    expect(labels("super_admin", false, "forte")).not.toContain("Organizations");
    expect(labels("super_admin", true, "forte")).toContain("Organizations");
  });

  it("hides the whole menu from a student", () => {
    expect(manageGroupsFor({ role: "student", isMaster: false }, "catalyst")).toEqual([]);
  });
});
