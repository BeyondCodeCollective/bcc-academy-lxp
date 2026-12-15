import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BccSiteHeader } from "./bcc-site-header";

const html = () => renderToStaticMarkup(createElement(BccSiteHeader, { signedIn: false }));

describe("BccSiteHeader", () => {
  it("has no campaign tagline or donate bar", () => {
    expect(html()).not.toMatch(/coding your future/i);
    expect(html()).not.toMatch(/donate/i);
    expect(html()).not.toContain("bcc-hdr-utility");
  });
  it("keeps the nav and sign-in button", () => {
    expect(html()).toContain("Sign in");
    expect(html()).toContain("Events");
  });
});
