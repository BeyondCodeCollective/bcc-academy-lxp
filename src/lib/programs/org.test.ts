import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: { eq: [string, unknown][]; table: string[] } = { eq: [], table: [] };
let result: { data: unknown } | Error = { data: [] };

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (t: string) => {
      calls.table.push(t);
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => (calls.eq.push([c, v]), b);
      b.order = () => b;
      b.then = (res: (v: unknown) => void, rej: (e: unknown) => void) =>
        result instanceof Error ? rej(result) : res(result);
      return b;
    },
  }),
}));
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/programs/hidden", () => ({ getHiddenTrackSlugs: async () => new Set() }));
vi.mock("@/lib/programs/override-entitlement", () => ({ mayUseProgramOverride: async () => true }));

import { isOrg, ORGS } from "./org";
import { listProgramsForOrg } from "./server";

beforeEach(() => {
  calls.eq = [];
  calls.table = [];
  result = { data: [] };
});

describe("isOrg", () => {
  it("accepts only bcc and bgc", () => {
    expect(ORGS).toEqual(["bcc", "bgc"]);
    expect(isOrg("bcc")).toBe(true);
    expect(isOrg("bgc")).toBe(true);
    for (const v of ["BCC", "", "forte", null, undefined, 1]) expect(isOrg(v)).toBe(false);
  });
});

describe("listProgramsForOrg", () => {
  it("filters programs by the org column and maps slug and name", async () => {
    result = { data: [{ slug: "atg", name: "Beyond the Game" }, { slug: "x", name: null }] };
    expect(await listProgramsForOrg("bcc")).toEqual([
      { slug: "atg", name: "Beyond the Game" },
      { slug: "x", name: "x" },
    ]);
    expect(calls.table).toEqual(["programs"]);
    expect(calls.eq).toEqual([["org", "bcc"]]);
  });

  it("returns [] for an unknown org without querying", async () => {
    expect(await listProgramsForOrg("nope" as never)).toEqual([]);
    expect(calls.table).toEqual([]);
  });

  it("degrades to [] when the read fails", async () => {
    result = new Error("down");
    expect(await listProgramsForOrg("bgc")).toEqual([]);
  });
});
