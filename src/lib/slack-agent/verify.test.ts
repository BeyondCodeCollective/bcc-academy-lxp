import { describe, expect, it } from "vitest";
import { MAX_SKEW_SECONDS, signSlackBody, verifySlackRequest } from "./verify";

const secret = "test-signing-secret";
const body = "payload=%7B%22a%22%3A1%7D";
const now = 1_800_000_000;
const ts = String(now);

describe("verifySlackRequest", () => {
  it("accepts a correctly signed fresh request", () => {
    const signature = signSlackBody(secret, ts, body);
    expect(verifySlackRequest({ secret, timestamp: ts, signature, rawBody: body, nowSeconds: now })).toEqual({ ok: true });
  });

  it("rejects a tampered body", () => {
    const signature = signSlackBody(secret, ts, body);
    const r = verifySlackRequest({ secret, timestamp: ts, signature, rawBody: body + "x", nowSeconds: now });
    expect(r).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a signature made with another secret", () => {
    const signature = signSlackBody("other", ts, body);
    expect(verifySlackRequest({ secret, timestamp: ts, signature, rawBody: body, nowSeconds: now }).ok).toBe(false);
  });

  it("rejects a replay older than five minutes, and one from the future", () => {
    const old = String(now - MAX_SKEW_SECONDS - 1);
    expect(
      verifySlackRequest({ secret, timestamp: old, signature: signSlackBody(secret, old, body), rawBody: body, nowSeconds: now }),
    ).toEqual({ ok: false, reason: "stale" });
    const future = String(now + MAX_SKEW_SECONDS + 1);
    expect(
      verifySlackRequest({ secret, timestamp: future, signature: signSlackBody(secret, future, body), rawBody: body, nowSeconds: now }).ok,
    ).toBe(false);
  });

  it("accepts a request just inside the window", () => {
    const edge = String(now - MAX_SKEW_SECONDS);
    expect(
      verifySlackRequest({ secret, timestamp: edge, signature: signSlackBody(secret, edge, body), rawBody: body, nowSeconds: now }).ok,
    ).toBe(true);
  });

  it("rejects missing headers and a wrong-length signature", () => {
    expect(verifySlackRequest({ secret, timestamp: null, signature: "v0=x", rawBody: body, nowSeconds: now }).ok).toBe(false);
    expect(verifySlackRequest({ secret, timestamp: ts, signature: null, rawBody: body, nowSeconds: now }).ok).toBe(false);
    expect(verifySlackRequest({ secret, timestamp: ts, signature: "v0=short", rawBody: body, nowSeconds: now }).ok).toBe(false);
  });
});
