import { describe, expect, it } from "vitest";
import { pageTitleFor, siteMetaFor, sitemapPathsFor } from "./site-meta";

describe("siteMetaFor", () => {
  it("BGC host gets BGC copy and origin, no BCC wording", () => {
    const m = siteMetaFor("bgc");
    expect(m.origin).toBe("https://learn.wearebgc.org");
    expect(m.siteName).toBe("Black Girls Code");
    expect(JSON.stringify(m)).not.toMatch(/Beyond Code|BCC|bccacademy/);
  });
  it("BGC social card alt text never mentions BCC", () => {
    expect(siteMetaFor("bgc").imageAlt).toBe("Black Girls Code: Girls who build with technology");
    expect(siteMetaFor("bgc").imageAlt).not.toMatch(/Beyond Code|BCC/i);
  });
  it("BCC hosts never mention Black Girls Code", () => {
    for (const brand of ["bcc", null] as const) {
      expect(JSON.stringify(siteMetaFor(brand))).not.toMatch(/Black Girls Code|BGC/i);
    }
  });
  it("unbranded hosts keep the original BCC Academy metadata", () => {
    const m = siteMetaFor(null);
    expect(m.origin).toBe("https://bccacademy.io");
    expect(m.siteName).toBe("BCC Academy");
  });
  it("BCC learn host links to itself", () => {
    expect(siteMetaFor("bcc").origin).toBe("https://learn.wearebcc.org");
  });
});

describe("title template and page titles", () => {
  it("BGC pages get the BGC site name in the title template and page titles", () => {
    expect(siteMetaFor("bgc").titleTemplate).toBe("%s · Black Girls Code");
    // Next applies the root template to the page title, so the suffix must appear once.
    const rendered = siteMetaFor("bgc").titleTemplate!.replace("%s", pageTitleFor("bgc", "Events", "Org"));
    expect(rendered).toBe("Events · Black Girls Code");
    expect(JSON.stringify([siteMetaFor("bgc").titleTemplate, pageTitleFor("bgc", "Events", "Org"), siteMetaFor("bgc").title])).not.toMatch(/Beyond Code|BCC|Org/);
  });
  it("BCC and unbranded hosts keep their wording and set no template", () => {
    for (const brand of ["bcc", null] as const) {
      expect(siteMetaFor(brand).titleTemplate).toBeNull();
      expect(pageTitleFor(brand, "Events", "Beyond Code Collective")).toBe("Events · Beyond Code Collective");
      expect(siteMetaFor(brand).siteName).toBe(brand === "bcc" ? "Beyond Code Collective" : "BCC Academy");
    }
  });
});

describe("sitemapPathsFor", () => {
  it("BGC lists /events and no BCC apply pages", () => {
    const paths = sitemapPathsFor("bgc").map((p) => p.path);
    expect(paths).toContain("/events");
    expect(paths.some((p) => p.startsWith("/apply"))).toBe(false);
  });
  it("BCC lists /events and its apply pages", () => {
    const paths = sitemapPathsFor("bcc").map((p) => p.path);
    expect(paths).toEqual(expect.arrayContaining(["/events", "/apply/home-for-summer"]));
  });
  it("apex list is unchanged", () => {
    expect(sitemapPathsFor(null).map((p) => p.path)).toContain("/platform-brief");
  });
});
