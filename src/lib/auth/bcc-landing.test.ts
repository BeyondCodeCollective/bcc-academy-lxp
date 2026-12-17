import { describe, expect, it } from "vitest";
import { bccDefaultLanding } from "./bcc-landing";

describe("bccDefaultLanding", () => {
  it("is the events list until the Library launches", () => {
    expect(bccDefaultLanding({})).toBe("/events");
  });
  it("is the Library once launched", () => {
    expect(bccDefaultLanding({ LIBRARY_LAUNCHED: "true" })).toBe("/library");
  });
});
