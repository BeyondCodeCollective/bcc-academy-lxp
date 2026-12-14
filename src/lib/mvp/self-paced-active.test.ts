import { describe, expect, it } from "vitest";
import { countMvpSelfPacedLearners, evaluateMvpSelfPacedActivity, type MvpSelfPacedActivity } from "./self-paced-active";

const scope = { programId: "p", courseSlug: "c", learnerId: "u" };
const at = "2026-12-01T12:00:00Z";
const base = { ...scope, asOf: new Date("2026-12-03T12:00:00Z"), evidenceComplete: true };
const evaluate = (activities: MvpSelfPacedActivity[], evidenceComplete = true) =>
  evaluateMvpSelfPacedActivity({ ...base, activities, evidenceComplete });
const activity = (kind: string): MvpSelfPacedActivity => ({ ...scope, kind, submittedAt: at, markedWatchedAt: at });

describe("self-paced started-content evidence", () => {
  it.each(["video", "submission", "reflection"])("accepts %s independently", kind => {
    expect(evaluate([activity(kind)])).toEqual({ active: true, unavailableReason: null });
  });
  it.each(["resource_open", "login", "enrollment", "attendance", "unknown"])("excludes %s even with a timestamp", kind => {
    expect(evaluate([activity(kind)]).active).toBe(false);
  });
  it.each(["submission", "reflection"])("excludes a %s draft", kind => {
    expect(evaluate([{ ...activity(kind), submittedAt: null }]).active).toBe(false);
  });
  it("requires the watched acknowledgment for video evidence", () => {
    expect(evaluate([{ ...activity("video"), markedWatchedAt: null }]).active).toBe(false);
  });
  it("distinguishes a complete empty read from unavailable evidence", () => {
    expect(evaluate([]).active).toBe(false);
    expect(evaluate([], false).active).toBeNull();
  });
  it.each(["programId", "courseSlug", "learnerId"] as const)("rejects another %s's evidence", key => {
    expect(evaluate([{ ...activity("submission"), [key]: "other" }]).active).toBe(false);
  });
  it("duplicates do not alter the learner result", () => {
    expect(evaluate([activity("video"), activity("video"), activity("reflection")])).toEqual(evaluate([activity("video")]));
  });
  it.each([undefined, "", "bad", "2027-01-01T00:00:00Z", "2026-12-01T12:00:00"])("does not infer inactivity from invalid evidence %s", submittedAt => {
    expect(evaluate([{ ...activity("submission"), submittedAt }]).active).toBeNull();
  });
  it("accepts offset timestamps and the exact evaluation boundary", () => {
    expect(evaluate([{ ...activity("reflection"), submittedAt: "2026-12-03T07:00:00-05:00" }]).active).toBe(true);
  });
  it("valid positive evidence suffices despite incomplete or malformed other evidence", () => {
    expect(evaluate([{ ...activity("video"), markedWatchedAt: "invalid" }, activity("reflection")], false).active).toBe(true);
    expect(evaluate([activity("reflection"), { ...activity("video"), markedWatchedAt: "invalid" }], false).active).toBe(true);
  });
  it("rejects an invalid evaluation date or empty scope", () => {
    expect(() => evaluateMvpSelfPacedActivity({ ...base, activities: [], asOf: new Date("invalid") })).toThrow();
    expect(() => evaluateMvpSelfPacedActivity({ ...base, activities: [], programId: "" })).toThrow();
  });
});


describe("unique self-paced learner counts", () => {
  const count = (overrides: Partial<Parameters<typeof countMvpSelfPacedLearners>[0]> = {}) => countMvpSelfPacedLearners({
    programId: "p", courseSlug: "c", asOf: base.asOf,
    learnerIds: ["u", "v"], completeLearnerIds: ["u", "v"], activities: [], ...overrides,
  });
  it("counts duplicate roster entries and multiple qualifying actions once", () => {
    expect(count({ learnerIds: ["u", "u", "v", "v"], activities: [activity("video"), activity("video"), activity("submission"), activity("reflection")] }))
      .toEqual({ active: 1, confirmedActive: 1, confirmedNoActivity: 1, unknown: 0, totalLearners: 2 });
  });
  it.each(["programId", "courseSlug", "learnerId"] as const)("cannot count evidence from another %s", key => {
    expect(count({ activities: [{ ...activity("video"), [key]: "other" }] }).active).toBe(0);
  });
  it("keeps missing reads unknown and complete empty reads known", () => {
    expect(count({ learnerIds: ["u", "v", "w"], completeLearnerIds: ["v"], activities: [activity("reflection")] }))
      .toEqual({ active: null, confirmedActive: 1, confirmedNoActivity: 1, unknown: 1, totalLearners: 3 });
  });
  it("does not convert malformed evidence to confirmed no activity", () => {
    expect(count({ activities: [{ ...activity("submission"), submittedAt: "invalid" }] }))
      .toEqual({ active: null, confirmedActive: 0, confirmedNoActivity: 1, unknown: 1, totalLearners: 2 });
  });
  it("does not infer completeness from drafts, excluded signals or another learner", () => {
    expect(count({ completeLearnerIds: ["outside"], activities: [activity("login"), { ...activity("submission"), submittedAt: null }] }).unknown).toBe(2);
  });
  it("counts separate learners with qualifying evidence independently", () => {
    expect(count({ activities: [activity("video"), { ...activity("reflection"), learnerId: "v" }] }).active).toBe(2);
  });
  it("an empty roster stays empty even with activity and leaks no identities", () => {
    expect(count({ learnerIds: [], activities: [activity("video")] }))
      .toEqual({ active: 0, confirmedActive: 0, confirmedNoActivity: 0, unknown: 0, totalLearners: 0 });
  });
  it("rejects invalid scope and dates even for an empty roster", () => {
    expect(() => count({ learnerIds: [], programId: "" })).toThrow();
    expect(() => count({ learnerIds: [" u"] })).toThrow();
    expect(() => count({ learnerIds: [], asOf: new Date("invalid") })).toThrow();
  });
});
