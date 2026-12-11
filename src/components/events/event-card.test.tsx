import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EventCard } from "./event-card";
import type { EventCardData } from "./types";

const base: EventCardData = {
  key: "a", href: "/events/a/register", title: "Rock, Paper, Python!", coverUrl: "https://x.public.blob.vercel-storage.com/a.webp",
  month: "Dec", day: "12", weekday: "Sat", blurb: null, when: "Saturday, December 12", where: null, formatLabel: "Virtual", categories: ["Technical Workshop"],
  ageLabel: "Ages 13-18", organizer: null, seat: { kind: "none" }, canceled: false, past: false,
};

describe("EventCard cover", () => {
  it("BGC uses a 2:1 frame so the ~2:1 Hivebrite banners are not cropped", () => {
    const html = renderToStaticMarkup(<EventCard e={base} orgLabel="Black Girls Code" bgc />);
    expect(html).toContain("aspect-[2/1]");
    expect(html).toContain("object-cover");
  });
  it("other brands keep the 16:9 frame", () => {
    expect(renderToStaticMarkup(<EventCard e={base} orgLabel="BCC" />)).toContain("aspect-[16/9]");
  });
  it("a missing cover renders the branded fallback, not an empty box", () => {
    const html = renderToStaticMarkup(<EventCard e={{ ...base, coverUrl: null }} orgLabel="Black Girls Code" bgc />);
    expect(html).not.toContain("<img src=\"null");
    expect(html).toContain("Black Girls Code");
  });
});
