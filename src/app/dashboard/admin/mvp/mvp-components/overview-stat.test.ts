import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OverviewStat, hasPartialTotal } from "./overview-stat";
const render = (value: number | null, observed: number | null, evaluated: number, total: number) =>
  renderToStaticMarkup(createElement(OverviewStat, { label: "Learners started", value, coverage: { value: observed, evaluated, total } }));
it("shows a partial count with a short course chip and no per-tile caveat", () => {
  const html = render(null, 12, 2, 3);
  expect(html).toContain(">12</dd>"); expect(html).toContain("2 of 3 courses");
  expect(html).not.toContain("Partial total");
});
it("distinguishes a supported zero from entirely unavailable results", () => {
  expect(render(null, 0, 1, 2)).toContain(">0</dd>");
  const html = render(null, null, 0, 2);
  expect(html).toContain(">Unavailable</dd>"); expect(html).toContain("0 of 2 courses");
});
it("shows complete counts without a partial chip", () => {
  const html = render(12, 12, 3, 3);
  expect(html).toContain(">12</dd>"); expect(html).toContain("3 courses");
  expect(html).not.toContain(" of 3");
  expect(render(0, 0, 0, 0)).not.toContain("courses");
});
it("flags a partial total once for the whole grid", () => {
  expect(hasPartialTotal([{ coverage: { value: 1, evaluated: 3, total: 3 } }])).toBe(false);
  expect(hasPartialTotal([{ coverage: { value: 1, evaluated: 3, total: 3 } }, { coverage: { value: 1, evaluated: 2, total: 3 } }])).toBe(true);
  expect(hasPartialTotal([{}])).toBe(false);
});
