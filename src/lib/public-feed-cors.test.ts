import { describe, expect, it } from "vitest";
import { feedCorsHeaders, isAllowedFeedOrigin } from "./public-feed-cors";

describe("isAllowedFeedOrigin", () => {
  it.each(["https://www.wearebcc.org", "https://wearebcc.org", "https://www.wearebgc.org", "https://wearebgc.org"])("allows %s", (o) => {
    expect(isAllowedFeedOrigin(o, false)).toBe(true);
  });
  it("rejects other origins, lookalikes and http", () => {
    for (const o of ["https://evil.com", "https://wearebcc.org.evil.com", "http://wearebcc.org", "https://learn.wearebcc.org", "null", "", null, undefined]) {
      expect(isAllowedFeedOrigin(o, false)).toBe(false);
    }
  });
  it("allows localhost only outside production", () => {
    expect(isAllowedFeedOrigin("http://localhost:3000", true)).toBe(true);
    expect(isAllowedFeedOrigin("http://127.0.0.1:4000", true)).toBe(true);
    expect(isAllowedFeedOrigin("http://localhost:3000", false)).toBe(false);
    expect(isAllowedFeedOrigin("http://localhost.evil.com", true)).toBe(false);
  });
});

describe("feedCorsHeaders", () => {
  it("reflects an allowed origin, never a wildcard, and varies on Origin", () => {
    const h = feedCorsHeaders("https://www.wearebgc.org", false);
    expect(h["Access-Control-Allow-Origin"]).toBe("https://www.wearebgc.org");
    expect(h["Access-Control-Allow-Methods"]).toBe("GET, OPTIONS");
    expect(h.Vary).toBe("Origin");
  });
  it("omits the allow-origin header for a stranger", () => {
    expect(feedCorsHeaders("https://evil.com", false)["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(feedCorsHeaders(null, false)["Access-Control-Allow-Origin"]).toBeUndefined();
  });
});
