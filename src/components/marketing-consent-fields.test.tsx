import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EMPTY_MARKETING_CONSENT, MarketingConsentFields, marketingPayload } from "./marketing-consent-fields";

const render = (value = EMPTY_MARKETING_CONSENT, org: "bcc" | "bgc" = "bcc", adult = false) =>
  renderToStaticMarkup(createElement(MarketingConsentFields, { org, value, onChange: () => {}, adult }));

const yearsAgo = (n: number) => `${new Date().getUTCFullYear() - n}-01-01`;

describe("MarketingConsentFields", () => {
  it("starts unticked, with no age or guardian question", () => {
    const html = render();
    expect(html).toContain("Send me news and opportunities from Beyond Code Collective");
    expect(html).not.toMatch(/checked/);
    expect(html).not.toContain("Date of birth");
    expect(html).not.toContain("parent or guardian");
    expect(EMPTY_MARKETING_CONSENT).toEqual({ consent: false, guardian: false, dateOfBirth: "" });
  });

  it("is brand-correct and never names the other brand", () => {
    const bgc = render(EMPTY_MARKETING_CONSENT, "bgc");
    expect(bgc).toContain("Black Girls Code");
    expect(bgc).not.toMatch(/Beyond Code/);
    expect(render()).not.toMatch(/Black Girls/);
  });

  it("asks for a date of birth only after the box is ticked", () => {
    expect(render({ ...EMPTY_MARKETING_CONSENT, consent: true })).toContain("Date of birth");
  });

  it("shows the guardian checkbox only for an under-18 date of birth with the box ticked", () => {
    const minor = render({ consent: true, guardian: false, dateOfBirth: yearsAgo(15) });
    expect(minor).toContain("I am a parent or guardian and agree");
    expect(render({ consent: true, guardian: false, dateOfBirth: yearsAgo(30) })).not.toContain("parent or guardian");
    expect(render({ consent: false, guardian: false, dateOfBirth: yearsAgo(15) })).not.toContain("parent or guardian");
  });

  it("skips the age question for a form that only takes adults", () => {
    const html = render({ ...EMPTY_MARKETING_CONSENT, consent: true }, "bgc", true);
    expect(html).not.toContain("Date of birth");
  });
});

describe("marketingPayload", () => {
  it("sends no guardian consent for an adult, even if the guardian box was ticked earlier", () => {
    expect(marketingPayload({ consent: true, guardian: true, dateOfBirth: yearsAgo(30) }, "x").guardian).toBe(false);
  });
  it("keeps guardian consent for an under-18 date of birth", () => {
    expect(marketingPayload({ consent: true, guardian: true, dateOfBirth: yearsAgo(15) }, "x").guardian).toBe(true);
  });
  it("never claims consent that was not ticked", () => {
    expect(marketingPayload(EMPTY_MARKETING_CONSENT, "x").consent).toBe(false);
  });
});
