import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { MvpSummary } from "@/lib/mvp/types";
import { OverviewActive } from "./overview-active";
const base: MvpSummary = { uniqueLearnersStarted: null, uniqueLearnersCompleted: null,
  programParticipationsStarted: null, programParticipationsCompleted: null, upcomingEnrollments: null };
it("shows Active coverage with explicit self-reported wording", () => {
  const html = renderToStaticMarkup(createElement(OverviewActive, { summary: { ...base,
    uniqueActiveLearners: null, activeCoverage: { value: 2, evaluated: 1, total: 2 } } }));
  expect(html).toContain("Active learners");
  expect(html).toContain(">2</dd>");
  expect(html).toContain("Partial total");
  expect(html).toContain("Evaluated 1 of 2 courses.");
  expect(html).toContain("self-reported, not measured video playback");
  expect(html).toContain("Unconfirmed offerings remain not evaluated");
});
it("shows pending scope as unavailable rather than zero", () => {
  const html = renderToStaticMarkup(createElement(OverviewActive, { summary: { ...base,
    uniqueActiveLearners: null, activeCoverage: { value: null, evaluated: 0, total: 1 } } }));
  expect(html).toContain("Not yet evaluated");
  expect(html).toContain(">Unavailable</dd>");
});
