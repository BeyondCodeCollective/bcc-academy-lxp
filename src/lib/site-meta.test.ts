import { describe, expect, it } from "vitest";
import { siteMetaFor, sitemapPathsFor } from "./site-meta";

describe("siteMetaFor", () => {
  it("BGC host gets BGC copy and origin, no BCC wording", () => {
    const m = siteMetaFor("bgc");
    expect(m.origin).toBe("https://learn.wearebgc.org");
    expect(m.siteName).toBe("Black Girls Code");
    expect(JSON.stringify(m)).not.toMatch(/Beyond Code|BCC|bccacademy/);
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
