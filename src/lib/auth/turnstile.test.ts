import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTurnstileEnforced, verifyTurnstileToken } from "./turnstile";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "shh-secret");
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("verifyTurnstileToken", () => {
  it("passes without calling Cloudflare when a key is unset", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(isTurnstileEnforced()).toBe(false);
    expect(await verifyTurnstileToken(undefined)).toBe(true);
    vi.stubEnv("TURNSTILE_SECRET_KEY", "shh-secret");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect(await verifyTurnstileToken("tok")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes when Cloudflare says success", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    expect(await verifyTurnstileToken("tok")).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(String(init.body)).toContain("response=tok");
  });

  it("fails on a rejected token, missing token, bad status or network error", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: false }) });
    expect(await verifyTurnstileToken("tok")).toBe(false);
    expect(await verifyTurnstileToken(undefined)).toBe(false);
    fetchMock.mockResolvedValue({ ok: false });
    expect(await verifyTurnstileToken("tok")).toBe(false);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error("boom"));
    expect(await verifyTurnstileToken("tok")).toBe(false);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("shh-secret");
  });
});
