import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "globals.css"), "utf8");
const block = css.slice(css.indexOf("BCC hosts: page and section titles are cobalt")).replace(/\/\*[\s\S]*?\*\//g, "");

describe("BGC titles", () => {
  it("are not touched by the BCC cobalt title rules", () => {
    expect(block).not.toMatch(/bgc/i);
    expect(block).not.toMatch(/^(h1|h2|h3|\.font-display|:root|body)\b/m);
  });
});
