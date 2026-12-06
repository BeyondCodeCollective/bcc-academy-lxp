import { afterEach, describe, expect, it, vi } from "vitest";

import { liveSources, NO_TOKEN } from "./sources";

describe("GFX sources without a token", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("every GitHub source returns one clear line and makes no request", async () => {
    delete process.env.GITHUB_PROJECT_TOKEN;
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    for (const out of [await liveSources.board(), await liveSources.prs(), await liveSources.deploy(), await liveSources.capture("x", "n")]) {
      expect(out).toBe(NO_TOKEN);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("a GitHub failure degrades to a retry line, not a throw", async () => {
    process.env.GITHUB_PROJECT_TOKEN = "t";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 502 })));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await liveSources.prs()).toMatch(/Try again/);
    spy.mockRestore();
    delete process.env.GITHUB_PROJECT_TOKEN;
  });
});
