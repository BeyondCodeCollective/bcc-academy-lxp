import { describe, expect, it } from "vitest";
import { resolveUtcDayRange } from "./period";
import {
  bucketFlows,
  buildFlowRows,
  flowDatesFor,
  platformTrendsFromDaily,
  type FlowEvents,
} from "./platform-trends";

const NOW = new Date("2026-12-13T08:00:00Z");
const learners = new Set(["a", "b", "c"]);
const isLearner = (id: string) => learners.has(id);
const ev = (id: string, at: string) => ({ id, at });

// Each learner acts on one distinct day, so the daily sum of active equals the true distinct count.
const events: FlowEvents = {
  videos: [ev("a", "2026-12-12T10:00:00Z"), ev("a", "2026-12-12T11:00:00Z"), ev("b", "2026-12-10T10:00:00Z"), ev("x", "2026-12-12T10:00:00Z")],
  attend: [ev("c", "2026-12-08T10:00:00Z"), ev("a", "2026-12-03T10:00:00Z")],
  submits: [ev("b", "2026-12-01T10:00:00Z")],
  enrolls: [ev("c", "2026-12-11T10:00:00Z"), ev("a", "2026-11-30T10:00:00Z")],
  completions: [ev("b", "2026-12-09T10:00:00Z")],
};

describe("platform trends parity", () => {
  it("rollup equals live for every count, and for active when each learner acts on one day", () => {
    const { current, previous } = resolveUtcDayRange("7d", NOW);
    const live = bucketFlows(events, isLearner, current, previous);
    const dates = [...flowDatesFor(previous), ...flowDatesFor(current)];
    const rows = buildFlowRows(events, isLearner, learners.size, dates);
    const rolled = platformTrendsFromDaily(rows, current, previous)!;
    expect(rolled.current).toEqual(live.current);
    expect(rolled.previous).toEqual(live.previous);
  });

  it("never reports fewer active learners than live, and caps at the learner count", () => {
    const { current, previous } = resolveUtcDayRange("7d", NOW);
    const busy: FlowEvents = { ...events, videos: [ev("a", "2026-12-12T10:00:00Z"), ev("a", "2026-12-11T10:00:00Z"), ev("a", "2026-12-10T10:00:00Z")], attend: [], submits: [] };
    const live = bucketFlows(busy, isLearner, current, previous);
    const rows = buildFlowRows(busy, isLearner, learners.size, [...flowDatesFor(previous), ...flowDatesFor(current)]);
    const rolled = platformTrendsFromDaily(rows, current, previous)!;
    expect(rolled.current.active).toBeGreaterThanOrEqual(live.current.active);
    expect(rolled.current.active).toBeLessThanOrEqual(learners.size);
  });

  it("returns null when any day of either window is missing", () => {
    const { current, previous } = resolveUtcDayRange("7d", NOW);
    const rows = buildFlowRows(events, isLearner, 3, flowDatesFor(current));
    expect(platformTrendsFromDaily(rows, current, previous)).toBeNull();
  });

  it("ignores non-learners", () => {
    const { current, previous } = resolveUtcDayRange("7d", NOW);
    expect(bucketFlows(events, isLearner, current, previous).current.lessons).toBe(3);
  });
});
