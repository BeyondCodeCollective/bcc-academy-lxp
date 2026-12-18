import { describe, expect, it } from "vitest";
import { initials, oneLine, takeawaysFromHtml, withoutFirstList } from "./bcc-session";

describe("BCC session text helpers", () => {
  it("reads takeaways from the first list", () => {
    expect(takeawaysFromHtml("<p>Intro</p><ul><li>One &amp; two</li><li><b>Three</b></li></ul><ul><li>Later</li></ul>")).toEqual([
      "One & two",
      "Three",
    ]);
  });
  it("returns none when there is no list", () => {
    expect(takeawaysFromHtml("<p>Just text</p>")).toEqual([]);
    expect(takeawaysFromHtml(null)).toEqual([]);
  });
  it("shortens to the first sentence and never past the limit", () => {
    expect(oneLine("<p>Work with AI tools alongside a facilitator. Then more.</p><p>Second</p>")).toBe("Work with AI tools alongside a facilitator.");
    const long = oneLine(`<p>${"word ".repeat(60)}</p>`, 40);
    expect(long.length).toBeLessThanOrEqual(41);
    expect(long.endsWith("…")).toBe(true);
  });
  it("skips list text in the one-liner", () => {
    expect(oneLine("<ul><li>A</li></ul><p>Hello there.</p>")).toBe("Hello there.");
  });
  it("makes initials", () => {
    expect(initials("Jahiarra Mitchell")).toBe("JM");
    expect(initials("Cher")).toBe("C");
    expect(initials(undefined)).toBe("");
  });

  it("drops only the first list from the description", () => {
    expect(withoutFirstList("<p>Intro.</p><ul><li>A</li></ul><p>Tail</p>")).toBe("<p>Intro.</p><p>Tail</p>");
    expect(withoutFirstList(null)).toBe("");
  });
});
