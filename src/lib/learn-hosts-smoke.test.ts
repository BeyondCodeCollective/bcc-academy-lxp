import { describe, expect, it } from "vitest";
import { brandsToCheck, evalBrand, evalFeed, evalHttps, evalLogin, formatLine, titleOf } from "../../scripts/lib/learn-hosts.mjs";

describe("brandsToCheck", () => {
  it("defaults to both and accepts one", () => {
    expect(brandsToCheck(undefined)).toEqual(["bcc", "bgc"]);
    expect(brandsToCheck("all")).toEqual(["bcc", "bgc"]);
    expect(brandsToCheck("bgc")).toEqual(["bgc"]);
  });
  it("rejects an unknown brand", () => {
    expect(() => brandsToCheck("evil")).toThrow(/Unknown brand/);
  });
});

describe("evalHttps", () => {
  const host = "learn.wearebgc.org";
  it("passes a 200 on the host", () => {
    expect(evalHttps({ status: 200, finalUrl: `https://${host}/` }, host).ok).toBe(true);
  });
  it("fails on a network error, a 5xx and an off-host redirect", () => {
    expect(evalHttps({ status: 0, finalUrl: "", error: "ENOTFOUND" }, host).ok).toBe(false);
    expect(evalHttps({ status: 502, finalUrl: `https://${host}/` }, host).ok).toBe(false);
    expect(evalHttps({ status: 200, finalUrl: "https://bccacademy.io/" }, host).detail).toMatch(/off-host/);
  });
});

describe("evalLogin", () => {
  it("needs a sign-in form", () => {
    expect(evalLogin({ status: 200, body: "<h1>Sign in</h1><input type=email>" }).ok).toBe(true);
    expect(evalLogin({ status: 200, body: "<h1>Welcome</h1>" }).ok).toBe(false);
    expect(evalLogin({ status: 404, body: "Sign in <input>" }).ok).toBe(false);
  });
});

describe("evalFeed", () => {
  const host = "learn.wearebgc.org";
  const body = (url: string) => JSON.stringify({ events: [{ register_url: url }] });
  it("accepts an events array", () => {
    expect(evalFeed({ status: 200, body: body("https://bccacademy.io/events/a/register") }, host).ok).toBe(true);
    expect(evalFeed({ status: 200, body: JSON.stringify({ events: [] }) }, host).ok).toBe(true);
  });
  it("rejects bad status, non-JSON, missing array and relative urls", () => {
    expect(evalFeed({ status: 500, body: "" }, host).ok).toBe(false);
    expect(evalFeed({ status: 200, body: "<html>" }, host).ok).toBe(false);
    expect(evalFeed({ status: 200, body: "{}" }, host).ok).toBe(false);
    expect(evalFeed({ status: 200, body: body("/events/a/register") }, host).ok).toBe(false);
  });
  it("strict mode requires the learn host", () => {
    expect(evalFeed({ status: 200, body: body("https://bccacademy.io/events/a/register") }, host, true).ok).toBe(false);
    expect(evalFeed({ status: 200, body: body(`https://${host}/events/a/register`) }, host, true).ok).toBe(true);
  });
});

describe("evalBrand", () => {
  const page = (t: string) => `<html><head><title>${t}</title></head></html>`;
  it("matches each brand and rejects the other", () => {
    expect(evalBrand({ status: 200, body: page("Events · Black Girls Code") }, "bgc").ok).toBe(true);
    expect(evalBrand({ status: 200, body: page("Events · Beyond Code Collective") }, "bcc").ok).toBe(true);
    expect(evalBrand({ status: 200, body: page("Events · Beyond Code Collective") }, "bgc").ok).toBe(false);
    expect(evalBrand({ status: 200, body: page("Events · Black Girls Code") }, "bcc").ok).toBe(false);
  });
  it("fails without a title or a 200", () => {
    expect(evalBrand({ status: 200, body: "<html></html>" }, "bcc").ok).toBe(false);
    expect(evalBrand({ status: 404, body: page("Black Girls Code") }, "bgc").ok).toBe(false);
  });
});

describe("helpers", () => {
  it("titleOf reads the title", () => {
    expect(titleOf("<title> Hi </title>")).toBe("Hi");
    expect(titleOf(undefined)).toBe("");
  });
  it("formatLine marks pass and fail", () => {
    expect(formatLine("h", "https", { ok: true, detail: "x" })).toBe("PASS  h  https  x");
    expect(formatLine("h", "https", { ok: false, detail: "y" })).toMatch(/^FAIL/);
  });
});
