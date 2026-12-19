import { describe, expect, it } from "vitest";
import { descriptionToText, isRichDescription, sanitizeDescriptionHtml } from "./rich-description";
import { formatEventWhen, isDateOnlyEvent } from "./events";

describe("sanitizeDescriptionHtml", () => {
  it("keeps the allowed subset and drops attributes", () => {
    expect(sanitizeDescriptionHtml('<p class="x" dir="ltr">Hi <b>there</b> <i>you</i></p>')).toBe("<p>Hi <strong>there</strong> <em>you</em></p>");
  });
  it("unwraps divs without nesting paragraphs and drops empty blocks", () => {
    expect(sanitizeDescriptionHtml('<div class="w"><p>One</p><p>&nbsp;</p><div>Two</div></div>')).toBe("<p>One</p><p>Two</p>");
  });
  it("keeps https and mailto links, drops javascript and data links", () => {
    expect(sanitizeDescriptionHtml('<a href="https://a.org/x?y=1&amp;z=2" onclick="x()">go</a>')).toBe('<a href="https://a.org/x?y=1&amp;z=2">go</a>');
    expect(sanitizeDescriptionHtml('<a href="javascript:alert(1)">bad</a>')).toBe("bad");
    expect(sanitizeDescriptionHtml('<a href="data:text/html,x">bad</a>')).toBe("bad");
  });
  it("removes scripts, styles, event handlers, and escapes stray angle brackets", () => {
    expect(sanitizeDescriptionHtml('<script>alert(1)</script><p onmouseover="x()">a < b</p><img src=x onerror=y>')).toBe("<p>a &lt; b</p>");
  });
  it("closes unbalanced tags and keeps lists", () => {
    expect(sanitizeDescriptionHtml("<ul><li>a<li>b</ul><strong>open")).toBe("<ul><li>a</li><li>b</li></ul><strong>open</strong>");
  });
  it("is idempotent", () => {
    const once = sanitizeDescriptionHtml('<p>Tom &amp; Jerry <a href="https://x.org">x</a></p><ol><li>1</li></ol>');
    expect(sanitizeDescriptionHtml(once)).toBe(once);
  });
});

describe("description helpers", () => {
  it("detects markup vs plain text", () => {
    expect(isRichDescription("<p>x</p>")).toBe(true);
    expect(isRichDescription("Agenda\n9:00 Arrive")).toBe(false);
  });
  it("turns markup into readable text with line breaks", () => {
    expect(descriptionToText("<p>A &amp; B</p><p>C&#39;s</p>")).toBe("A & B\nC's");
  });
});

describe("formatEventWhen", () => {
  it("shows both dates and zones for a multi-day event across DST", () => {
    expect(formatEventWhen("2026-10-14T22:00:00Z", "2026-11-05T01:00:00Z", "America/New_York")).toBe(
      "Wednesday, October 14 · 6:00 PM EDT – November 4 · 8:00 PM EST",
    );
  });
  it("keeps the single-day format", () => {
    expect(formatEventWhen("2026-12-12T18:00:00Z", "2026-12-12T20:00:00Z", "America/Los_Angeles")).toBe("Saturday, December 12 · 10:00 AM – 12:00 PM PST");
  });
  it("shows a date range, never 12:00 AM, for a month-long midnight event", () => {
    expect(formatEventWhen("2027-01-01T05:00:00+00:00", "2027-02-01T05:00:00+00:00", "America/New_York")).toBe("Jan 1 to Feb 1");
  });
  it("shows Week of for a seven-day midnight event", () => {
    expect(formatEventWhen("2027-01-18T05:00:00+00:00", "2027-01-25T05:00:00+00:00", "America/New_York")).toBe("Week of Jan 18");
  });
  it("keeps the time for a midnight start that ends the same day", () => {
    expect(formatEventWhen("2027-01-18T05:00:00Z", "2027-01-18T07:00:00Z", "America/New_York")).toContain("12:00 AM");
  });
  it("keeps the time for a multi-day event that does not start at midnight", () => {
    expect(isDateOnlyEvent("2027-01-12T23:00:00Z", "2027-01-14T23:00:00Z", "America/New_York")).toBe(false);
  });
});
