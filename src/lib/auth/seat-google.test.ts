import { describe, expect, it } from "vitest";
import { seatRedirectTo, seatReturnPath, splitGoogleName } from "./seat-google";

describe("seatReturnPath", () => {
  it("accepts landing page paths only", () => {
    expect(seatReturnPath("/bcc/catalyst-labs")).toBe("/bcc/catalyst-labs");
    expect(seatReturnPath("/catalyst/catalyst-labs")).toBe("/catalyst/catalyst-labs");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil", "/a/b/c", "/bcc/x?y=1", null, undefined, ""]) {
      expect(seatReturnPath(bad)).toBe("/");
    }
  });
});

describe("seatRedirectTo", () => {
  it("targets this host's seat callback and carries the page and date", () => {
    const u = new URL(seatRedirectTo("https://learn.wearebcc.org", "/bcc/catalyst-labs", "2027-01-12"));
    expect(u.origin + u.pathname).toBe("https://learn.wearebcc.org/auth/callback/seat");
    expect(u.searchParams.get("return")).toBe("/bcc/catalyst-labs");
    expect(u.searchParams.get("session")).toBe("2027-01-12");
  });
});

describe("splitGoogleName", () => {
  it("prefers given and family name, falls back to the full name", () => {
    expect(splitGoogleName({ given_name: "Ana", family_name: "Reyes" })).toEqual({ first: "Ana", last: "Reyes" });
    expect(splitGoogleName({ full_name: "Ana M Reyes" })).toEqual({ first: "Ana", last: "M Reyes" });
    expect(splitGoogleName({})).toEqual({ first: "", last: "" });
  });
});
