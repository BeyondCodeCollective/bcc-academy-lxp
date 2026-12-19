import { describe, expect, it } from "vitest";
import { libraryPathExists, parsePartParam, partHref } from "./part-url";

const series = { slug: "code-along-music", videos: [{ id: "a", slug: "eBKPc2M7Zwo" }, { id: "b", slug: "second" }, { id: "c", slug: "third" }] } as never;

describe("part urls", () => {
  it("numbers parts by position in the series", () => {
    expect(partHref(series, { id: "a", slug: "eBKPc2M7Zwo" })).toBe("/library/code-along-music/part-1");
    expect(partHref(series, { id: "c", slug: "third" })).toBe("/library/code-along-music/part-3");
  });
  it("parses part-n back to a zero-based index", () => {
    expect(parsePartParam("part-1")).toBe(0);
    expect(parsePartParam("part-12")).toBe(11);
  });
  it("leaves old slugs and malformed parts to the redirect/404 path", () => {
    for (const p of ["eBKPc2M7Zwo", "part-0", "part-01", "part-", "part-1x", "Part-1"]) expect(parsePartParam(p)).toBeNull();
  });
});


describe("libraryPathExists", () => {
  const lib = [{ slug: "code-along-music", videos: [{ slug: "a1" }, { slug: "b2" }] }];
  it("accepts the index, a series, real parts and old video slugs", () => {
    for (const p of ["/library", "/library/code-along-music", "/library/code-along-music/part-2", "/library/code-along-music/b2"]) expect(libraryPathExists(p, lib)).toBe(true);
  });
  it("rejects unknown series, parts past the end and extra segments", () => {
    for (const p of ["/library/code-along", "/library/code-along-music/part-3", "/library/code-along-music/part-0", "/library/code-along-music/nope", "/library/code-along-music/part-1/x"]) expect(libraryPathExists(p, lib)).toBe(false);
  });
});
