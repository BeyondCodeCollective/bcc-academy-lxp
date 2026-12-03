import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseMvpReviewDecision } from "./attendance-finalization";

const mocks = vi.hoisted(() => ({ manager: vi.fn(), scope: vi.fn(), home: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({ requireCapability: mocks.manager }));
vi.mock("@/lib/programs/scope", () => ({ resolveScopeTrackSlugs: mocks.scope }));
vi.mock("@/lib/programs", () => ({ getHomeProgramForTrack: mocks.home }));
// The actual authorization helpers are pure; suppress their unused DB dependency.
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));
import { finalizeMvpAttendanceReview, submitMvpAttendanceReview, readMvpAttendanceReviewWorkflow, readMvpAttendanceReviewHistory } from "./attendance-review-server";

const programId = "11111111-1111-1111-1111-111111111111";
const learnerId = "22222222-2222-2222-2222-222222222222";
const decision = { programId, learnerId, courseSlug: "example", weekNumber: 1, sessionNumber: 1,
  expectedRevision: 0, eligibility: "eligible", eligibilityBasis: "Roster snapshot Jan 1",
  outcome: "absent", reason: "Finalized against facilitator's attendance sheet" };
const scope = { programId, learnerId, courseSlug: "example", weekNumber: 1, sessionNumber: 1 };
const responses: Record<string, unknown> = {};
let actor: { role: string; userId: string; programId: string | null; grants: { programId: string; role: string; trackSlug: string | null }[]; svc: { from: typeof mocks.from; rpc: typeof mocks.rpc } };
const conditions: Array<[string, string, unknown]> = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-19T18:00:00Z"));
  vi.clearAllMocks();
  conditions.length = 0;
  Object.assign(responses, {
    programs: { data: { slug: "example-program" }, error: null },
    student_tracks: { data: [{ id: "enrollment" }], error: null },
    track_overrides: { data: { start_date: "2026-01-01", total_weeks: 1, sessions_per_week: 1,
      last_session_day_offset: 0, unit_label: "Session", week_summaries: [{ week: 1, date: "2026-01-01" }], self_paced: false }, error: null },
    session_content: { data: [{ status: "completed", status_2: "upcoming", status_3: "upcoming" }], error: null },
    attendance: { data: [], error: null }, mvp_attendance_reviews: { data: [], error: null },
    mvp_attendance_review_owners: { data: { student_id: "reviewer-from-session" }, error: null },
    mvp_attendance_review_submissions: { data: [], error: null },
  });
  mocks.from.mockImplementation((table: string) => {
    const chain: Record<string, unknown> = {};
    let cursor: unknown;
    for (const method of ["select", "eq", "gt", "limit", "order", "single", "maybeSingle"]) chain[method] = (key: string, value: unknown) => {
      if (method === "gt") cursor = value;
      if (method === "eq" || method === "gt") conditions.push([table, key, value]);
      return chain;
    };
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(resolve(cursor && table === "attendance" ? { data: [], error: null } : responses[table]));
    return chain;
  });
  actor = { role: "admin", userId: "reviewer-from-session", programId, grants: [], svc: { from: mocks.from, rpc: mocks.rpc } };
  mocks.manager.mockImplementation(async () => actor);
  mocks.scope.mockResolvedValue(["example"]);
  mocks.home.mockReturnValue(undefined);
  mocks.rpc.mockResolvedValue({ data: { id: "review", revision: 1, recorded_by: actor.userId }, error: null });
});
afterEach(() => vi.useRealTimers());
describe("attendance staff finalization", () => {
  it("validates evidence, outcome combinations and forbids forged audit fields", () => {
    expect(parseMvpReviewDecision(decision).reason).toBe(decision.reason);
    for (const patch of [{ recorded_by: "forged" }, { reason: " " }, { eligibilityBasis: null },
      { eligibility: "not_eligible", outcome: "absent" }, { expectedRevision: -1 }, { sessionNumber: 4 },
      { heldAt: "bad" }, { heldAt: "2026-01-01T18:00:00Z" }, { eligibility: "unknown", outcome: "present" }]) {
      expect(() => parseMvpReviewDecision({ ...decision, ...patch })).toThrow();
    }
  });
  it("saves with session-derived reviewer and scoped enrollment", async () => {
    await submitMvpAttendanceReview(decision);
    expect(mocks.rpc).toHaveBeenCalledWith("submit_mvp_attendance_review", {
      p_decision: decision, p_actor: actor.userId,
    });
    expect(conditions).toContainEqual(["student_tracks", "program_id", programId]);
    expect(conditions).toContainEqual(["student_tracks", "student_id", learnerId]);
    expect(conditions).toContainEqual(["attendance", "track", "example"]);
    expect(conditions).not.toContainEqual(["attendance", "program_id", programId]);
  });
  it("rejects caller-supplied held times before authorization or database access", async () => {
    for (const heldAt of ["2000-01-01T00:00:00Z", "2099-01-01T00:00:00Z"]) {
      await expect(submitMvpAttendanceReview({ ...decision, heldAt })).rejects.toThrow("fields");
    }
    expect(mocks.manager).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("passes the reviewed revision for corrections and surfaces stale-save conflicts", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "40001" } });
    await expect(submitMvpAttendanceReview({ ...decision, expectedRevision: 4, outcome: "unknown", reason: "Reopened after evidence conflict" })).rejects.toThrow("Reload");
    expect(mocks.rpc.mock.calls[0][1].p_decision.expectedRevision).toBe(4);
  });
  it.each(["student"])("denies %s even with a mocked manager", async role => {
    actor.role = role;
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("access");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("denies preview/authentication failure before reads", async () => {
    mocks.manager.mockRejectedValue(new Error("Exit student preview"));
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("preview");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("does not borrow another course's grant", async () => {
    actor.programId = null;
    actor.grants = [{ programId, role: "instructor", trackSlug: "other" }];
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("access");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("accepts a course-specific admin grant and super-admin access", async () => {
    actor.programId = null;
    actor.grants = [{ programId, role: "admin", trackSlug: "example" }];
    await submitMvpAttendanceReview(decision);
    actor.grants = []; actor.role = "super_admin";
    await submitMvpAttendanceReview(decision);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
  it.each(["student_tracks", "track_overrides", "session_content", "attendance"])("fails closed on %s read failure", async table => {
    responses[table] = { data: null, error: { message: "failed" } };
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects unverified, conflicting or future sessions and positive check-ins", async () => {
    responses.session_content = { data: [{ status: "upcoming" }], error: null };
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("delivery");
    responses.session_content = { data: [{ status: "completed" }, { status: "completed" }], error: null };
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("delivery");
    responses.session_content = { data: [{ status: "completed" }], error: null };
    responses.attendance = { data: [{ id: "check-in", program_id: programId, student_id: learnerId, track: "example", week_number: 1, session_number: 1 }], error: null };
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("conflicting");
    responses.track_overrides = { data: { start_date: "2099-01-01", total_weeks: 1, sessions_per_week: 1,
      last_session_day_offset: 0, unit_label: "Session", week_summaries: [{ week: 1, date: "2099-01-01" }], self_paced: false }, error: null };
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("held");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not claim success when the migration/write is unavailable", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42883" } });
    await expect(submitMvpAttendanceReview(decision)).rejects.toThrow("not saved");
  });
  it("authorizes history, fails on missing schema, and never loops on a stale cursor", async () => {
    expect(await readMvpAttendanceReviewHistory(scope)).toEqual([]);
    responses.mvp_attendance_reviews = { data: null, error: { message: "missing table" } };
    await expect(readMvpAttendanceReviewHistory(scope)).rejects.toThrow("history");
    responses.mvp_attendance_reviews = { data: [{ revision: 1 }], error: null };
    await expect(readMvpAttendanceReviewHistory(scope)).rejects.toThrow("pagination");
    actor.programId = null;
    await expect(readMvpAttendanceReviewHistory(scope)).rejects.toThrow("access");
  });
});

const submissionId = "33333333-3333-3333-3333-333333333333";
const approval = { ...scope, submissionId };
function pending(patch = {}) {
  responses.mvp_attendance_review_submissions = { data: { id: submissionId, decision,
    submitted_by: "instructor", finalized_review_id: null, ...patch }, error: null };
}
describe("independent program-owner sign-off", () => {
  it("lets a scoped instructor submit without finalizing any KPI evidence", async () => {
    actor.role = "instructor";
    await submitMvpAttendanceReview(decision);
    expect(mocks.manager).toHaveBeenCalledWith("facilitate_cohort");
    expect(mocks.rpc.mock.calls[0][0]).toBe("submit_mvp_attendance_review");
  });
  it("requires explicit owner assignment even for super-admins", async () => {
    actor.role = "super_admin";
    responses.mvp_attendance_review_owners = { data: null, error: null };
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("Assigned");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("approves stored evidence only after fresh validation", async () => {
    pending();
    await finalizeMvpAttendanceReview(approval);
    expect(mocks.rpc).toHaveBeenCalledWith("approve_mvp_attendance_review", {
      p_submission: submissionId, p_actor: actor.userId, p_held_at: "2026-10-19T18:00:00.000Z",
    });
    expect(conditions).toContainEqual(["mvp_attendance_review_owners", "student_id", actor.userId]);
    expect(conditions).toContainEqual(["mvp_attendance_review_submissions", "program_id", programId]);
  });
  it("blocks self-sign-off, finalized evidence, and mismatched stored scope", async () => {
    pending({ submitted_by: actor.userId });
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("Another");
    pending({ finalized_review_id: "done" });
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("already");
    pending({ decision: { ...decision, courseSlug: "other" } });
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("scope");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not accept old direct-finalization payloads or altered outcomes", async () => {
    await expect(finalizeMvpAttendanceReview(decision)).rejects.toThrow();
    await expect(finalizeMvpAttendanceReview({ ...approval, outcome: "present" })).rejects.toThrow();
    expect(mocks.manager).not.toHaveBeenCalled();
  });
  it("fails closed when owner assignment, submission or delivery cannot be verified", async () => {
    pending();
    responses.mvp_attendance_review_owners = { data: null, error: { message: "offline" } };
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("assignment");
    responses.mvp_attendance_review_owners = { data: { student_id: actor.userId }, error: null };
    responses.mvp_attendance_review_submissions = { data: null, error: { message: "offline" } };
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("submitted");
    pending();
    responses.session_content = { data: [{ status: "upcoming" }], error: null };
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("delivery");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("surfaces a concurrent approval or stale finalized revision", async () => {
    pending();
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "40001" } });
    await expect(finalizeMvpAttendanceReview(approval)).rejects.toThrow("Reload");
  });
  it("blocks ambiguous check-in ownership even for a present decision", async () => {
    responses.attendance = { data: [{ id: "legacy", program_id: null, student_id: learnerId,
      track: "example", week_number: 1, session_number: 1 }], error: null };
    await expect(submitMvpAttendanceReview({ ...decision, outcome: "present" })).rejects.toThrow("Historical");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("distinguishes an empty workflow from failed submission loading", async () => {
    expect(await readMvpAttendanceReviewWorkflow(scope)).toEqual({ revision: 0, submissions: [], history: [] });
    responses.mvp_attendance_review_submissions = { data: null, error: { message: "offline" } };
    await expect(readMvpAttendanceReviewWorkflow(scope)).rejects.toThrow("submitted");
  });
  it("uses the local override if the canonical owner has no override", async () => {
    mocks.home.mockReturnValue({ slug: "home", tracks: [] });
    responses.programs = { data: { id: "home-program", slug: "home" }, error: null };
    const original = mocks.from.getMockImplementation()!;
    let overrideRead = 0;
    mocks.from.mockImplementation((table: string) => {
      if (table === "track_overrides" && ++overrideRead === 1) {
        const chain: Record<string, unknown> = {};
        for (const key of ["select", "eq", "maybeSingle"]) chain[key] = () => chain;
        chain.then = (resolve: (value: unknown) => void) => resolve({ data: null, error: null });
        return chain;
      }
      return original(table);
    });
    await submitMvpAttendanceReview(decision);
    expect(overrideRead).toBe(2);
    expect(conditions).toContainEqual(["track_overrides", "program_id", programId]);
  });
});
