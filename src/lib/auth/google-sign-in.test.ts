import { describe, expect, it } from "vitest";
import { googleRedirectTo, isGoogleSignInEnabled } from "./google-sign-in";

describe("isGoogleSignInEnabled", () => {
  it("is off unless the flag is exactly true", () => {
    expect(isGoogleSignInEnabled({})).toBe(false);
    expect(isGoogleSignInEnabled({ GOOGLE_SIGN_IN_ENABLED: "" })).toBe(false);
    expect(isGoogleSignInEnabled({ GOOGLE_SIGN_IN_ENABLED: "1" })).toBe(false);
    expect(isGoogleSignInEnabled({ GOOGLE_SIGN_IN_ENABLED: "false" })).toBe(false);
    expect(isGoogleSignInEnabled({ GOOGLE_SIGN_IN_ENABLED: " TRUE " })).toBe(true);
  });
});

describe("googleRedirectTo", () => {
  it("returns to the same host's callback", () => {
    expect(googleRedirectTo("https://learn.wearebcc.org", null)).toBe("https://learn.wearebcc.org/auth/callback");
    expect(googleRedirectTo("https://community.wearebgc.org", undefined)).toBe("https://community.wearebgc.org/auth/callback");
  });

  it("keeps a safe next", () => {
    expect(googleRedirectTo("https://learn.wearebcc.org", "/dashboard/survey/1")).toBe(
      `https://learn.wearebcc.org/auth/callback?next=${encodeURIComponent("/dashboard/survey/1")}`,
    );
  });

  it.each(["//evil.test", "https://evil.test", "/\\evil.test"])("drops an unsafe next %j", (bad) => {
    expect(googleRedirectTo("https://learn.wearebcc.org", bad)).toBe("https://learn.wearebcc.org/auth/callback");
  });
});
