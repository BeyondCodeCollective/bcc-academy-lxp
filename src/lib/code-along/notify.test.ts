import { describe, expect, it } from "vitest";
import { codeAlongEmailCopy, firstNameOf, reviewEmailKind } from "./notify";

describe("reviewEmailKind", () => {
  it("emails when a submission first gets reviewed", () => expect(reviewEmailKind("new", "reviewed", true)).toBe("reviewed"));
  it("emails featured only with consent", () => {
    expect(reviewEmailKind("reviewed", "featured", true)).toBe("featured");
    expect(reviewEmailKind("new", "featured", true)).toBe("featured");
    expect(reviewEmailKind("new", "featured", false)).toBe("reviewed");
    expect(reviewEmailKind("reviewed", "featured", false)).toBeNull();
  });
  it("stays quiet on moves back down and on no change", () => {
    for (const [a, b] of [["featured", "reviewed"], ["reviewed", "new"], ["featured", "new"], ["new", "new"], ["reviewed", "reviewed"]]) expect(reviewEmailKind(a, b, true)).toBeNull();
  });
});

describe("codeAlongEmailCopy", () => {
  it("names the app and never uses an em dash", () => {
    for (const k of ["received", "received-guardian", "reviewed", "featured", "featured-guardian"] as const) {
      const c = codeAlongEmailCopy(k, { firstName: "Maya", appName: "Mood Mixer" });
      const all = [c.subject, ...c.paragraphs].join(" ");
      expect(all).toContain("Mood Mixer");
      expect(all).not.toMatch(/[—–]/);
    }
  });
  it("copes with no first name", () => expect(codeAlongEmailCopy("received", { firstName: "", appName: "A" }).paragraphs[0]).toBe("Hi,"));
  it("takes the first word of a full name", () => expect(firstNameOf("  Maya  Lee ")).toBe("Maya"));
});
