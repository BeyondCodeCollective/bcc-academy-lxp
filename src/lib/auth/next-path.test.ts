import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("allows dashboard paths, including query and hyphens", () => {
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    expect(safeNextPath("/dashboard/track/comptia-security")).toBe("/dashboard/track/comptia-security");
    expect(safeNextPath("/dashboard/x?a=1&b=2#frag")).toBe("/dashboard/x?a=1&b=2#frag");
  });

  it("allows an event page, nothing deeper or off-pattern", () => {
    expect(safeNextPath("/events/code-night")).toBe("/events/code-night");
    expect(safeNextPath("/events")).toBe("/events");
    for (const bad of ["/events/", "/events/a/register", "/events/../admin", "/events/A b", "/events//evil.test", "/eventsx/y"]) expect(safeNextPath(bad)).toBeNull();
  });

  it("allows a Library series or video page, nothing off-pattern", () => {
    expect(safeNextPath("/library")).toBe("/library");
    // BCC retired the index: a bare /library means home there, series pages still pass.
    expect(safeNextPath("/library", "bcc")).toBeNull();
    expect(safeNextPath("/library", "bgc")).toBe("/library");
    expect(safeNextPath("/library/ai-engineering-claude", "bcc")).toBe("/library/ai-engineering-claude");
    expect(safeNextPath("/library/ai-engineering-claude")).toBe("/library/ai-engineering-claude");
    expect(safeNextPath("/library/ai-engineering-claude/9oJySubZRSA")).toBe("/library/ai-engineering-claude/9oJySubZRSA");
    for (const bad of ["/library/", "/library/a/b/c", "/library/../admin", "/library//evil.test", "/libraryx/y"]) expect(safeNextPath(bad)).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath("")).toBeNull();
  });

  it.each([
    "//evil.test",
    "//evil.test/dashboard",
    "/\\evil.test",
    "/\\/evil.test",
    "https://evil.test",
    "https://evil.test/dashboard",
    "http://localhost/dashboard",
    "javascript:alert(1)",
    "data:text/html,x",
    "dashboard",
    "/",
    "/admin",
    "/login",
    " /dashboard",
    "\t/dashboard",
    "/dashboard\r\nSet-Cookie: a=b",
    "/dashboard\nLocation: https://evil.test",
    "/dashboard x",
    "/dashboard\u0000",
    "/dashboard\u007f",
  ])("rejects %j", (bad) => {
    expect(safeNextPath(bad)).toBeNull();
  });
});
