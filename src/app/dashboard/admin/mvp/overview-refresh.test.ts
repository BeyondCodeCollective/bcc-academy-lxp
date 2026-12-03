import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import type { MvpDashboardData } from "@/lib/mvp/types";
import { buildMvpOverviewSnapshot } from "@/lib/mvp/overview-snapshot";
const harness = vi.hoisted(() => ({ states: [] as unknown[], index: 0, pending: Promise.resolve(), refresh: vi.fn(), routerRefresh: vi.fn() }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = harness.index++;
    if (!(index in harness.states)) harness.states[index] = initial;
    return [harness.states[index], (value: unknown) => { harness.states[index] = value; }];
  },
  useTransition: () => [false, (action: () => Promise<void>) => { harness.pending = action(); }],
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: harness.routerRefresh }) }));
vi.mock("./overview-actions", () => ({ refreshMvpOverview: harness.refresh }));
import { MvpOverview } from "./mvp-components/mvp-overview";
import { OverviewStaffReview } from "./mvp-components/overview-staff-review";
import { OverviewStat } from "./mvp-components/overview-stat";
function nodes(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as ReactElement<Record<string, unknown>>;
  return [element, ...nodes(element.props.children as ReactNode)];
}
const data = { appliedFilters: { programId: "p", courseSlug: null, city: null, learnerStatus: "all", startDate: null, endDate: null },
  programs: [], metricDefinitions: [], filterOptions: { programs: [], courses: [], cities: [] }, summary: { uniqueLearnersStarted: 5 },
  freshness: { fetchedAt: "2026-11-30" }, kpiDataReview: { courseCount: 2, courses: [] },
} as unknown as MvpDashboardData;
function render(source = data) {
  harness.index = 0;
  return nodes(MvpOverview({ data: source, initialSnapshot: buildMvpOverviewSnapshot(source) }));
}
async function clickRefresh() {
  const button = render().find(node => node.type === "button" && node.props.children === "Refresh now")!;
  (button.props.onClick as () => void)();
  await harness.pending;
}
beforeEach(() => { vi.clearAllMocks(); harness.states = []; harness.index = 0; });
it("keeps prior totals and review flags after failure, then replaces both on success without router reload", async () => {
  harness.refresh.mockRejectedValueOnce(new Error("Filtered load failed"));
  await clickRefresh();
  let tree = render();
  expect(tree.find(node => node.type === OverviewStat && node.props.label === "Unique learners started")?.props.value).toBe(5);
  expect(tree.find(node => node.type === OverviewStaffReview)?.props.kpiDataReview).toBe(data.kpiDataReview);
  expect(tree.some(node => node.props.role === "alert")).toBe(true);
  const fresh = { ...data, kpiDataReview: { courseCount: 1, courses: [] } };
  harness.refresh.mockResolvedValueOnce({ ...buildMvpOverviewSnapshot({ ...data, summary: { ...data.summary, uniqueLearnersStarted: 10 } }),
    data: fresh, review: { kpiDataReview: fresh.kpiDataReview } });
  await clickRefresh();
  tree = render();
  expect(harness.refresh).toHaveBeenLastCalledWith(data.appliedFilters);
  expect(tree.find(node => node.type === OverviewStat && node.props.label === "Unique learners started")?.props.value).toBe(10);
  expect(tree.find(node => node.type === OverviewStaffReview)?.props.kpiDataReview).toBe(fresh.kpiDataReview);
  expect(harness.routerRefresh).not.toHaveBeenCalled();
  const navigated = render({ ...data, appliedFilters: { ...data.appliedFilters, programId: "other" } });
  expect(navigated.find(node => node.type === OverviewStaffReview)?.props.kpiDataReview).toBe(data.kpiDataReview);
});
