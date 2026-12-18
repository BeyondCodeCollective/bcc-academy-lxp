import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LibraryCrumbs } from "./crumbs";

const crumbsEl = (crumbs?: { label: string; href: string }[]) => createElement(LibraryCrumbs, { crumbs });
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[2], m[1]]);

describe("LibraryCrumbs", () => {
  it("video page: Home, Library and series link; the part is the current page", () => {
    const html = renderToStaticMarkup(
      crumbsEl([{ label: "Building with Microsoft AI", href: "/library/ms-ai" }, { label: "Part 1", href: "/library/ms-ai/a" }]),
    );
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(links(html)).toEqual([
      ["Home", "https://www.wearebcc.org/en"],
      ["Library", "/library"],
      ["Building with Microsoft AI", "/library/ms-ai"],
    ]);
    expect(html).toMatch(/<span aria-current="page">Part 1<\/span>/);
  });
  it("series page: series is the current page, not a link", () => {
    const html = renderToStaticMarkup(crumbsEl([{ label: "Series", href: "/library/s" }]));
    expect(links(html)).toEqual([["Home", "https://www.wearebcc.org/en"], ["Library", "/library"]]);
    expect(html).toMatch(/<span aria-current="page">Series<\/span>/);
  });
  it("library index: only Home links", () => {
    const html = renderToStaticMarkup(crumbsEl());
    expect(links(html)).toEqual([["Home", "https://www.wearebcc.org/en"]]);
    expect(html).toMatch(/<span aria-current="page">Library<\/span>/);
  });
  it("signed in: no corporate Home, never starts with My courses, nothing on the index", () => {
    expect(renderToStaticMarkup(createElement(LibraryCrumbs, { signedIn: true }))).toBe("");
    const html = renderToStaticMarkup(createElement(LibraryCrumbs, { signedIn: true, crumbs: [{ label: "Series", href: "/library/s" }] }));
    expect(links(html)).toEqual([["Library", "/library"]]);
    expect(html).not.toContain("My courses");
    expect(html).not.toContain("wearebcc.org");
  });
});
