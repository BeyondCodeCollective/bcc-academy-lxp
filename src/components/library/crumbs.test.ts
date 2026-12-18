import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LibraryCrumbs } from "./crumbs";

const render = (props: Parameters<typeof LibraryCrumbs>[0]) => renderToStaticMarkup(createElement(LibraryCrumbs, props));
const series = { title: "Code Along: Build a Music App", href: "/library/code-along-music" };
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("LibraryCrumbs", () => {
  it("part page: Library / series / Part N, identical signed in or out", () => {
    const a = render({ trail: { series, part: 2 }, signedIn: true });
    const b = render({ trail: { series, part: 2 }, signedIn: false });
    expect(a).toBe(b);
    expect(text(a)).toBe("Library / Code Along: Build a Music App / Part 2");
    expect(a).toContain('href="/library"');
    expect(a).toContain('href="/library/code-along-music"');
    expect(a).toMatch(/<span aria-current="page">Part 2<\/span>/);
    expect(a).not.toContain("My Courses");
    expect(a).not.toContain("wearebcc.org");
  });
  it("series page: Library / series, no Part, no Home or My Courses", () => {
    for (const signedIn of [true, false]) {
      const html = render({ trail: { series }, signedIn });
      expect(text(html)).toBe("Library / Code Along: Build a Music App");
      expect(html).not.toContain("Part");
      expect(html).not.toContain("My Courses");
      expect(html).not.toContain("wearebcc.org");
    }
  });
  it("library index: Home crumb only when signed out", () => {
    expect(render({ index: true, signedIn: true })).toBe("");
    const html = render({ index: true });
    expect(html).toContain('href="https://www.wearebcc.org/en"');
    expect(html).toMatch(/<span aria-current="page">Library<\/span>/);
    expect(html).not.toContain('href="/library"');
  });
});
