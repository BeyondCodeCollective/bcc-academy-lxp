import { describe, expect, it } from "vitest";
import { eventCtaLabel, isListCta } from "./events";

describe("eventCtaLabel", () => {
  it("uses the label with or without an outside link", () => {
    expect(eventCtaLabel({ cta_label: "Join the waitlist", cta_url: null })).toBe("Join the waitlist");
    expect(eventCtaLabel({ cta_label: "Apply", cta_url: "https://example.org" })).toBe("Apply");
  });
  it("falls back to Learn more only when there is a link, else null", () => {
    expect(eventCtaLabel({ cta_label: null, cta_url: "https://example.org" })).toBe("Learn more");
    expect(eventCtaLabel({ cta_label: "  ", cta_url: null })).toBeNull();
    expect(eventCtaLabel({})).toBeNull();
  });
});

describe("isListCta", () => {
  it("is true for waitlist and interest labels", () => {
    for (const l of ["Join the waitlist", "Express interest", "Notify me", "Join the list"]) expect(isListCta(l)).toBe(true);
  });
  it("is false for seat labels and nothing", () => {
    for (const l of ["Save my free seat", "Register", "", null, undefined]) expect(isListCta(l)).toBe(false);
  });
});
