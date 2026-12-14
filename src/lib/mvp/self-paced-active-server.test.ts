import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./learner-activity", () => ({ loadLearnerActivity: vi.fn() }));
import { loadLearnerActivity } from "./learner-activity";
import { MVP_CONFIRMED_SELF_PACED_OFFERINGS, loadMvpSelfPacedActiveBatch, loadMvpSelfPacedActive, summarizeMvpSelfPacedActive, SELF_PACED_PENDING } from "./self-paced-active-server";

const db = {} as Parameters<typeof loadMvpSelfPacedActive>[0];
const input = { programId: "p", programSlug: "program", courseSlug: "course", learnerIds: ["u", "u", "v"], asOf: new Date("2026-12-01T12:00:00Z") };
afterEach(() => vi.restoreAllMocks());

describe("self-paced server adapter", () => {
  it("leaves every offering gated and performs no activity reads", async () => {
    expect(MVP_CONFIRMED_SELF_PACED_OFFERINGS).toEqual([]);
    vi.mocked(loadLearnerActivity).mockClear();
    const result = await loadMvpSelfPacedActive(db, input);
    expect(loadLearnerActivity).not.toHaveBeenCalled();
    expect(result.results.size).toBe(2);
    expect(result.unavailableReason).toBe(SELF_PACED_PENDING);
    expect(summarizeMvpSelfPacedActive(result, input.learnerIds).active).toBeNull();
  });
  it("maps submitted evidence and deduplicates the authorized roster", async () => {
    vi.spyOn(MVP_CONFIRMED_SELF_PACED_OFFERINGS, "some").mockReturnValue(true);
    vi.mocked(loadLearnerActivity).mockResolvedValue([
      { id: "u", enrollments: [{ programId: "p", courseSlug: "course", lastActivity: {at:null,state:"none_recorded"}, weeklyMilestones: [{weekNumber:1, submission:{at:"2026-11-30T12:00:00Z",state:"recorded"},reflection:{at:null,state:"none_recorded"},markedWatched:{at:null,state:"none_recorded"}}] }] },
      { id: "v", enrollments: [{ programId: "p", courseSlug: "course", lastActivity: {at:null,state:"none_recorded"}, weeklyMilestones: [] }] },
    ]);
    const result = await loadMvpSelfPacedActive(db, input);
    expect(loadLearnerActivity).toHaveBeenLastCalledWith(db, [
      {id:"u",enrollments:[{programId:"p",courseSlug:"course"}]},
      {id:"v",enrollments:[{programId:"p",courseSlug:"course"}]},
    ],input.asOf);
    expect(summarizeMvpSelfPacedActive(result,input.learnerIds).active).toBe(1);
  });
  it("keeps a failed read unknown without exposing the underlying error", async () => {
    vi.spyOn(MVP_CONFIRMED_SELF_PACED_OFFERINGS, "some").mockReturnValue(true);
    vi.mocked(loadLearnerActivity).mockRejectedValue(new Error("private database details"));
    const result = await loadMvpSelfPacedActive(db,input);
    expect(summarizeMvpSelfPacedActive(result,input.learnerIds).active).toBeNull();
    expect(result.unavailableReason).not.toContain("private");
  });
  it("does not turn a missing learner result into inactive", () => {
    const result = summarizeMvpSelfPacedActive({results:new Map([["u",{active:true,unavailableReason:null}]]),unavailableReason:null},input.learnerIds);
    expect(result.active).toBeNull();
    expect(result.activeByLearner.get("v")).toBeNull();
  });
});


it("separates the same course slug across programs in one batched read", async () => {
  vi.spyOn(MVP_CONFIRMED_SELF_PACED_OFFERINGS, "some").mockReturnValue(true);
  vi.mocked(loadLearnerActivity).mockClear();
  const none = { at: null, state: "none_recorded" as const };
  vi.mocked(loadLearnerActivity).mockResolvedValue([{ id: "u", enrollments: [
    { programId: "p", courseSlug: "course", lastActivity: none, weeklyMilestones: [{ weekNumber: 1,
      submission: { at: "2026-11-30T12:00:00Z", state: "recorded" }, reflection: none, markedWatched: none }] },
    { programId: "other", courseSlug: "course", lastActivity: none, weeklyMilestones: [] },
  ] }]);
  const result = await loadMvpSelfPacedActiveBatch(db, [
    { ...input, learnerIds: ["u"] }, { ...input, programId: "other", learnerIds: ["u"] },
  ], input.asOf);
  expect(loadLearnerActivity).toHaveBeenCalledTimes(1);
  expect(summarizeMvpSelfPacedActive(result.get("p:course")!, ["u"]).active).toBe(1);
  expect(summarizeMvpSelfPacedActive(result.get("other:course")!, ["u"]).active).toBe(0);
});
