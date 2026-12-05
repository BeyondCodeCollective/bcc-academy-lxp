import { expect, it } from "vitest";
import { getMvpDeliveryReviewReason } from "./delivery-review";
const track = { slug: "catalyst-labs-nov19", name: "Lab", shortName: "Lab", startDate: "2026-11-19",
  totalWeeks: 1, sessionsPerWeek: 1, unitLabel: "Session", lastSessionDayOffset: 0,
  weekSummaries: [{ week: 1, date: "2026-11-19" }] };
const row = { week_number: 1, status: "upcoming", status_2: "upcoming", status_3: "upcoming", recording_url: "private-recording" };
const after = new Date("2026-12-05T02:00:00Z");
it("flags the November Lab without exposing its recording or changing delivery", () => {
  expect(getMvpDeliveryReviewReason(track, [row], after)).toContain("Session 1");
  expect(getMvpDeliveryReviewReason(track, [row], after)).toContain("authorized instructor/admin");
  expect(getMvpDeliveryReviewReason(track, [row], after)).not.toContain("private-recording");
  expect(row.status).toBe("upcoming");
});
it("waits until after the Eastern end day", () => {
  for (const at of ["2026-11-18T18:00:00Z", "2026-11-20T04:59:59Z"]) {
    expect(getMvpDeliveryReviewReason(track, [row], new Date(at))).toBeNull();
  }
  expect(getMvpDeliveryReviewReason(track, [row], new Date("2026-11-20T05:00:00Z"))).not.toBeNull();
});
it("clears confirmed delivery and ignores blank or unrelated recordings", () => {
  expect(getMvpDeliveryReviewReason(track, [{ ...row, status: "completed" }], after)).toBeNull();
  expect(getMvpDeliveryReviewReason(track, [{ ...row, recording_url: "  " }], after)).toBeNull();
  expect(getMvpDeliveryReviewReason(track, [{ ...row, week_number: 2 }], after)).toBeNull();
});
it("does not infer an end for missing, self-paced or incomplete schedules", () => {
  expect(getMvpDeliveryReviewReason(null, [row], after)).toBeNull();
  expect(getMvpDeliveryReviewReason({ ...track, selfPaced: true }, [row], after)).toBeNull();
  expect(getMvpDeliveryReviewReason({ ...track, totalWeeks: 2 }, [row], after)).toBeNull();
});
it("matches secondary recordings to their session and deduplicates conflicting rows", () => {
  const multi = { ...track, unitLabel: "Week", sessionsPerWeek: 3 };
  const second = { ...row, recording_url: "", recording_url_2: "private-second", status: "completed" };
  const reason = getMvpDeliveryReviewReason(multi, [second, second, { ...second, status_2: "completed" }], after)!;
  expect(reason).toContain("Week 1, session 2");
  expect(reason.match(/Week 1, session 2/g)).toHaveLength(1);
  expect(reason).not.toContain("session 3");
});
