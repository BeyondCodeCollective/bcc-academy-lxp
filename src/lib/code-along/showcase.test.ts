import { describe, expect, it } from "vitest";
import { realShowcaseApps, SHOWCASE_APPS } from "./showcase";

describe("realShowcaseApps", () => {
  it("drops placeholder slots", () => {
    expect(realShowcaseApps([{ name: "", blurb: "" }, { name: " ", blurb: "" }])).toEqual([]);
    expect(realShowcaseApps([{ name: "A", blurb: "b" }, { name: "", blurb: "" }])).toHaveLength(1);
  });
  it("shows nothing on prod while the list holds only placeholders", () => {
    expect(realShowcaseApps(SHOWCASE_APPS).every((a) => a.name.trim() !== "")).toBe(true);
  });
});
