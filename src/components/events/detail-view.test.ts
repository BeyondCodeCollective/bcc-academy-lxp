import { describe, expect, it, vi } from "vitest";

vi.mock("./bcc-font", () => ({ bccFontClass: "" }));
vi.mock("@/components/bcc/app-header", () => ({ BccAppHeader: () => null }));
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EventDetailView, type EventDetailData } from "./detail-view";

const base: EventDetailData = {
  skin: null, orgLabel: "Org", title: "Rock, Paper, Python!", coverUrl: null, month: "Dec", day: "12",
  when: "Saturday, December 12", where: null, isVirtual: false, description: "About it", organizer: null,
  categories: [], ageLabel: null, formatLabel: null, seat: { kind: "none" }, maxPerRegistration: 4,
  canceled: false, past: false, closed: false, calendar: null,
};

const render = (d: EventDetailData, form?: string) =>
  renderToStaticMarkup(createElement(EventDetailView, { d }, form ? createElement("form", { id: "the-form" }) : undefined));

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

describe("EventDetailView registration form", () => {
  it("bcc: form sits inline in the right column, with no second button or bottom section", () => {
    const html = render({ ...base, skin: "bcc" }, "form");
    const aside = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    expect(aside).toContain("the-form");
    expect(html.match(/the-form/g)).toHaveLength(1);
    expect(html).not.toContain("Register for this event");
    expect(html.slice(html.indexOf("</header>"))).not.toContain("aria-haspopup"); // the site header menus carry it
    expect(html.match(/id="register"/g)).toHaveLength(1);
    expect(html.indexOf("the-form")).toBeLessThan(html.indexOf("About this event"));
  });
  it("bcc: closed, full, past and canceled show no form", () => {
    for (const over of [{ closed: true }, { seat: { kind: "full" as const } }, { past: true }, { canceled: true }]) {
      const html = render({ ...base, skin: "bcc", ...over }, "form");
      expect(html).not.toContain("the-form");
      expect(html).not.toContain('id="register"');
    }
  });
  it("other skins keep the button that jumps to the form below", () => {
    const html = render({ ...base, skin: "bgc" }, "form");
    expect(html).toContain('href="#register"');
    expect(html.match(/Register for this event/g)).toHaveLength(1);
    expect(html.indexOf("the-form")).toBeGreaterThan(html.indexOf("About this event"));
  });
  it("off-site registration links out", () => {
    const html = render({ ...base, skin: "bcc", externalRegisterUrl: "https://example.org/r" });
    expect(html).toContain('href="https://example.org/r"');
  });
  it("bcc: hybrid shows the address and says it is also online, without any link", () => {
    const html = render({ ...base, skin: "bcc", where: "12 Main St, Detroit", alsoOnline: true, formatLabel: "Hybrid" });
    expect(html).toContain("12 Main St, Detroit");
    expect(html).toContain("Also online");
    expect(html).not.toMatch(/zoom\.us|https?:\/\/[^"]*join/i);
  });
  it("bcc: waitlist and full explain themselves; closed says so and shows no form", () => {
    expect(render({ ...base, skin: "bcc", seat: { kind: "waitlist" } }, "form")).toContain("Join the waitlist");
    expect(render({ ...base, skin: "bcc", seat: { kind: "full" } }, "form")).toContain("This event is full.");
    const closed = render({ ...base, skin: "bcc", closed: true }, "form");
    expect(closed).toContain("Registration for this event is closed.");
    expect(closed).not.toContain("the-form");
  });
  it("bcc: a registered visitor sees their panel in place of the form", () => {
    const html = renderToStaticMarkup(createElement(EventDetailView, { d: { ...base, skin: "bcc" }, registered: createElement("p", { id: "mine" }) }, createElement("form", { id: "the-form" })));
    expect(html).toContain('id="mine"');
    expect(html).not.toContain("the-form");
  });
  it("bcc: more than one person per registration is stated on the ticket row", () => {
    expect(render({ ...base, skin: "bcc", maxPerRegistration: 3 })).toContain("Up to 3 people per registration.");
    expect(render({ ...base, skin: "bcc", maxPerRegistration: 1 })).toContain("One spot, in your name.");
  });
});
