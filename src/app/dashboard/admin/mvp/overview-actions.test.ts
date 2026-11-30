import { beforeEach, describe, expect, it, vi } from "vitest";
import { refreshMvpOverview } from "./overview-actions";
import { getMvpDashboardData } from "@/lib/mvp/queries";

vi.mock("@/lib/mvp/queries", () => ({ getMvpDashboardData: vi.fn() }));

describe("overview snapshot refresh", () => {
  beforeEach(() => { vi.mocked(getMvpDashboardData).mockReset(); });
  it("requests authorized unfiltered data and returns only card aggregates", async () => {
    vi.mocked(getMvpDashboardData).mockResolvedValue({
      scopeLabel: "Your accessible programs", summary: { uniqueLearnersStarted: 0 },
      programs: [{ status: "active" }, { status: "unknown" }],
      staffReview: { coursesWithVerifiedFlags: 1 }, freshness: { fetchedAt: "2026-10-14T12:00:00Z" },
      checkInEvaluations: [{ learnerId: "private" }],
    } as unknown as Awaited<ReturnType<typeof getMvpDashboardData>>);
    const result = await refreshMvpOverview();
    expect(getMvpDashboardData).toHaveBeenLastCalledWith({});
    expect(getMvpDashboardData).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ portfolio: 2, active: 1, unknown: 1, flaggedCourses: 1 });
    expect(result).not.toHaveProperty("checkInEvaluations");
    expect(result).not.toHaveProperty("programs");
  });
  it("propagates authorization failures instead of returning cached data", async () => {
    vi.mocked(getMvpDashboardData).mockRejectedValue(new Error("MVP access is required."));
    await expect(refreshMvpOverview()).rejects.toThrow("MVP access is required");
  });
});

it("replaces old data flags with freshly recalculated results", async () => {
  vi.mocked(getMvpDashboardData).mockReset();
  const fixture = (count: number) => ({ scopeLabel: "Accessible programs", summary: {}, programs: [],
    freshness: { fetchedAt: "2026-11-27T12:00:00Z" }, kpiDataReview: { courseCount: count, courses: [] },
  }) as unknown as Awaited<ReturnType<typeof getMvpDashboardData>>;
  vi.mocked(getMvpDashboardData).mockResolvedValueOnce(fixture(1)).mockResolvedValueOnce(fixture(0));
  expect((await refreshMvpOverview()).review?.kpiDataReview?.courseCount).toBe(1);
  expect((await refreshMvpOverview()).review?.kpiDataReview?.courseCount).toBe(0);
});
it("loads each scope once and refreshes resolved and unresolved flags together", async () => {
  vi.mocked(getMvpDashboardData).mockReset();
  const filters = { programId: "p", courseSlug: "c", city: null, learnerStatus: "all" as const, startDate: null, endDate: null };
  const fixture = (ids: string[], value: number) => ({ scopeLabel: "Scope", appliedFilters: filters,
    summary: { uniqueLearnersStarted: value }, programs: [], freshness: { fetchedAt: "now" },
    kpiDataReview: { courseCount: ids.length, courses: ids.map(id => ({ id })) },
    checkInEvaluations: [{ learnerId: "private" }],
  }) as unknown as Awaited<ReturnType<typeof getMvpDashboardData>>;
  vi.mocked(getMvpDashboardData).mockResolvedValueOnce(fixture([], 100)).mockResolvedValueOnce(fixture(["resolved", "unresolved"], 3));
  const before = await refreshMvpOverview(filters);
  vi.mocked(getMvpDashboardData).mockClear();
  vi.mocked(getMvpDashboardData).mockResolvedValueOnce(fixture([], 101)).mockResolvedValueOnce(fixture(["unresolved"], 4));
  const after = await refreshMvpOverview(filters);
  expect(getMvpDashboardData).toHaveBeenCalledTimes(2);
  expect(getMvpDashboardData).toHaveBeenNthCalledWith(1, {});
  expect(getMvpDashboardData).toHaveBeenNthCalledWith(2, { programId: "p", courseSlug: "c", learnerStatus: "all" });
  expect(after.summary.uniqueLearnersStarted).toBe(101);
  expect(after.data.summary.uniqueLearnersStarted).toBe(4);
  expect(after.data.appliedFilters).toEqual(filters);
  expect(after.review.kpiDataReview?.courses.map(row => row.id)).toEqual(["unresolved"]);
  expect(JSON.stringify(after)).not.toContain("private");
  expect(before.review.kpiDataReview?.courseCount).toBe(2);
  vi.mocked(getMvpDashboardData).mockResolvedValueOnce(fixture([], 102)).mockRejectedValueOnce(new Error("Scope unavailable"));
  await expect(refreshMvpOverview(filters)).rejects.toThrow("Scope unavailable");
  expect(after.summary.uniqueLearnersStarted).toBe(101);
  expect(after.review.kpiDataReview?.courseCount).toBe(1);
});
