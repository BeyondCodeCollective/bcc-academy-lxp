import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LibraryCrumbs } from "./crumbs";

const render = (props: Parameters<typeof LibraryCrumbs>[0]) => renderToStaticMarkup(createElement(LibraryCrumbs, props));

describe("LibraryCrumbs", () => {
  it("episode: one back link to the series, no Library or Home crumb", () => {
    for (const signedIn of [true, false]) {
      const html = render({ back: { label: "Code Along: build a music app", href: "/library/code-along-music" }, signedIn });
      expect(html).toContain('href="/library/code-along-music"');
      expect(html).toContain("\u2190 Code Along: build a music app");
      expect(html.match(/<a /g)).toHaveLength(1);
      expect(html).not.toContain('href="/library"');
      expect(html).not.toContain("wearebcc.org");
    }
  });
  it("series page: no breadcrumb at all", () => {
    expect(render({ signedIn: true })).toBe("");
    expect(render({ signedIn: false })).toBe("");
  });
  it("library index: Home crumb only when signed out", () => {
    expect(render({ index: true, signedIn: true })).toBe("");
    const html = render({ index: true });
    expect(html).toContain('href="https://www.wearebcc.org/en"');
    expect(html).toMatch(/<span aria-current="page">Library<\/span>/);
    expect(html).not.toContain('href="/library"');
  });
});
