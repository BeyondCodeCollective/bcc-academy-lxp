import { describe, expect, it } from "vitest";
import { surveySiteName, filterRowsToBrand, BRAND_ORIGINS, brandForHeaders, crossBrandOrigin, brandForHost, brandFromParam, confinedBrand, filterToBrandSlugs, programIdsForBrand, programInBrand, programSlugsForBrand, registerUrlForBrand, registerBaseForBrand, slugVisibleInBrand, eventsBrandForHost } from "./brand";
import { groupProgramsByOrg } from "./org";
import { inScope } from "@/lib/events-server";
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
    expect(registerUrlForBrand("bgc", "x")).toBe("https://bccacademy.io/events/x/register");
  });

  it("registerBaseForBrand honors the env override and ignores junk", () => {
    expect(registerBaseForBrand("bgc", { BGC_LEARN_BASE: "https://learn.wearebgc.org/" })).toBe("https://learn.wearebgc.org");
    expect(registerBaseForBrand("bgc", { BGC_LEARN_BASE: "javascript:x" })).toBe("https://bccacademy.io");
    expect(registerBaseForBrand("bcc", {})).toBe("https://learn.wearebcc.org");
  });
});

describe("confinedBrand (master exception)", () => {
  it("confines everyone but master to the host's brand", () => {
    expect(confinedBrand("bgc", false)).toBe("bgc");
    expect(confinedBrand("bcc", false)).toBe("bcc");
  });
  it("lets the master tier cross brands", () => {
    expect(confinedBrand("bgc", true)).toBeNull();
    expect(confinedBrand("bcc", true)).toBeNull();
  });
  it("leaves unbranded hosts unconfined for everyone", () => {
    expect(confinedBrand(null, false)).toBeNull();
  });
});

describe("programSlugsForBrand and filterToBrandSlugs", () => {
  it("reads slugs by org and fails closed", async () => {
    const svc = { from: () => ({ select: () => ({ eq: async () => ({ data: [{ slug: "forte" }, { slug: "atg" }] }) }) }) };
    expect([...(await programSlugsForBrand(svc as never, "bcc"))].sort()).toEqual(["atg", "forte"]);
    const empty = { from: () => ({ select: () => ({ eq: async () => ({ data: null }) }) }) };
    expect((await programSlugsForBrand(empty as never, "bgc")).size).toBe(0);
  });
  it("filters lists to the brand and passes everything when unscoped", () => {
    const list = [{ slug: "bgc" }, { slug: "forte" }, { slug: "atg" }];
    expect(filterToBrandSlugs(list, new Set(["bgc"]))).toEqual([{ slug: "bgc" }]);
    expect(filterToBrandSlugs(list, new Set())).toEqual([]);
    expect(filterToBrandSlugs(list, null)).toEqual(list);
  });
});

describe("slugVisibleInBrand (landing, join, apply guards)", () => {
  const bgc = new Set(["bgc"]);
  const bcc = new Set(["forte", "atg"]);
  it("hides the other brand's program", () => {
    expect(slugVisibleInBrand("forte", bgc, "bgc")).toBe(false);
    expect(slugVisibleInBrand("bgc", bcc, "bcc")).toBe(false);
    expect(slugVisibleInBrand("bgc", bgc, "bgc")).toBe(true);
  });
  it("treats program-less pages as BCC", () => {
    expect(slugVisibleInBrand(null, bcc, "bcc")).toBe(true);
    expect(slugVisibleInBrand(null, bgc, "bgc")).toBe(false);
  });
  it("is unscoped on the apex", () => {
    expect(slugVisibleInBrand("bgc", null, null)).toBe(true);
  });
});

describe("inScope (event detail and landing lookups)", () => {
  const rows = [{ program_id: "p-bgc" }, { program_id: "p-bcc" }];
  it("drops out-of-brand events so the page 404s", () => {
    expect(inScope(rows, new Set(["p-bcc"]))).toEqual([{ program_id: "p-bcc" }]);
    expect(inScope(rows, new Set())).toEqual([]);
  });
  it("keeps everything on an unscoped host", () => {
    expect(inScope(rows, null)).toEqual(rows);
  });
});

describe("crossBrandOrigin", () => {
  it("bounces a BGC learner signing in on the BCC host to the BGC origin", () => {
    expect(crossBrandOrigin("bcc", "bgc", false)).toBe(BRAND_ORIGINS.bgc);
  });
  it("bounces a BCC learner signing in on the BGC host to the BCC origin", () => {
    expect(crossBrandOrigin("bgc", "bcc", false)).toBe(BRAND_ORIGINS.bcc);
  });
  it("stays put on the matching host, an unscoped host, or for master", () => {
    expect(crossBrandOrigin("bgc", "bgc", false)).toBeNull();
    expect(crossBrandOrigin(null, "bgc", false)).toBeNull();
    expect(crossBrandOrigin("bcc", "bgc", true)).toBeNull();
  });
});

