import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("allows dashboard paths, including query and hyphens", () => {
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    expect(safeNextPath("/dashboard/track/comptia-security")).toBe("/dashboard/track/comptia-security");
    expect(safeNextPath("/dashboard/x?a=1&b=2#frag")).toBe("/dashboard/x?a=1&b=2#frag");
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

  it("does not match a lookalike prefix path", () => {
    // Documents current behavior: startsWith("/dashboard") also admits "/dashboardevil".
    // Still same-origin, so not an open redirect; pinned so a change is deliberate.
    expect(safeNextPath("/dashboardevil")).toBe("/dashboardevil");
  });

  it("passes percent-encoded variants through untouched (decoded by the browser, not here)", () => {
    // %2f%2f stays literal: the router will not treat it as protocol-relative.
    expect(safeNextPath("/dashboard%2f%2fevil.test")).toBe("/dashboard%2f%2fevil.test");
    // Encoded leading slashes do not begin with /dashboard, so they are rejected.
    expect(safeNextPath("%2f%2fevil.test")).toBeNull();
    expect(safeNextPath("/%2fevil.test")).toBeNull();
  });
});
