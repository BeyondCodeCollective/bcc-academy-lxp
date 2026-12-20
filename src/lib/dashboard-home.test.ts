import { describe, expect, it } from "vitest";
import { sendsAdminHome, usesLunchLearnHub } from "./dashboard-home";

const base = { onBccHost: true, isAdmin: false, isStaff: false, isUmbrellaProgram: true, previewingLunchLearns: false };

describe("usesLunchLearnHub", () => {
  it("BCC student lands on the learner dashboard", () => {
    expect(usesLunchLearnHub(base)).toBe(false);
  });
  it("BCC staff land on the learner dashboard, not the hub", () => {
    expect(usesLunchLearnHub({ ...base, isStaff: true })).toBe(false);
  });
  it("BCC admin never gets the hub, even previewing Lunch & Learns", () => {
    expect(usesLunchLearnHub({ ...base, isAdmin: true, isStaff: true })).toBe(false);
    expect(usesLunchLearnHub({ ...base, isAdmin: true, previewingLunchLearns: true })).toBe(false);
  });
  it("the preview cookie does not show the hub on BCC", () => {
    expect(usesLunchLearnHub({ ...base, previewingLunchLearns: true })).toBe(false);
  });
  it("BGC behavior is unchanged", () => {
    const bgc = { ...base, onBccHost: false };
    expect(usesLunchLearnHub({ ...bgc, isStaff: true })).toBe(true);
    expect(usesLunchLearnHub({ ...bgc, previewingLunchLearns: true })).toBe(true);
    expect(usesLunchLearnHub({ ...bgc, isStaff: true, isAdmin: true })).toBe(false);
    expect(usesLunchLearnHub(bgc)).toBe(false);
  });
});

describe("sendsAdminHome", () => {
  const a = { isAdmin: true, previewingCourse: false, onBccHost: true };
  it("BCC admin goes to the admin home", () => {
    expect(sendsAdminHome(a)).toBe(true);
  });
  it("BCC admin who chose Learner view sees the learner dashboard", () => {
    expect(sendsAdminHome({ ...a, view: "learner" })).toBe(false);
  });
  it("the view param does nothing off BCC hosts", () => {
    expect(sendsAdminHome({ ...a, onBccHost: false, view: "learner" })).toBe(true);
  });
  it("students and staff never go to the admin home; course preview stays put", () => {
    expect(sendsAdminHome({ ...a, isAdmin: false })).toBe(false);
    expect(sendsAdminHome({ ...a, previewingCourse: true })).toBe(false);
  });
});
