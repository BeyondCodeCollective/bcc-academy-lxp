import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/events/spring-mixer" }));

import { BccSiteHeader } from "./bcc-site-header";
import { BccMobileMenu } from "./bcc-mobile-menu";
import { LEARN_LIVE } from "@/lib/bcc-site-nav";

describe("BccSiteHeader", () => {
  const html = renderToStaticMarkup(<BccSiteHeader signedIn={false} current="events" />);
  it("has one language link in the top bar, named in its own language", () => {
    expect(html).toContain('lang="es"');
    expect(html).toContain('aria-label="Ver este sitio en español"');
    expect(html).toContain(">Español<");
    expect(html).not.toContain("EN</a>");
    expect(html.match(/bcc-hdr-utilang/g)).toHaveLength(1);
  });
  it("keeps only Sign in and Sign up in the main header actions", () => {
    const actions = html.slice(html.indexOf("bcc-hdr-actions"));
    expect(actions).not.toContain(">Español<");
    expect(actions).toContain("Sign in");
    expect(actions).toContain("Sign up");
  });
  it("sends the logo to the main site in the same tab", () => {
    const logo = html.match(/<a [^>]*class="bcc-hdr-logo"[^>]*>/)?.[0] ?? "";
    expect(logo).toContain('href="https://www.wearebcc.org/"');
    expect(logo).not.toContain("target=");
  });
  it("underlines Learn on event pages", () => {
    expect(html).toMatch(/aria-current="page"[^>]*class="bcc-hdr-link"[^>]*>Learn/);
  });
  it("puts the language link at the bottom of the phone menu", () => {
    const menu = renderToStaticMarkup(<BccMobileMenu />);
    expect(menu.lastIndexOf("bcc-mm-lang")).toBeGreaterThan(menu.lastIndexOf("</nav>"));
  });
  it("LEARN_LIVE is the Learn page's Live section", () => {
    expect(LEARN_LIVE).toBe("/#live");
  });
});
