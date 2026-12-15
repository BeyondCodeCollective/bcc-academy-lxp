import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/events-server", () => ({ DATE_TBC_LABEL: "Date to be announced" }));
import { UpcomingDates } from "./upcoming-dates";
import { isUpcoming } from "@/lib/events-upcoming";

const ev = (over: Record<string, unknown>) =>
  ({ id: "e1", slug: "sample-open-house", title: "Sample Open House", starts_at: "2027-01-09T16:00:00Z", ends_at: "2027-01-09T18:00:00Z", timezone: "America/New_York", location: "Sample Hall", join_url: null, dateTbc: false, ...over }) as never;

const render = (events: never[]) => renderToStaticMarkup(createElement(UpcomingDates, { events, ink: "#1a1a1a", accent: "#1D59FF", onAccent: "#fff" }));

describe("UpcomingDates", () => {
  it("lists each event with a Save a seat link to its own page", () => {
    const html = render([ev({}), ev({ id: "e2", slug: "second-session", title: "Second Session" })]);
    expect(html).toContain("Upcoming dates");
    expect(html).toContain('href="/events/sample-open-house"');
    expect(html).toContain('href="/events/second-session"');
    expect(html).toContain("Save a seat");
    expect(html).toContain("Sample Hall");
  });
  it("shows the TBC label instead of a date", () => {
    expect(render([ev({ dateTbc: true })])).toContain("Date to be announced");
  });
  it("renders nothing without events", () => {
    expect(render([])).toBe("");
  });
});

describe("isUpcoming", () => {
  const now = Date.parse("2027-01-10T00:00:00Z");
  it("drops past events, keeps future and TBC", () => {
    expect(isUpcoming({ starts_at: "2027-01-09T16:00:00Z", ends_at: "2027-01-09T18:00:00Z" }, false, now)).toBe(false);
    expect(isUpcoming({ starts_at: "2027-01-11T16:00:00Z", ends_at: null }, false, now)).toBe(true);
    expect(isUpcoming({ starts_at: "2020-01-01T00:00:00Z", ends_at: null }, true, now)).toBe(true);
  });
  it("keeps a multi-day event until its end", () => {
    expect(isUpcoming({ starts_at: "2027-01-08T16:00:00Z", ends_at: "2027-01-12T18:00:00Z" }, false, now)).toBe(true);
  });
});
