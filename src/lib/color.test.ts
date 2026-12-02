import { describe, expect, it } from "vitest";
import { contrastRatio, readableTextOn } from "./color";

describe("readableTextOn", () => {
  it("puts black text on light accents", () => {
    expect(readableTextOn("#FF9200")).toBe("#000000"); // BGC Essential Orange
    expect(readableTextOn("#FFEF00")).toBe("#000000");
  });

  it("keeps white text on dark accents", () => {
    expect(readableTextOn("#1D59FF")).toBe("#ffffff");
    expect(readableTextOn("#000000")).toBe("#ffffff");
  });

  it("falls back to white on malformed input", () => {
    expect(readableTextOn("orange")).toBe("#ffffff");
  });
});

describe("contrastRatio", () => {
  it("spans 1 to 21", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrastRatio("#777777", "#777777")).toBe(1);
  });
});