describe("filterRowsToBrand", () => {
  const rows = [{ id: 1, p: "bgc" }, { id: 2, p: "forte" }, { id: 3, p: null }];
  const slugs = new Set(["bgc"]);
  it("keeps only the brand's rows on a brand host, no program counting as BCC", () => {
    expect(filterRowsToBrand(rows, (r) => r.p, slugs, "bgc").map((r) => r.id)).toEqual([1]);
    expect(filterRowsToBrand(rows, (r) => r.p, new Set(["forte"]), "bcc").map((r) => r.id)).toEqual([2, 3]);
  });
  it("keeps everything on an unscoped host", () => {
    expect(filterRowsToBrand(rows, (r) => r.p, null, null)).toHaveLength(3);
  });
});

describe("groupProgramsByOrg", () => {
  it("groups by org in fixed order and drops empty groups without hiding any program", () => {
    const g = groupProgramsByOrg([{ slug: "a", org: "bgc" as const }, { slug: "b", org: "bcc" as const }, { slug: "c", org: "bgc" as const }]);
    expect(g.map((x) => [x.org, x.items.map((i) => i.slug)])).toEqual([["bcc", ["b"]], ["bgc", ["a", "c"]]]);
    expect(groupProgramsByOrg([{ slug: "z", org: "bcc" as const }]).map((x) => x.org)).toEqual(["bcc"]);
  });
});

describe("surveySiteName", () => {
  it("follows the host when scoped", () => {
    expect(surveySiteName("bgc", "bcc-workshop")).toBe("Black Girls Code");
    expect(surveySiteName("bcc", "bgc-participant-2026")).toBe("BCC Academy");
  });
  it("follows the survey on an unscoped host", () => {
    expect(surveySiteName(null, "bgc-participant-2026")).toBe("Black Girls Code");
    expect(surveySiteName(null, "cyberdeck-pre")).toBe("BCC Academy");
  });
});

describe("eventsBrandForHost (events list scope)", () => {
  it("lists BGC only on the BGC host and BCC everywhere else", () => {
    expect(eventsBrandForHost("learn.wearebgc.org")).toBe("bgc");
    expect(eventsBrandForHost("learn.wearebcc.org")).toBe("bcc");
    for (const h of ["bccacademy.io", "www.bccacademy.io", "localhost:3000", "unknown.example.com", "", null, undefined]) {
      expect(eventsBrandForHost(h)).toBe("bcc");
    }
  });
  it("maps BGC_EXTRA_HOSTS to BGC for pre-DNS testing, and nothing else", () => {
    const env = { BGC_EXTRA_HOSTS: " Test-bgc.vercel.app , other.vercel.app" };
    expect(brandForHost("test-bgc.vercel.app", env)).toBe("bgc");
    expect(eventsBrandForHost("other.vercel.app:443", env)).toBe("bgc");
    expect(eventsBrandForHost("third.vercel.app", env)).toBe("bcc");
    expect(brandForHost("third.vercel.app", env)).toBeNull();
    expect(brandForHost("test-bgc.vercel.app", {})).toBeNull();
  });
});

describe("event list and detail scoping by host", () => {
  const events = [{ program_id: "p-bgc" }, { program_id: "p-bcc" }];
  const idsFor = (brand: "bcc" | "bgc") => new Set([brand === "bgc" ? "p-bgc" : "p-bcc"]);
  it("BGC host: BGC only, BCC event detail 404s", () => {
    expect(inScope(events, idsFor(eventsBrandForHost("learn.wearebgc.org")))).toEqual([{ program_id: "p-bgc" }]);
  });
  it("BCC host: BCC only, BGC event detail 404s", () => {
    expect(inScope(events, idsFor(brandForHost("learn.wearebcc.org") ?? "bcc"))).toEqual([{ program_id: "p-bcc" }]);
  });
  it("apex list is BCC only", () => {
    expect(inScope(events, idsFor(eventsBrandForHost("bccacademy.io")))).toEqual([{ program_id: "p-bcc" }]);
  });
});

describe("event detail scope by host (cutover step 8)", () => {
  const rows = [{ program_id: "p-bgc", slug: "code-night" }];
  const idsFor = (brand: "bcc" | "bgc") => new Set([brand === "bgc" ? "p-bgc" : "p-bcc"]);
  const visible = (host: string) => inScope(rows, idsFor(eventsBrandForHost(host))).length > 0;
  it("404s a BGC event slug on the bccacademy.io apex", () => {
    expect(visible("bccacademy.io")).toBe(false);
    expect(visible("www.bccacademy.io")).toBe(false);
  });
  it("still loads a BGC event slug on learn.wearebgc.org", () => {
    expect(visible("learn.wearebgc.org")).toBe(true);
  });
});
