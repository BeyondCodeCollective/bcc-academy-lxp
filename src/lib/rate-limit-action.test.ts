import { describe, expect, it, vi } from "vitest";

let ip = "203.0.113.1";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": ip }),
}));

import { publicActionLimit } from "./rate-limit-action";

describe("publicActionLimit", () => {
  it("allows up to max, then blocks, per IP and scope", async () => {
    const opts = { scope: "t-basic", max: 2, windowMs: 60_000 };
    expect(await publicActionLimit(opts)).toBeNull();
    expect(await publicActionLimit(opts)).toBeNull();
    expect(await publicActionLimit(opts)).toMatch(/Too many/);
    ip = "203.0.113.2";
    expect(await publicActionLimit(opts)).toBeNull();
    ip = "203.0.113.1";
    expect(await publicActionLimit({ ...opts, scope: "t-other" })).toBeNull();
  });
});
