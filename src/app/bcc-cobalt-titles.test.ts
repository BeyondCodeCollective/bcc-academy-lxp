import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "globals.css"), "utf8");
const block = css.slice(css.indexOf("BCC hosts: page and section titles are cobalt"));

describe("BCC cobalt titles", () => {
  it("colors titles with the existing cobalt token, not a second hex", () => {
    expect(block).toContain("color: var(--bcc-cobalt)");
    expect(block).not.toMatch(/#0048ff|#1d59ff|rgb\(0 72 255\)/i);
  });
  it("only targets BCC scopes", () => {
    const selectors = block.match(/^\[data-[^{(]+/gm) ?? [];
    expect(selectors.length).toBeGreaterThan(0);
    for (const s of selectors) expect(s).toMatch(/^\[data-(events-skin="bcc"|bcc-flat|bcc-landing)\]/);
  });
  it("keeps titles on dark and lemon surfaces out of the rule", () => {
    for (const guard of ["text-white", ".stage-surface *", ".bcc-lp-band *", ".bg-black *"]) expect(block).toContain(guard);
  });
});
