import { describe, expect, it } from "vitest";
import { describeSentinelError, SentinelReadError } from "./describe-error";

describe("describeSentinelError", () => {
  it("explains a bare fetch failure and includes the cause code", () => {
    const err = new TypeError("fetch failed", {
      cause: Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" }),
    });
    const msg = describeSentinelError(err);
    expect(msg).toContain("Could not reach Supabase (ENOTFOUND)");
    expect(msg).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("explains fetch failed with no cause", () => {
    expect(describeSentinelError(new TypeError("fetch failed"))).toContain("Could not reach Supabase.");
  });

  it("passes other errors through", () => {
    expect(describeSentinelError(new Error("boom"))).toBe("boom");
    expect(describeSentinelError("x")).toBe("x");
  });

  it("names the table a check failed reading", () => {
    const cause = new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) });
    const msg = describeSentinelError(new SentinelReadError("attendance", "fetch failed", cause));
    expect(msg).toContain('Reading "attendance" failed');
    expect(msg).toContain("ECONNRESET");
    expect(describeSentinelError(new SentinelReadError("students", "permission denied"))).toBe(
      'Reading "students" failed: permission denied',
    );
  });
});
