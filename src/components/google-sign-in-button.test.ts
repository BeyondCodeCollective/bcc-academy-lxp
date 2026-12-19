import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signInWithOAuth: vi.fn() } }) }));

import { GoogleSignInButton } from "./google-sign-in-button";

const render = (skin?: "bcc") => renderToStaticMarkup(createElement(GoogleSignInButton, { skin, onError: () => {} }));

describe("GoogleSignInButton", () => {
  it("renders the BCC look with the light border style", () => {
    const html = render("bcc");
    expect(html).toContain("Continue with Google");
    expect(html).toContain("border-ink");
    expect(html).not.toMatch(/BGC|Black Girls/);
  });

  it("renders the default (BGC host) look on the dark page", () => {
    const html = render();
    expect(html).toContain("Continue with Google");
    expect(html).toContain("bg-white text-black");
    expect(html).not.toMatch(/BCC|Beyond Code/);
  });
});
