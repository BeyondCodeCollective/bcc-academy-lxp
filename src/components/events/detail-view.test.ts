import { describe, expect, it, vi } from "vitest";

vi.mock("./bcc-font", () => ({ bccFontClass: "" }));
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EventDetailView, type EventDetailData } from "./detail-view";

const base: EventDetailData = {
  skin: null, orgLabel: "Org", title: "Rock, Paper, Python!", coverUrl: null, month: "Dec", day: "12",
  when: "Saturday, December 12", where: null, isVirtual: false, description: "About it", organizer: null,
  categories: [], ageLabel: null, formatLabel: null, seat: { kind: "none" }, maxPerRegistration: 4,
  canceled: false, past: false, closed: false, calendar: null,
};

const render = (d: EventDetailData) => renderToStaticMarkup(createElement(EventDetailView, { d }));

describe("EventDetailView per brand", () => {
  it("BGC: BGC skin, no BCC chrome or details link", () => {
    const html = render({ ...base, skin: "bgc", entry: { signedIn: false } });
    expect(html).toContain('data-events-skin="bgc"');
    expect(html).not.toMatch(/Beyond Code Collective/i);
    expect(html).not.toContain("Full program details");
  });
  it("BCC: BCC skin, details link to the landing page, no BGC mention", () => {
    const html = render({ ...base, skin: "bcc", programDetailsHref: "/bcc/py" });
    expect(html).toContain('data-events-skin="bcc"');
    expect(html).toContain('href="/bcc/py"');
    expect(html).not.toMatch(/Black Girls Code|BGC/i);
  });
  it("BCC without a landing page shows no details link", () => {
    expect(render({ ...base, skin: "bcc" })).not.toContain("Full program details");
  });
  it("past events use the same layout on both brands", () => {
    for (const skin of ["bgc", "bcc"]) expect(render({ ...base, skin, past: true })).toContain("This event has ended.");
  });
});
