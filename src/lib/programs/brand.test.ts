import { describe, expect, it } from "vitest";
import { brandForHeaders, brandForHost, brandFromParam, programIdsForBrand, programInBrand, registerUrlForBrand } from "./brand";
import { scopeToPrograms } from "@/lib/events-directory";

describe("brandForHost", () => {
  it("maps the two learn.* front doors", () => {
    expect(brandForHost("learn.wearebcc.org")).toBe("bcc");
    expect(brandForHost("learn.wearebgc.org")).toBe("bgc");
    expect(brandForHost("LEARN.WEAREBGC.ORG:443")).toBe("bgc");
  });
  it("leaves the apex, previews, localhost and unknown hosts unscoped", () => {
    for (const h of ["bccacademy.io", "www.bccacademy.io", "localhost:3000", "x.vercel.app", "evil-learn.wearebcc.org", "", null, undefined]) {
      expect(brandForHost(h)).toBeNull();
    }
  });
  it("does not resolve prototype keys as brands", () => {
    expect(brandForHost("constructor")).toBeNull();
    expect(brandForHost("__proto__")).toBeNull();
  });
  it("prefers x-forwarded-host", () => {
    const h = new Headers({ host: "bccacademy.io", "x-forwarded-host": "learn.wearebgc.org" });
    expect(brandForHeaders(h)).toBe("bgc");
    expect(brandForHeaders(new Headers({ host: "bccacademy.io" }))).toBeNull();
  });
});

describe("programInBrand", () => {
  it("passes everything when there is no brand, and only matching orgs otherwise", () => {
    expect(programInBrand("bgc", null)).toBe(true);
    expect(programInBrand("bcc", "bcc")).toBe(true);
    expect(programInBrand("bgc", "bcc")).toBe(false);
    expect(programInBrand(null, "bcc")).toBe(false);
  });
});

describe("programIdsForBrand", () => {
  it("filters programs by org and returns ids", async () => {
    const seen: [string, string][] = [];
    const svc = {
      from: () => ({
        select: () => ({ eq: async (c: string, v: string) => (seen.push([c, v]), { data: [{ id: "a" }, { id: "b" }] }) }),
      }),
    };
    expect(await programIdsForBrand(svc as never, "bcc")).toEqual(["a", "b"]);
    expect(seen).toEqual([["org", "bcc"]]);
  });
  it("is empty (fail closed) when the read returns nothing", async () => {
    const svc = { from: () => ({ select: () => ({ eq: async () => ({ data: null }) }) }) };
    expect(await programIdsForBrand(svc as never, "bgc")).toEqual([]);
  });
});

describe("scopeToPrograms", () => {
  const rec = () => {
    const calls: unknown[][] = [];
    const q = { eq: (...a: unknown[]) => (calls.push(["eq", ...a]), q), in: (...a: unknown[]) => (calls.push(["in", ...a]), q) };
    return { q, calls };
  };
  it("null leaves the query unscoped", () => {
    const { q, calls } = rec();
    scopeToPrograms(q, null);
    expect(calls).toEqual([]);
  });
  it("a string is one program, an array is a brand set, an empty array matches nothing", () => {
    let r = rec();
    scopeToPrograms(r.q, "p1");
    expect(r.calls).toEqual([["eq", "program_id", "p1"]]);
    r = rec();
    scopeToPrograms(r.q, ["p1", "p2"]);
    expect(r.calls).toEqual([["in", "program_id", ["p1", "p2"]]]);
    r = rec();
    scopeToPrograms(r.q, []);
    expect(r.calls).toEqual([["in", "program_id", []]]);
  });
});

describe("feed brand helpers", () => {
  it("brandFromParam accepts only known brands, case-insensitively", () => {
    expect(brandFromParam("BGC")).toBe("bgc");
    expect(brandFromParam(" bcc ")).toBe("bcc");
    for (const v of ["", null, undefined, "atg", "bgc,bcc", "__proto__"]) expect(brandFromParam(v)).toBeNull();
  });
  it("registerUrlForBrand is absolute on the brand's learn host", () => {
    expect(registerUrlForBrand("bcc", "code-night")).toBe("https://learn.wearebcc.org/events/code-night/register");
    expect(registerUrlForBrand("bgc", "x")).toBe("https://learn.wearebgc.org/events/x/register");
  });
});
