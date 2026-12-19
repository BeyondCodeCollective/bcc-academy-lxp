import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MvpOverview } from "./mvp-components/mvp-overview";
import type { MvpDashboardData } from "@/lib/mvp/types";
import { buildMvpOverviewSnapshot } from "@/lib/mvp/overview-snapshot";
vi.mock("./overview-actions", () => ({ refreshMvpOverview: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// Backend definitions remain available without becoming dashboard body copy.
const data: MvpDashboardData = {
  scopeLabel: "Organization overview", programs: [], commitments: [],
  appliedFilters: { programId: null, courseSlug: null, city: null, learnerStatus: "all", startDate: null, endDate: null },
  filterOptions: { programs: [], courses: [], cities: [] },
  summary: { uniqueLearnersStarted: null, uniqueLearnersCompleted: 0, programParticipationsStarted: null,
    programParticipationsCompleted: 0, upcomingEnrollments: null },
  freshness: { fetchedAt: "2026-10-08T23:00:00Z", sourceUpdatedAt: null, lastValidatedAt: null, lastValidatedBy: null },
  metricDefinitions: [{ key: "uniqueLearnersStarted", label: "Started", denominator: null,
    definition: "Internal metric explanation", unavailableReason: "Internal unavailable explanation" }],
};

describe("Impact page", () => {
  const render = (value: MvpDashboardData = data) =>
    renderToStaticMarkup(createElement(MvpOverview, { data: value, initialSnapshot: buildMvpOverviewSnapshot(value) }));
  it("has one header, one H1, one export control and a quiet refresh", () => {
    const filtered = { ...data, scopeLabel: "Catalyst", summary: { ...data.summary, uniqueLearnersStarted: 7 } };
    const html = renderToStaticMarkup(createElement(MvpOverview, { data: filtered,
      initialSnapshot: buildMvpOverviewSnapshot({ ...data, summary: { ...data.summary, uniqueLearnersStarted: 1234 } }) }));
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain(">Program results</h1>");
    expect(html).toContain("Organization overview");
    expect(html).toContain("Last refreshed");
    expect(html.match(/Refresh now/g)).toHaveLength(1);
    expect(html.match(/>Export<\/button>/g)).toHaveLength(1);
    expect(html).toContain("1,234");
  });
  it("uses design tokens for buttons and never a raw hex fill", () => {
    const html = render();
    expect(html).not.toMatch(/#E5F701/i);
    expect(html).not.toMatch(/bg-\[#/);
    expect(html).not.toContain("yellow");
    expect(html).not.toContain("amber");
  });
  it("puts the key numbers before the table and the demographics after it", () => {
    const html = render();
    const order = ["Key numbers", 'aria-label="Program performance"', "Who we serve</h2>"].map(text => html.indexOf(text));
    order.forEach(position => expect(position).toBeGreaterThan(-1));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain("Participation &amp; learner outcomes");
  });
  it("keeps survey outcomes and participants inside collapsed sections", () => {
    const html = render();
    expect(html).toContain("Survey outcomes by program");
    expect(html).toContain("Participant activity");
    expect(html).not.toMatch(/<details[^>]*open[^>]*>\s*<summary[^>]*>[^<]*(Survey|Participant)/);
  });
  it("writes the partial-total caveat once, not on every tile", () => {
    const partial = { ...data, summary: { ...data.summary, coverage: {
      uniqueLearnersStarted: { value: 5, evaluated: 1, total: 2 }, programParticipationsStarted: { value: 5, evaluated: 1, total: 2 },
      uniqueLearnersCompleted: { value: 0, evaluated: 2, total: 2 }, programParticipationsCompleted: { value: 0, evaluated: 2, total: 2 },
      upcomingEnrollments: { value: 1, evaluated: 2, total: 2 } } } } as MvpDashboardData;
    const html = render(partial);
    expect(html.match(/Partial total/g)).toHaveLength(1);
    expect(html).toContain("1 of 2 courses");
  });
  it("renders supported labels and unavailable states, not demo claims", () => {
    const html = render();
    for (const label of ["Unavailable", "Who we serve", "Reported learner locations", "household income", "Filters"]) expect(html).toContain(label);
    for (const label of ["1,248", "salary", "Age at first start", "Funder", "Commitment status", "Layout preview"]) expect(html).not.toContain(label);
    expect(html).toContain("Demographic summaries unavailable");
    expect(html).toContain("Location summary unavailable");
  });
});
