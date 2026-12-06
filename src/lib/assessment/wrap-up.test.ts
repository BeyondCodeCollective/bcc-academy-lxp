import { describe, expect, it } from "vitest";
import { wrapUpItems, wrapUpRemaining } from "./wrap-up";

describe("wrapUpItems", () => {
  it("is just the certificate when there is no baseline to compare with", () => {
    const items = wrapUpItems("abc", "none");
    expect(items.map((i) => i.key)).toEqual(["certificate"]);
    expect(wrapUpRemaining(items)).toBe(0);
  });
  it("counts the check-in as one thing left while pending", () => {
    const items = wrapUpItems("abc", "pending");
    expect(items.map((i) => i.key)).toEqual(["certificate", "check-in"]);
    expect(wrapUpRemaining(items)).toBe(1);
  });
  it("checks the check-in off once answered", () => {
    expect(wrapUpRemaining(wrapUpItems("abc", "done"))).toBe(0);
  });
  it("links the certificate by id", () => {
    expect(wrapUpItems("abc", "none")[0].href).toBe("/certificate/abc");
  });
});
