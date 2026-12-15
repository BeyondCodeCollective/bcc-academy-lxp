import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./bcc-font", () => ({ bccFontClass: "font-var" }));
import { renderToStaticMarkup } from "react-dom/server";
import { EventDetailSkeleton, EventsListSkeleton } from "./events-skeletons";

describe("events skeletons", () => {
  it("use the BCC skin and never mention BGC", () => {
    for (const C of [EventsListSkeleton, EventDetailSkeleton]) {
      const html = renderToStaticMarkup(createElement(C));
      expect(html).toContain('data-events-skin="bcc"');
      expect(html.toLowerCase()).not.toContain("bgc");
      expect(html).toContain('aria-busy="true"');
    }
  });
  it("list skeleton mirrors the BCC list: search form chips and flyer board, no image-over-text cards", () => {
    const html = renderToStaticMarkup(createElement(EventsListSkeleton));
    expect(html).toContain("data-bcc-board");
    expect(html).toContain("data-bcc-flyer");
    expect(html).toContain("rounded-full");
    expect(html).not.toContain("aspect-[16/9]");
  });
  it("detail skeleton uses the detail two-column grid, not the list card grid", () => {
    const html = renderToStaticMarkup(createElement(EventDetailSkeleton));
    expect(html).toContain("lg:grid-cols-[minmax(0,1fr)_340px]");
    expect(html).not.toContain("xl:grid-cols-4");
  });
});
