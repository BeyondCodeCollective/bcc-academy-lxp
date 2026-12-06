import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), preview: vi.fn(), client: vi.fn(), configs: vi.fn(), home: vi.fn(), activePolicies: vi.fn(), signalPolicies: vi.fn() }));
vi.mock("@/lib/programs", () => ({ getEveryProgramConfig: mocks.configs, getHomeProgramForTrack: mocks.home }));
vi.mock("server-only", () => ({}));
vi.mock("./active-config", async original => {
  const actual = await original<typeof import("./active-config")>();
  return { ...actual, getMvpOfferingActiveConfig: (program: string, course: string) =>
    actual.getMvpOfferingActiveConfig(program, course, mocks.activePolicies()) };
});
vi.mock("./check-in-signals", async original => {
  const actual = await original<typeof import("./check-in-signals")>();
  return { ...actual, getMvpSignalPolicy: (program: string, course: string) =>
    actual.getMvpSignalPolicy(program, course, mocks.signalPolicies()) };
});
vi.mock("@/app/dashboard/admin/actions-shared", () => ({ logAdminAccess: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getSessionContext: mocks.session }));
vi.mock("@/lib/auth/preview-mode", () => ({ isPreviewingAsStudent: mocks.preview }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.client,
  createClient: async () => ({ ...mocks.client(), auth: { getUser: async () => ({ data: { user: { id: "actor" } }, error: null }) } }),
}));
import { getMvpLearnersData, getMvpLearnerFilterOptions, getMvpLearnerEvidence, clearLearnerEvaluationCache } from "./learner-queries";
import { loadMvpLearnerEvidence } from "@/app/dashboard/admin/mvp/learner-evidence-actions";
import { searchMvpLearners } from "@/app/dashboard/admin/mvp/learner-actions";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let requests: string[];
let failure: string;
let serverCap: number;
let ignoreRosterCursor: boolean;
let failRosterAfter: number;
let ignoreDeliveryCursor: boolean;
let failDeliveryAfter: number;
let ignoreAttendanceCursor: boolean;
let failAttendanceAfter: number;
// Tests that change fixtures mid-test need a cold cache; the cache itself has its own tests.
const freshLearners = (...args: Parameters<typeof getMvpLearnersData>) => { clearLearnerEvaluationCache(); return getMvpLearnersData(...args); };
beforeEach(() => {
  clearLearnerEvaluationCache();
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ userId: "actor", student: { role: "admin" } });
  mocks.preview.mockResolvedValue(false);
  mocks.configs.mockReturnValue([]);
  mocks.activePolicies.mockReturnValue([]);
  mocks.signalPolicies.mockReturnValue([]);
  mocks.home.mockReturnValue(undefined);
  requests = []; failure = "";
  serverCap = 1; ignoreRosterCursor = false; failRosterAfter = Infinity;
  ignoreDeliveryCursor = false; failDeliveryAfter = Infinity;
  ignoreAttendanceCursor = false; failAttendanceAfter = Infinity;
  tables = { students: [{ id: "actor", program_id: "p1" }], staff_program_access: [], programs: [{ id: "p1", name: "One", slug: "one" }, { id: "p2", name: "Two", slug: "two" }] };
  Object.assign(tables, { track_overrides: [], hidden_courses: [], cohorts: [], student_tracks: [] });
  Object.assign(tables, { submissions: [], reflections: [], week_progress: [], session_content: [], attendance: [], mvp_attendance_reviews: [] });
  mocks.client.mockReturnValue({ from(table: string) {
    const predicates: ((row: Row) => boolean)[] = [];
    let single = false;
    const chain = {
      select: () => chain, order: () => chain, limit: () => chain,
      eq: (key: string, value: unknown) => { predicates.push(row => key.split(".").reduce<unknown>((current, part) => (current as Row)?.[part], row) === value); return chain; },
      or: (expression: string) => { const key = expression.split(".")[0]; predicates.push(row => { const value = (row.students as Row)[key]; return value === null || value === false; }); return chain; },
      in: (key: string, values: unknown[]) => { predicates.push(row => values.includes(row[key])); return chain; },
      gt: (key: string, value: string) => { if (!(table === "student_tracks" && ignoreRosterCursor) && !(table === "session_content" && ignoreDeliveryCursor) && !(table === "attendance" && ignoreAttendanceCursor)) predicates.push(row => String(row[key]) > value); return chain; },
      single: () => { single = true; return chain; },
      then: (resolve: (value: unknown) => unknown) => {
        requests.push(table);
        if (requests.length > 1000) throw new Error("Pagination loop");
        const rows = tables[table].filter(row => predicates.every(p => p(row))).slice(0, serverCap);
        const laterFailure = (table === "student_tracks" && requests.filter(t => t === table).length > failRosterAfter) ||
          (table === "session_content" && requests.filter(t => t === table).length > failDeliveryAfter) ||
          (table === "attendance" && requests.filter(t => t === table).length > failAttendanceAfter);
        return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: failure === table || laterFailure ? new Error("DB error") : null }).then(resolve);
      },
    }; return chain;
  } });
});
describe("Learners loader access boundary", () => {
  const seedSummary = () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }, { slug: "b", name: "B" }] }]);
    tables.track_overrides = ["a", "b"].map(track_slug => ({ id: `o${track_slug}`, program_id: "p1", track_slug, name: track_slug,
      start_date: "2000-01-01", total_weeks: 3, sessions_per_week: 1, unit_label: "Session", last_session_day_offset: 0,
      week_summaries: [{ week: 1, date: "2000-01-01" }, { week: 2, date: "2000-01-02" },
        { week: 3, date: "2999-01-01" }, { week: 4, date: "2000-01-03", label: "Exam" }], self_paced: false }));
    tables.cohorts = [{ id: "c1", program_id: "p1", track_slug: "a", name: "Cohort", display_name: null }];
    tables.student_tracks = Array.from({ length: 26 }, (_, index) => ["a", "b"].map(track_slug => {
      const id = String(index).padStart(2, "0");
      return { id: `e${id}${track_slug}`, student_id: `s${id}`, program_id: "p1", track_slug,
        students: { id: `s${id}`, first_name: `Learner${id}`, last_name: "Test", email: null, cohort_id: index === 0 ? "c1" : null,
          role: "student", is_test: false, is_staff: false } };
    })).flat();
    tables.student_tracks.push({ ...tables.student_tracks[0], id: "zzduplicate" });
    tables.session_content = ["a", "b"].flatMap(track => [1, 2, 3, 4].map(week_number => ({ id: `${track}${week_number}`, track, program_id: "p1",
      week_number, status: track === "b" && week_number === 2 ? "upcoming" : "completed", status_2: "upcoming", status_3: "upcoming" })));
  };
  it("reads an unset last-session offset as 0, like the rest of the platform, instead of an unknown schedule", async () => {
    seedSummary();
    const withZero = await freshLearners({ pageSize: "10" });
    tables.track_overrides = tables.track_overrides.map(row => ({ ...row, last_session_day_offset: null }));
    const withNull = await freshLearners({ pageSize: "10" });
    expect({ ...withNull.summary, asOf: null }).toEqual({ ...withZero.summary, asOf: null });
    expect(withNull.summary.sessionsHeldUnavailableReason).toBeNull();
  });
  it("summarizes the full matching population before pagination without multiplying sessions by learners", async () => {
    seedSummary();
    const first = await freshLearners({ pageSize: "10" });
    requests = [];
    const last = await freshLearners({ page: "3", pageSize: "10", sortOrder: "desc" });
    for (const result of [first, last]) expect(result.summary).toMatchObject({ totalEnrolled: 26, sessionsHeld: 3, sessionsHeldUnavailableReason: null });
    expect(first.directory).toHaveLength(10);
    expect(last.directory).toHaveLength(6);
    expect(first.attendanceBySession).toEqual(last.attendanceBySession);
    expect(first.attendanceBySession.state).toBe("ready");
    if (first.attendanceBySession.state === "ready") {
      expect(first.attendanceBySession.rows).toHaveLength(3);
      for (const row of first.attendanceBySession.rows) {
        expect(row.total).toBe(26);
        expect(row.counts).toEqual({ verified_present: 0, verified_absent: 0, excused: 0, unrecorded: 26, unresolved: 0, not_eligible: 0 });
      }
    }
    expect(Number.isFinite(Date.parse(first.summary.asOf))).toBe(true);
  });
  it("aggregates weekly activity over all matching learners independently of paging and sorting", async () => {
    seedSummary();
    tables.submissions = Array.from({ length: 26 }, (_, i) => ({ id: `submission-${String(i).padStart(2, "0")}`,
      student_id: `s${String(i).padStart(2, "0")}`, program_id: "p1", track_slug: "a", week_number: 1, submitted_at: "2000-01-02T12:00:00Z" }));
    tables.reflections = tables.submissions.slice(0, 13).map(row => ({ ...row, id: `reflection-${row.id}` }));
    const first = await freshLearners({ pageSize: "10" });
    requests = [];
    const last = await freshLearners({ page: "3", pageSize: "10", sortOrder: "desc" });
    expect(first.weeklyMilestones).toEqual({ state: "ready", rows: [{ programId: "p1", courseSlug: "a", weekNumber: 1,
      total: 26, submissions: 26, reflections: 13, markedWatched: 0 }] });
    expect(last.weeklyMilestones).toEqual(first.weeklyMilestones);
    requests = [];
    expect((await freshLearners({ search: "Learner00" })).weeklyMilestones).toEqual({ state: "suppressed" });
    requests = [];
    expect((await freshLearners({ programId: "p1", courseSlug: "b" })).weeklyMilestones).toEqual({ state: "empty" });
    requests = [];
    expect((await freshLearners({ search: "No match" })).weeklyMilestones).toEqual({ state: "empty" });
  });
  it("filters live attendance counts before pagination and scopes evidence to the selected offering", async () => {
    seedSummary(); signInSuperAdmin();
    const chartSelection = JSON.stringify({ kind: "attendance", programId: "p1", courseSlug: "a", weekNumber: 1, sessionNumber: 1, measure: "unrecorded" });
    const result = await searchMvpLearners({ chartSelection, page: "3", pageSize: "10", sortOrder: "desc" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pagination).toMatchObject({ totalMatching: 26, page: 3 });
    expect(result.directory).toHaveLength(6);
    expect(result.charts.attendance.state).toBe("ready");
    expect(result.directory.every(row => row.enrollments.length === 1 && row.enrollments[0].courseSlug === "a")).toBe(true);
    requests = [];
    const evidence = await getMvpLearnerEvidence("s00", { chartSelection });
    expect(evidence?.enrollments.map(e => e.courseSlug)).toEqual(["a"]);
    requests = [];
    expect((await searchMvpLearners({ chartSelection, search: "Learner00" })).ok).toBe(false);
    requests = [];
    await expect(getMvpLearnerEvidence("s00", { chartSelection, search: "Learner00" })).rejects.toThrow("Chart selection is unavailable");
  });
  it("filters milestone participants, excludes nonparticipants, and preserves the base chart counts", async () => {
    seedSummary(); signInSuperAdmin();
    tables.submissions = Array.from({ length: 10 }, (_, i) => ({ id: `sub-${String(i).padStart(2, "0")}`, program_id: "p1", student_id: `s${String(i).padStart(2, "0")}`, track_slug: "a", week_number: 1, submitted_at: "2000-01-01T12:00:00Z" }));
    const chartSelection = JSON.stringify({ kind: "milestone", programId: "p1", courseSlug: "a", weekNumber: 1, measure: "submissions" });
    const result = await searchMvpLearners({ chartSelection, status: "not_evaluated", pageSize: "10" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pagination.totalMatching).toBe(10);
    expect(result.summary.totalEnrolled).toBe(10);
    expect(result.charts.milestones).toMatchObject({ state: "ready", rows: [{ total: 26, submissions: 10 }] });
    expect(result.directory.every(row => row.enrollments.length === 1 && row.enrollments[0].courseSlug === "a")).toBe(true);
    requests = [];
    expect(await getMvpLearnerEvidence("s25", { chartSelection })).toBeNull();
    requests = [];
    const cleared = await searchMvpLearners({});
    expect(cleared.ok && cleared.pagination.totalMatching).toBe(26);
  });
  it.each([
    { kind: "attendance", programId: "p2", courseSlug: "a", weekNumber: 1, sessionNumber: 1, measure: "unrecorded" },
    { kind: "attendance", programId: "p1", courseSlug: "a", weekNumber: 999, sessionNumber: 1, measure: "unrecorded" },
    { kind: "attendance", programId: "p1", courseSlug: "a", weekNumber: 1, sessionNumber: 1, measure: "verified_present" },
    { kind: "milestone", programId: "p1", courseSlug: "a", weekNumber: 1, measure: "unknown" },
  ])("rejects forged or unavailable chart selection %j", async selection => {
    seedSummary(); signInSuperAdmin();
    const chartSelection = JSON.stringify(selection);
    expect((await searchMvpLearners({ chartSelection })).ok).toBe(false);
    requests = [];
    await expect(getMvpLearnerEvidence("s00", { chartSelection })).rejects.toThrow();
  });
  const seedAttendance = () => {
    seedSummary();
    tables.mvp_attendance_reviews = ["a", "b"].flatMap(track_slug => [1, 2, 3, 4].map(week_number => ({
      id: `${track_slug}${week_number}`, revision: 1, program_id: "p1", student_id: "s00", track_slug, week_number, session_number: 1,
      session_held_at: "2000-01-02T12:00:00Z", eligibility: "eligible", eligibility_basis: "PRIVATE BASIS",
      outcome: track_slug === "a" && week_number === 2 ? "absent" : "present", recorded_by: "PRIVATE ACTOR", recorded_at: "2000-01-03T12:00:00Z",
    })));
  };
  it("loads one authorized learner independently of page and excludes private review fields", async () => {
    seedAttendance();
    const result = await getMvpLearnerEvidence("s00", { programId: "p1", courseSlug: "a", page: "3", pageSize: "10" });
    expect(result).toMatchObject({ id: "s00", enrollments: [{ programId: "p1", courseSlug: "a",
      attendanceSessions: [{ state: "verified_present" }, { state: "verified_absent" }] }] });
    expect(result?.enrollments).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    expect(JSON.stringify(result)).not.toContain("s25");
  });
  const signInSuperAdmin = () => {
    mocks.session.mockResolvedValue({ userId: "actor", student: { role: "super_admin" } });
    tables.students[0].role = "super_admin";
  };
  it.each([
    ["unconfigured", "not_evaluated", null],
    ["unknown-requirements", "not_evaluated", null],
    ["overdue", "needs_check_in", "missing_required_submission"],
    ["submitted", "on_track", null],
    ["invalid-submission", "not_evaluated", null],
    ["unmapped-submission", "not_evaluated", null],
    ["missing-attendance", "not_evaluated", null],
    ["video-checkpoint", "needs_check_in", "behind_expected_progress"],
    ["invalid-video", "not_evaluated", null],
    ["assessment-unavailable", "not_evaluated", null],
  ] as const)("keeps directory, status filter and evidence consistent for %s", async (scenario, status, reason) => {
    seedAttendance(); signInSuperAdmin();
    for (const row of tables.mvp_attendance_reviews) row.outcome = "present";
    const assignment = { id: "required", label: "Fixture assignment", weekNumber: 1, dueAt: "2000-01-01T00:00:00Z" };
    if (scenario !== "unconfigured") mocks.activePolicies.mockReturnValue([{
      programSlug: "one", courseSlug: "a", kind: "cohort", attendanceThreshold: 80, submissionGraceDays: 14,
      requiredAssignments: scenario === "unknown-requirements" ? null : ["overdue", "submitted", "invalid-submission", "unmapped-submission"].includes(scenario) ? [assignment] : [],
    }]);
    if (["submitted", "invalid-submission", "unmapped-submission"].includes(scenario)) tables.submissions = [{
      id: "work", program_id: "p1", track_slug: "a", student_id: "s00",
      week_number: scenario === "unmapped-submission" ? null : 1,
      submitted_at: scenario === "invalid-submission" ? "bad-timestamp" : "2000-01-02T00:00:00Z",
    }];
    if (scenario === "missing-attendance") tables.mvp_attendance_reviews = [];
    if (["video-checkpoint", "invalid-video"].includes(scenario)) {
      mocks.signalPolicies.mockReturnValue([{ programSlug: "one", courseSlug: "a", progress: {
        source: "required_videos", requiredWeeks: [1, 2], dueAt: "2000-01-01T00:00:00Z", minimumPercent: 80,
      } }]);
      tables.week_progress = [{ id: "video", program_id: "p1", track_slug: "a", user_id: "s00", week_number: 1,
        video_watched_at: scenario === "invalid-video" ? "bad-timestamp" : "2000-01-02T00:00:00Z" }];
    }
    if (scenario === "assessment-unavailable") mocks.signalPolicies.mockReturnValue([{
      programSlug: "one", courseSlug: "a", assessment: { examId: "fixture-exam", minimumPercent: 80 },
    }]);
    const params = { programId: "p1", courseSlug: "a", search: "Learner00", status };
    const directory = await searchMvpLearners(params);
    requests = [];
    const evidence = await loadMvpLearnerEvidence("s00", params);
    expect(directory.ok).toBe(true);
    expect(evidence.state).toBe("ready");
    if (!directory.ok || evidence.state !== "ready") throw new Error("Expected available responses");
    expect(directory.pagination.totalMatching).toBe(1);
    expect(directory.directory[0].enrollments[0].status).toBe(status);
    const enrollment = evidence.evidence.enrollments[0];
    expect(enrollment.status).toBe(status);
    expect(enrollment.checkIn.attentionFlags.map(flag => flag.reason)).toEqual(reason ? [reason] : []);
    if (status === "not_evaluated") {
      expect(enrollment.checkIn.unevaluatedRuleIds.length).toBeGreaterThan(0);
      expect(enrollment.checkIn.unavailableReason).toBeTruthy();
    }
    if (reason) {
      const flag = enrollment.checkIn.attentionFlags[0];
      expect(flag).toMatchObject({ learnerId: "s00", programId: "p1", courseSlug: "a", explanation: expect.any(String) });
      expect(flag.explanation.length).toBeGreaterThan(0);
      expect(flag.supportingEvidence.kind).toBe(reason === "missing_required_submission" ? "overdue_required_submissions" : "required_video_checkpoint");
    }
    requests = [];
    const otherCourse = await loadMvpLearnerEvidence("s00", { programId: "p1", courseSlug: "b" });
    expect(otherCourse.state).toBe("ready");
    if (otherCourse.state !== "ready") throw new Error("Expected other course evidence");
    expect(otherCourse.evidence.enrollments[0].status).toBe("not_evaluated");
    expect(otherCourse.evidence.enrollments[0].checkIn.attentionFlags).toEqual([]);
    expect(otherCourse.evidence.enrollments[0].checkIn.unevaluatedRuleIds).toContain("offering-requirements-unconfigured");
  });
  it.each(["name", "email"] as const)("combines search, status, %s sorting and pagination through the directory action", async sortBy => {
    seedAttendance(); signInSuperAdmin();
    // Twelve flagged learners span two pages; other enrollments stay unevaluated.
    const reviews = tables.mvp_attendance_reviews.filter(row => row.track_slug === "a");
    tables.mvp_attendance_reviews = Array.from({ length: 12 }, (_, i) => reviews.map(row => ({
      ...row, id: `s${String(i).padStart(2, "0")}${row.id}`, student_id: `s${String(i).padStart(2, "0")}`, outcome: "absent",
    }))).flat();
    for (const row of tables.student_tracks) (row.students as Row).email = `person${25 - Number(String(row.student_id).slice(1))}@example.test`;
    const run = async (params: Parameters<typeof searchMvpLearners>[0]) => {
      requests = [];
      const result = await searchMvpLearners(params);
      if (!result.ok) throw new Error("Expected successful directory response");
      return result;
    };
    const base = { search: " LEARNER ", status: "needs_check_in", sortBy, pageSize: "10" };
    for (const sortOrder of ["asc", "desc"]) {
      const expected = Array.from({ length: 12 }, (_, i) => `s${String(i).padStart(2, "0")}`);
      if ((sortBy === "name") === (sortOrder === "desc")) expected.reverse();
      const first = await run({ ...base, sortOrder, page: "1" });
      const last = await run({ ...base, sortOrder, page: "2" });
      expect(first.directory.map(row => row.id)).toEqual(expected.slice(0, 10));
      expect(last.directory.map(row => row.id)).toEqual(expected.slice(10));
      expect(first.pagination).toMatchObject({ page: 1, totalMatching: 12, totalPages: 2, hasPrevious: false, hasNext: true });
      expect(last.pagination).toMatchObject({ page: 2, totalMatching: 12, start: 11, end: 12, hasPrevious: true, hasNext: false });
      for (const result of [first, last]) {
        expect(result.summary).toMatchObject({ totalEnrolled: 12, needsCheckIn: 12 });
        expect(result.directory.every(row => row.enrollments.length === 1 && row.enrollments[0].courseSlug === "a")).toBe(true);
      }
      const resized = await run({ ...base, sortOrder, pageSize: "25", page: "1" });
      expect(resized.directory.map(row => row.id)).toEqual(expected);
    }
    const narrowed = await run({ ...base, search: "PERSON25@EXAMPLE.TEST", page: "99" });
    expect(narrowed.directory.map(row => row.id)).toEqual(["s00"]);
    expect(narrowed.pagination).toMatchObject({ page: 1, totalMatching: 1 });
    const unknown = await run({ ...base, status: "not_evaluated", search: "Learner00" });
    expect(unknown.directory[0].enrollments.map(e => e.courseSlug)).toEqual(["b"]);
    for (const params of [{ ...base, status: "on_track" }, { ...base, search: "no matching name" }]) {
      const empty = await run({ ...params, page: "2" });
      expect(empty.directory).toEqual([]);
      expect(empty.pagination).toMatchObject({ page: 1, totalMatching: 0, start: 0, end: 0, hasNext: false, hasPrevious: false });
    }
    const cleared = await run({});
    expect(cleared.pagination).toMatchObject({ page: 1, pageSize: 25, totalMatching: 26 });
    expect(cleared.directory[0].enrollments).toHaveLength(2);
  });
  it("keeps duplicate multi-course enrollments consistent between directory and evidence responses", async () => {
    seedAttendance(); signInSuperAdmin();
    const params = { search: "Learner00" };
    const directory = await searchMvpLearners(params);
    requests = [];
    const evidence = await loadMvpLearnerEvidence("s00", params);
    expect(directory.ok).toBe(true);
    expect(evidence.state).toBe("ready");
    if (!directory.ok || evidence.state !== "ready") throw new Error("Expected available responses");
    expect(directory.summary.totalEnrolled).toBe(1);
    expect(directory.pagination.totalMatching).toBe(1);
    expect(directory.directory).toHaveLength(1);
    expect(evidence.evidence.enrollments).toHaveLength(2);
    expect(directory.directory[0].enrollments.map(e => [e.courseSlug, e.attendance])).toEqual([
      ["a", { present: 1, eligibleHeld: 2 }], ["b", { present: 1, eligibleHeld: 1 }],
    ]);
    expect(evidence.evidence.enrollments.map(e => [e.courseSlug, e.attendanceSessions?.map(session => session.state)])).toEqual([
      ["a", ["verified_present", "verified_absent"]], ["b", ["verified_present"]],
    ]);
  });
  it.each(["missing", "deleted", "wrong-course", "wrong-program", "unlinked"])("does not infer cohort membership from a %s link", async kind => {
    seedSummary(); signInSuperAdmin();
    tables.student_tracks = tables.student_tracks.filter(row => row.student_id === "s00");
    if (kind === "missing") for (const row of tables.student_tracks) (row.students as Row).cohort_id = null;
    if (kind === "deleted") tables.cohorts = [];
    if (kind === "wrong-course") tables.cohorts[0].track_slug = "b";
    if (kind === "wrong-program") tables.cohorts[0].program_id = "p2";
    if (kind === "unlinked") tables.cohorts[0].track_slug = null;
    const params = { programId: "p1", courseSlug: "a" };
    const directory = await searchMvpLearners(params);
    requests = [];
    const evidence = await loadMvpLearnerEvidence("s00", params);
    expect(directory.ok).toBe(true);
    expect(evidence.state).toBe("ready");
    if (!directory.ok || evidence.state !== "ready") throw new Error("Expected available responses");
    expect(directory.directory[0].enrollments[0].cohort).toBeNull();
    expect(evidence.evidence.enrollments).toHaveLength(1);
    expect(evidence.evidence.enrollments[0]).toMatchObject({ programId: "p1", courseSlug: "a" });
    requests = [];
    const filtered = await searchMvpLearners({ ...params, cohortId: "c1" });
    requests = [];
    const filteredEvidence = await loadMvpLearnerEvidence("s00", { ...params, cohortId: "c1" });
    if (kind === "missing") {
      expect(filtered).toMatchObject({ ok: true, directory: [], summary: { totalEnrolled: 0 } });
      expect(filteredEvidence.state).toBe("unavailable");
    } else {
      expect(filtered.ok).toBe(false);
      expect(filteredEvidence.state).toBe("error");
    }
  });
  it("preserves missing names and activity without inventing zero attendance or completion", async () => {
    seedSummary(); signInSuperAdmin();
    tables.student_tracks = tables.student_tracks.filter(row => row.student_id === "s00");
    for (const row of tables.student_tracks) Object.assign(row.students as Row, { first_name: null, last_name: null, email: null });
    tables.track_overrides = [];
    const directory = await searchMvpLearners({});
    requests = [];
    const evidence = await loadMvpLearnerEvidence("s00", {});
    expect(directory.ok).toBe(true);
    expect(evidence.state).toBe("ready");
    if (!directory.ok || evidence.state !== "ready") throw new Error("Expected available responses");
    expect(directory.directory[0]).toMatchObject({ id: "s00", firstName: null, lastName: null, email: null });
    expect(directory.directory[0].enrollments).toHaveLength(2);
    for (const enrollment of directory.directory[0].enrollments) {
      expect(enrollment.attendance).toBeNull();
      expect(enrollment.status).toBe("not_evaluated");
      expect(enrollment.lastActivity).toEqual({ at: null, state: "none_recorded" });
    }
    expect(evidence.evidence.enrollments).toHaveLength(2);
    for (const enrollment of evidence.evidence.enrollments) {
      expect(enrollment.attendanceSessions).toBeNull();
      expect(enrollment.attendanceUnavailableReason).toBeTruthy();
      expect(enrollment.weeklyMilestones).toEqual([]);
      expect(enrollment.status).toBe("not_evaluated");
    }
  });
  it.each(["cohorts", "student_tracks", "submissions", "mvp_attendance_reviews"])("returns errors rather than partial browser responses when %s fails", async table => {
    seedAttendance(); signInSuperAdmin(); failure = table;
    expect((await searchMvpLearners({ search: "Learner00" })).ok).toBe(false);
    requests = [];
    expect(await loadMvpLearnerEvidence("s00", {})).toEqual({ state: "error" });
  });
  it("excludes private source content, review notes, staff identities and file links from both browser responses", async () => {
    seedAttendance(); signInSuperAdmin();
    tables.mvp_attendance_reviews[0].outcome = "absent";
    const at = "2000-01-02T12:00:00.000Z";
    tables.submissions = [{ id: "submission-private-source", program_id: "p1", student_id: "s00", track_slug: "a", week_number: 1, submitted_at: at }];
    tables.reflections = [{ ...tables.submissions[0], id: "reflection-private-source" }];
    tables.week_progress = [{ id: "video-private-source", program_id: "p1", user_id: "s00", track_slug: "a", week_number: 1, video_watched_at: at }];
    const privateFields = {
      content: "PRIVATE submission content", answers: { text: "PRIVATE reflection answer" },
      review_notes: "PRIVATE review note", internal_notes: "PRIVATE internal note",
      staff_name: "PRIVATE staff name", staff_email: "PRIVATE-staff@example.invalid",
      file_url: "https://private.example.invalid/file", signed_url: "https://private.example.invalid/signed?token=PRIVATE",
      attachments: [{ href: "https://private.example.invalid/attachment" }],
    };
    // This mock deliberately retains fields omitted by SELECT, testing the
    // response projection as well as the production queries' narrow selects.
    for (const rows of Object.values(tables)) for (const row of rows) Object.assign(row, privateFields);
    for (const row of tables.student_tracks) Object.assign(row.students as Row, privateFields);
    const params = { programId: "p1", courseSlug: "a", search: "Learner00" };
    const evidence = await loadMvpLearnerEvidence("s00", params);
    requests = [];
    const directory = await searchMvpLearners(params);
    expect(evidence.state).toBe("ready");
    expect(directory.ok).toBe(true);
    if (evidence.state !== "ready" || !directory.ok) throw new Error("Expected authorized responses");
    expect(directory.directory).toHaveLength(1);
    const enrollment = evidence.evidence.enrollments[0];
    expect(enrollment.attendanceSessions).toEqual([
      { weekNumber: 1, sessionNumber: 1, state: "verified_absent" },
      { weekNumber: 2, sessionNumber: 1, state: "verified_absent" },
    ]);
    expect(enrollment.weeklyMilestones[0]).toMatchObject({ weekNumber: 1,
      submission: { at, state: "recorded" }, reflection: { at, state: "recorded" }, markedWatched: { at, state: "recorded" } });
    expect(enrollment.checkIn.attentionFlags).toHaveLength(1);
    expect(enrollment.checkIn.attentionFlags[0]).toMatchObject({ reason: "missed_sessions",
      explanation: expect.any(String), supportingEvidence: { kind: "verified_absences", count: 2 } });
    for (const response of [directory, evidence]) {
      const serialized = JSON.stringify(response);
      expect(serialized).not.toContain("PRIVATE");
      expect(serialized).not.toContain("private.example.invalid");
      expect(serialized).not.toContain("private-source");
      for (const key of [...Object.keys(privateFields), "recorded_by", "eligibility_basis"]) {
        expect(serialized).not.toContain(`"${key}":`);
      }
    }
    for (const reference of enrollment.checkIn.attentionFlags[0].evidence) expect(reference.href).toBeNull();
  });
  const expectNoActivityReads = () => {
    for (const table of ["attendance", "mvp_attendance_reviews", "submissions", "reflections", "week_progress", "session_content"]) {
      expect(requests).not.toContain(table);
    }
  };
  it.each(["missing", "foreign", "staff", "test", "s00' OR '1'='1", "%"])("does not disclose guessed ID %s through the evidence action", async guessedId => {
    seedAttendance(); signInSuperAdmin();
    const profile = tables.student_tracks[0].students as Row;
    tables.student_tracks.push(...[
      { id: "foreign", program_id: "p2", is_staff: false, is_test: false },
      { id: "staff", program_id: "p1", is_staff: true, is_test: false },
      { id: "test", program_id: "p1", is_staff: false, is_test: true },
    ].map(row => ({ id: `zz-${row.id}`, student_id: row.id, program_id: row.program_id, track_slug: "a",
      students: { ...profile, id: row.id, first_name: "PRIVATE", is_staff: row.is_staff, is_test: row.is_test } })));
    const result = await loadMvpLearnerEvidence(guessedId, { programId: "p1", courseSlug: "a" });
    expect(result).toEqual({ state: "unavailable" });
    expectNoActivityReads();
  });
  it.each([
    { programId: "missing" },
    { programId: "p1", courseSlug: "missing" },
    { programId: "p1", courseSlug: "a", cohortId: "wrong-cohort" },
    { programId: ["p1", "p2"] },
    { programId: "p1", courseSlug: ["a", "b"] },
    { courseSlug: "a" },
    { programId: "p1' OR '1'='1" },
  ])("rejects altered filters %j before directory or evidence reads", async params => {
    seedAttendance(); signInSuperAdmin();
    expect(await loadMvpLearnerEvidence("s00", params)).toEqual({ state: "error" });
    const directory = await searchMvpLearners(params);
    expect(directory.ok).toBe(false);
    expect(directory).not.toHaveProperty("directory");
    expect(directory).not.toHaveProperty("summary");
    expect(requests).not.toContain("student_tracks");
    expectNoActivityReads();
  });
  it("does not treat an ID from the previous scope as membership in the new course", async () => {
    seedAttendance(); signInSuperAdmin();
    tables.student_tracks = tables.student_tracks.filter(row => !(row.student_id === "s00" && row.track_slug === "b"));
    expect((await loadMvpLearnerEvidence("s00", { programId: "p1", courseSlug: "a" })).state).toBe("ready");
    requests = [];
    expect(await loadMvpLearnerEvidence("s00", { programId: "p1", courseSlug: "b" })).toEqual({ state: "unavailable" });
    expectNoActivityReads();
  });
  it("permits valid super-admin filter changes without mixing course evidence", async () => {
    seedAttendance(); signInSuperAdmin();
    for (const courseSlug of ["a", "b"]) {
      requests = [];
      const result = await loadMvpLearnerEvidence("s00", { programId: "p1", courseSlug });
      expect(result.state).toBe("ready");
      if (result.state === "ready") {
        expect(result.evidence.enrollments).toHaveLength(1);
        expect(result.evidence.enrollments[0]).toMatchObject({ programId: "p1", courseSlug });
        expect(JSON.stringify(result)).not.toContain("PRIVATE");
      }
    }
  });
  it("does not broaden restricted loader grants when filters are omitted or altered", async () => {
    seedAttendance();
    tables.students[0].program_id = null;
    tables.staff_program_access = [{ id: "g1", student_id: "actor", program_id: "p1", role: "admin", track_slug: "a" }];
    const result = await getMvpLearnerEvidence("s00");
    expect(result?.enrollments.map(row => row.courseSlug)).toEqual(["a"]);
    requests = [];
    for (const params of [{ programId: "p2" }, { programId: "p1", courseSlug: "b" }]) {
      await expect(getMvpLearnerEvidence("s00", params)).rejects.toThrow();
      await expect(freshLearners(params)).rejects.toThrow();
    }
    expect(requests).not.toContain("student_tracks");
    expectNoActivityReads();
  });
  it("does not read evidence for an unknown or filtered-out learner", async () => {
    seedAttendance();
    expect(await getMvpLearnerEvidence("missing")).toBeNull();
    expect(await getMvpLearnerEvidence("s00", { search: "Learner25" })).toBeNull();
    expect(requests).not.toContain("attendance");
    expect(requests).not.toContain("submissions");
  });
  it("rechecks preview and program authorization for evidence", async () => {
    seedAttendance();
    await expect(getMvpLearnerEvidence("s00", { programId: "p2" })).rejects.toThrow();
    mocks.preview.mockResolvedValue(true);
    await expect(getMvpLearnerEvidence("s00")).rejects.toThrow();
    expect(requests).not.toContain("attendance");
  });
  it("rechecks status and fails closed on incomplete evidence reads", async () => {
    seedAttendance();
    expect(await getMvpLearnerEvidence("s00", { status: "on_track" })).toBeNull();
    failure = "attendance";
    await expect(getMvpLearnerEvidence("s00")).rejects.toThrow();
  });
  it("filters supported check-in statuses before pagination with accurate learner and summary counts", async () => {
    seedAttendance();
    tables.mvp_attendance_reviews[0].outcome = "absent";
    const result = await freshLearners({ status: "needs_check_in", page: "2", pageSize: "10" });
    expect(result.pagination).toMatchObject({ totalMatching: 1, page: 1 });
    expect(result.summary.totalEnrolled).toBe(1);
    expect(result.summary.needsCheckIn).toBe(1);
    expect(result.summary.sessionsHeld).toBe(2);
    // One batched, cursor-paginated read for all courses (server cap of 1 row per page, plus the empty last page).
    expect(requests.filter(table => table === "session_content")).toHaveLength(9);
    expect(result.directory[0].enrollments.map(row => row.courseSlug)).toEqual(["a"]);
    expect(result.directory[0].enrollments[0].checkIn.attentionFlags[0].reason).toBe("missed_sessions");
    expect(result.directory[0].enrollments[0].checkIn.attentionFlags[0]).toMatchObject({ learnerId: "s00", programId: "p1", courseSlug: "a",
      supportingEvidence: { kind: "verified_absences", count: 2, threshold: 2, sessions: [
        { weekNumber: 1, sessionNumber: 1, state: "verified_absent" }, { weekNumber: 2, sessionNumber: 1, state: "verified_absent" },
      ] } });
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    requests = [];
    expect((await freshLearners({ status: "on_track" })).pagination.totalMatching).toBe(0);
    requests = [];
    const unknown = await freshLearners({ status: "not_evaluated", page: "3", pageSize: "10" });
    expect(unknown.pagination.totalMatching).toBe(26);
    expect(unknown.directory).toHaveLength(6);
  });
  it("counts flagged learners across all pages once, even with multiple flagged enrollments", async () => {
    seedAttendance();
    tables.session_content.find(row => row.id === "b2")!.status = "completed";
    const reviews = tables.mvp_attendance_reviews;
    tables.mvp_attendance_reviews = ["s00", "s25"].flatMap(student_id => reviews.map(row => ({
      ...row, id: `${student_id}${row.id}`, student_id, outcome: "absent",
    })));
    for (const params of [{ page: "1", pageSize: "10" }, { page: "3", pageSize: "10" }, { sortOrder: "desc", pageSize: "25" }]) {
      requests = [];
      const result = await freshLearners(params);
      expect(result.summary).toMatchObject({ totalEnrolled: 26, needsCheckIn: 2 });
      expect(result.directory.length).toBeLessThanOrEqual(Number(params.pageSize));
    }
    requests = [];
    expect((await freshLearners({ search: "Learner25" })).summary.needsCheckIn).toBe(1);
    requests = [];
    expect((await freshLearners({ search: "Learner01" })).summary.needsCheckIn).toBe(0);
    requests = [];
    expect((await freshLearners({ status: "not_evaluated" })).summary.needsCheckIn).toBe(0);
    requests = [];
    const flagged = await freshLearners({ status: "needs_check_in" });
    expect(flagged.summary.needsCheckIn).toBe(flagged.pagination.totalMatching);
    requests = [];
    expect((await freshLearners({ search: "No match" })).summary.needsCheckIn).toBe(0);
  });
  it("keeps mismatched ownership unresolved without counting foreign evidence as presence", async () => {
    seedAttendance();
    tables.attendance = [{ id: "foreign", program_id: "p2", student_id: "s00", track: "a", week_number: 2, session_number: 1, checked_in_at: null }];
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments[0].attendance).toBeNull();
    expect(result.directory[0].enrollments[0].attendanceUnavailableReason).toContain("Historical attendance");
    expect(result.directory[0].enrollments[0].attendanceSessions).toBeNull();
  });
  it("keeps delivery caches separate for the same course in two programs", async () => {
    seedSummary();
    mocks.session.mockResolvedValue({ userId: "actor", student: { role: "super_admin" } });
    tables.track_overrides.push({ ...tables.track_overrides[0], id: "p2override", program_id: "p2" });
    tables.student_tracks.push({ ...tables.student_tracks[0], id: "p2enrollment", program_id: "p2" });
    tables.session_content.push(...tables.session_content.filter(row => row.track === "a").map(row => ({ ...row,
      id: `p2${row.id}`, program_id: "p2", status: "upcoming" })));
    const result = await freshLearners({ search: "Learner00" });
    expect(result.summary.sessionsHeld).toBe(3);
    const foreign = result.directory[0].enrollments.find(e => e.programId === "p2")!;
    expect(foreign.attendance).toEqual({ present: 0, eligibleHeld: 0 });
  });
  it.each([true, false])("uses the resolved delivery owner, with local fallback %s", async localFallback => {
    seedSummary();
    mocks.home.mockReturnValue({ slug: "two", tracks: [{ slug: "a" }] });
    if (!localFallback) tables.track_overrides.push({ ...tables.track_overrides[0], id: "owner", program_id: "p2" });
    tables.session_content.push(...tables.session_content.filter(row => row.track === "a").map(row => ({ ...row,
      id: `p2${row.id}`, program_id: "p2", status: "upcoming" })));
    const result = await freshLearners({ programId: "p1", courseSlug: "a" });
    expect(result.summary.sessionsHeld).toBe(localFallback ? 2 : 0);
  });
  it.each(["excused", "not_eligible"])("excludes %s while preserving private attendance states and unknown ratios", async state => {
    seedAttendance();
    tables.mvp_attendance_reviews[1].outcome = state === "excused" ? "excused" : "unknown";
    if (state === "not_eligible") tables.mvp_attendance_reviews[1].eligibility = "not_eligible";
    tables.mvp_attendance_reviews = tables.mvp_attendance_reviews.filter(row => row.track_slug !== "b");
    const result = await freshLearners({ search: "Learner00" });
    const [a, b] = result.directory[0].enrollments;
    expect(a.attendanceSessions).toEqual([
      { weekNumber: 1, sessionNumber: 1, state: "verified_present" },
      { weekNumber: 2, sessionNumber: 1, state },
    ]);
    expect(b.attendanceSessions).toEqual([{ weekNumber: 1, sessionNumber: 1, state: "unrecorded" }]);
    expect(a.attendance).toEqual({ present: 1, eligibleHeld: 1 });
    expect(b.attendance).toBeNull();
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    expect(JSON.stringify(result)).not.toContain("recorded_by");
  });
  it("returns separate verified course ratios using complete reviews, excluding future, optional, and upcoming sessions", async () => {
    seedAttendance();
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments.map(row => row.attendance)).toEqual([{ present: 1, eligibleHeld: 2 }, { present: 1, eligibleHeld: 1 }]);
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    expect(result.directory[0].enrollments.every(row => row.attendanceUnavailableReason === null)).toBe(true);
  });
  it.each(["missing", "conflict", "unknown", "duplicate", "future-review"])("does not invent attendance for %s evidence", async kind => {
    seedAttendance();
    const review = tables.mvp_attendance_reviews[1];
    if (kind === "missing") tables.mvp_attendance_reviews.splice(1, 1);
    if (kind === "conflict") tables.attendance = [{ id: "checkin", program_id: "p1", student_id: "s00", track: "a", week_number: 2, session_number: 1, checked_in_at: null }];
    if (kind === "unknown") review.eligibility = "unknown";
    if (kind === "duplicate") tables.mvp_attendance_reviews.push({ ...review, id: "zduplicate" });
    if (kind === "future-review") review.recorded_at = "2999-01-01T00:00:00Z";
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments[0].attendance).toBeNull();
    expect(result.directory[0].enrollments[0].attendanceUnavailableReason).toBeTruthy();
    expect(result.directory[0].enrollments[1].attendance).toEqual({ present: 1, eligibleHeld: 1 });
  });
  it("uses latest review revisions and ignores other programs, courses, and learners", async () => {
    seedAttendance();
    const review = tables.mvp_attendance_reviews[1];
    tables.mvp_attendance_reviews.push({ ...review, id: "zcorrection", revision: 2, outcome: "present" });
    tables.mvp_attendance_reviews.push({ ...review, id: "zzprivate", program_id: "p2", revision: 99 });
    tables.attendance = [{ id: "other", program_id: "p1", student_id: "other", track: "a", week_number: 2, session_number: 1, checked_in_at: null }];
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments[0].attendance).toEqual({ present: 2, eligibleHeld: 2 });
    requests = [];
    const page = await freshLearners({ page: "3", pageSize: "10" });
    expect(page.directory.every(learner => learner.enrollments.every(row => row.attendance === null))).toBe(true);
  });
  it("preserves the delivery reason and start evidence until held sessions can be evaluated", async () => {
    seedAttendance();
    tables.attendance = [{ id: "start", program_id: "p1", student_id: "s00", track: "a", week_number: 1, session_number: 1, checked_in_at: null }];
    const delivery = tables.session_content.find(row => row.id === "a2")!;
    delivery.status = null;
    const reason = "Past required sessions have missing or conflicting delivery status.";
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments[0]).toMatchObject({
      hasStartEvidence: true, attendance: null, attendanceSessions: null, attendanceUnavailableReason: reason,
    });
    expect(result.directory[0].enrollments[1].attendance).toEqual({ present: 1, eligibleHeld: 1 });
    requests = [];
    const evidence = await getMvpLearnerEvidence("s00", { programId: "p1", courseSlug: "a" });
    expect(evidence?.enrollments[0]).toMatchObject({ hasStartEvidence: true, attendanceUnavailableReason: reason });
    delivery.status = "completed";
    requests = [];
    const refreshed = await freshLearners({ search: "Learner00" });
    expect(refreshed.directory[0].enrollments[0]).toMatchObject({
      hasStartEvidence: true, attendance: { present: 1, eligibleHeld: 2 }, attendanceUnavailableReason: null,
    });
  });
  it("returns known zero held sessions while still checking recorded start evidence", async () => {
    seedAttendance();
    tables.session_content.forEach(row => { row.status = "upcoming"; });
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments[0].attendance).toEqual({ present: 0, eligibleHeld: 0 });
    expect(requests).toContain("attendance");
    expect(requests).not.toContain("mvp_attendance_reviews");
  });
  it.each(["attendance", "mvp_attendance_reviews"])("fails closed on %s read errors", async source => {
    seedAttendance(); failure = source;
    await expect(freshLearners({ search: "Learner00" })).rejects.toThrow("Unable to load complete");
  });
  it("finds conflicting check-ins on later pages and rejects partial or stalled attendance reads", async () => {
    seedAttendance();
    tables.attendance = [1, 2].map(week_number => ({ id: `check${week_number}`, program_id: "p1", student_id: "s00", track: "a", week_number, session_number: 1, checked_in_at: null }));
    const result = await freshLearners({ search: "Learner00" });
    expect(result.directory[0].enrollments[0].attendance).toBeNull();
    requests = []; failAttendanceAfter = 1;
    await expect(freshLearners({ search: "Learner00" })).rejects.toThrow("Unable to load complete learner attendance");
    requests = []; failAttendanceAfter = Infinity; ignoreAttendanceCursor = true;
    await expect(freshLearners({ search: "Learner00" })).rejects.toThrow("Learner attendance pagination did not advance");
  });
  it("scopes summary counts to search, course, and reliably linked cohort and returns zero for no matches", async () => {
    seedSummary();
    expect((await freshLearners({ search: "Learner00" })).summary).toMatchObject({ totalEnrolled: 1, sessionsHeld: 3 });
    requests = [];
    expect((await freshLearners({ programId: "p1", courseSlug: "a", cohortId: "c1" })).summary).toMatchObject({ totalEnrolled: 1, sessionsHeld: 2 });
    requests = [];
    expect((await freshLearners({ search: "No match" })).summary).toMatchObject({ totalEnrolled: 0, sessionsHeld: 0 });
    expect(requests).not.toContain("session_content");
  });
  it("evaluates the roster once per filter set so sort and page skip the evidence reads", async () => {
    seedSummary();
    const first = await getMvpLearnersData({ search: "Learner" });
    requests = [];
    const sorted = await getMvpLearnersData({ search: "Learner", sortBy: "email", sortOrder: "desc" });
    const paged = await getMvpLearnersData({ search: "Learner", page: "2" });
    expect(requests).not.toContain("student_tracks");
    expect(requests).not.toContain("session_content");
    expect(requests).not.toContain("attendance");
    expect(sorted.summary).toEqual(first.summary);
    expect(paged.pagination.page).toBe(2);
    expect(sorted.pagination.totalMatching).toBe(first.pagination.totalMatching);
  });
  it("re-evaluates for a different filter set, a different user and after a failure", async () => {
    seedSummary();
    await getMvpLearnersData({ search: "Learner00" });
    requests = [];
    await getMvpLearnersData({ search: "Learner01" });
    expect(requests).toContain("student_tracks");
    requests = [];
    mocks.session.mockResolvedValue({ userId: "other", student: { role: "super_admin" } });
    await getMvpLearnersData({ search: "Learner01" });
    expect(requests).toContain("student_tracks");
    clearLearnerEvaluationCache();
    failure = "student_tracks";
    await expect(getMvpLearnersData({ search: "Learner02" })).rejects.toThrow();
    failure = "";
    requests = [];
    await getMvpLearnersData({ search: "Learner02" });
    expect(requests).toContain("student_tracks");
  });
  it("does not read unauthorized programs or unmatched course delivery for the summary", async () => {
    seedSummary();
    tables.track_overrides.push({ ...tables.track_overrides[0], id: "secret", program_id: "p2", track_slug: "secret" });
    tables.session_content.push({ id: "secret", track: "secret", week_number: 1, status: "completed" });
    expect((await freshLearners({ programId: "p1", courseSlug: "b" })).summary).toMatchObject({ totalEnrolled: 26, sessionsHeld: 1 });
  });
  it.each(["missing", "conflicting", "incomplete", "self-paced"])("returns unavailable, not a partial total, for %s evidence", async kind => {
    seedSummary();
    if (kind === "missing") tables.session_content = tables.session_content.filter(row => row.id !== "a1");
    if (kind === "conflicting") tables.session_content.push({ ...tables.session_content[0], id: "z1", status: "upcoming" });
    if (kind === "incomplete") tables.track_overrides[0].week_summaries = [];
    if (kind === "self-paced") tables.track_overrides[0].self_paced = true;
    const { summary } = await freshLearners();
    expect(summary.totalEnrolled).toBe(26);
    expect(summary.sessionsHeld).toBeNull();
    expect(summary.sessionsHeldUnavailableReason).toBeTruthy();
  });
  it("accepts known zero and matching duplicate delivery, excluding future sessions and optional extras", async () => {
    seedSummary();
    tables.session_content.push({ ...tables.session_content[0], id: "z1" });
    expect((await freshLearners()).summary.sessionsHeld).toBe(3);
    requests = [];
    tables.session_content.forEach(row => { row.status = "upcoming"; });
    expect((await freshLearners()).summary).toMatchObject({ sessionsHeld: 0, sessionsHeldUnavailableReason: null });
  });
  it("uses canonical owner schedule overrides for shared courses", async () => {
    seedSummary();
    mocks.home.mockReturnValue({ slug: "two", tracks: [{ slug: "a" }] });
    tables.track_overrides.push({ ...tables.track_overrides[0], id: "owner", program_id: "p2", self_paced: true });
    expect((await freshLearners({ programId: "p1", courseSlug: "a" })).summary.sessionsHeld).toBeNull();
  });
  it("fails closed on duplicate schedule overrides and delivery read errors", async () => {
    seedSummary();
    tables.track_overrides.push({ ...tables.track_overrides[0], id: "zoverride" });
    await expect(freshLearners()).rejects.toThrow("Ambiguous learner session schedule");
    tables.track_overrides.pop();
    requests = []; failure = "session_content";
    await expect(freshLearners()).rejects.toThrow("Unable to verify delivered learner sessions");
  });
  it("fails closed on later delivery pages and non-advancing delivery cursors", async () => {
    seedSummary();
    failDeliveryAfter = 1;
    await expect(freshLearners()).rejects.toThrow("Unable to verify delivered learner sessions");
    requests = []; failDeliveryAfter = Infinity; ignoreDeliveryCursor = true;
    await expect(freshLearners()).rejects.toThrow("Learner session pagination did not advance");
  });
  const seedActivityLearner = () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }, { slug: "b", name: "B" }] }]);
    const students = { id: "s1", first_name: "Test", last_name: "Learner", email: null, cohort_id: null, role: "student", is_test: false, is_staff: false };
    tables.student_tracks = ["a", "b"].map(track_slug => ({ id: `e${track_slug}`, student_id: "s1", program_id: "p1", track_slug, students }));
  };
  it("returns weekly timestamp-only milestones across all source pages without mixing learners or courses", async () => {
    seedActivityLearner();
    tables.submissions = [
      { id: "s1", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 2, submitted_at: "2026-01-02T09:00:00-05:00", content: "PRIVATE" },
      { id: "s2", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 1, submitted_at: "2026-01-01T12:00:00Z" },
      { id: "s3", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 2, submitted_at: "2026-01-03T12:00:00Z" },
      { id: "s4", student_id: "other", program_id: "p1", track_slug: "a", week_number: 9, submitted_at: "2026-01-03T12:00:00Z" },
      { id: "s5", student_id: "s1", program_id: "p2", track_slug: "private", week_number: 9, submitted_at: "2026-01-03T12:00:00Z" },
    ];
    tables.reflections = [{ id: "r1", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 2, submitted_at: "2026-01-03T16:00:00+01:00", answers: "PRIVATE" }];
    tables.week_progress = [
      { id: "v1", user_id: "s1", program_id: "p1", track_slug: "a", week_number: 2, video_watched_at: "2026-01-04T12:00:00Z" },
      { id: "v2", user_id: "s1", program_id: "p1", track_slug: "b", week_number: 1, video_watched_at: "2026-01-05T12:00:00Z" },
    ];
    const [a, b] = (await freshLearners()).directory[0].enrollments;
    const none = { at: null, state: "none_recorded" };
    expect(a.weeklyMilestones).toEqual([
      { weekNumber: 1, submission: { at: "2026-01-01T12:00:00.000Z", state: "recorded" }, reflection: none, markedWatched: none },
      { weekNumber: 2, submission: { at: "2026-01-03T12:00:00.000Z", state: "recorded" },
        reflection: { at: "2026-01-03T15:00:00.000Z", state: "recorded" }, markedWatched: { at: "2026-01-04T12:00:00.000Z", state: "recorded" } },
    ]);
    expect(b.weeklyMilestones).toEqual([{ weekNumber: 1, submission: none, reflection: none, markedWatched: { at: "2026-01-05T12:00:00.000Z", state: "recorded" } }]);
    expect(JSON.stringify([a, b])).not.toContain("PRIVATE");
  });
  it.each(["bad", "2999-01-01T00:00:00Z", "2026-01-01T12:00:00"])("isolates invalid milestone timestamps to their week and source: %s", async submitted_at => {
    seedActivityLearner();
    tables.submissions = [
      { id: "s1", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 1, submitted_at },
      { id: "s2", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 2, submitted_at: "2026-01-02T12:00:00Z" },
    ];
    tables.reflections = [{ id: "r1", student_id: "s1", program_id: "p1", track_slug: "a", week_number: 1, submitted_at: "2026-01-01T12:00:00Z" }];
    const [a, b] = (await freshLearners()).directory[0].enrollments;
    expect(a.weeklyMilestones[0].submission).toEqual({ at: null, state: "unavailable" });
    expect(a.weeklyMilestones[0].reflection.state).toBe("recorded");
    expect(a.weeklyMilestones[1].submission.state).toBe("recorded");
    expect(b.weeklyMilestones).toEqual([]);
  });
  it("preserves unmapped activity and null marks without inferring completion or deadlines", async () => {
    seedActivityLearner();
    tables.submissions = [{ id: "s1", student_id: "s1", program_id: "p1", track_slug: "a", week_number: null, submitted_at: "2026-01-01T12:00:00Z" }];
    tables.week_progress = [{ id: "v1", user_id: "s1", program_id: "p1", track_slug: "a", week_number: 1, video_watched_at: null, updated_at: "2026-01-01T12:00:00Z" }];
    const a = (await freshLearners()).directory[0].enrollments[0];
    expect(a.weeklyMilestones.map(row => row.weekNumber)).toEqual([1, null]);
    expect(a.weeklyMilestones[0].markedWatched).toEqual({ at: null, state: "none_recorded" });
    expect(a.weeklyMilestones[1].submission.state).toBe("recorded");
  });
  it("returns the latest course action in UTC across complete timestamp-only source pages", async () => {
    seedActivityLearner();
    tables.submissions = [
      { id: "a1", student_id: "s1", program_id: "p1", track_slug: "a", submitted_at: "2026-01-01T09:00:00-05:00" },
      { id: "a2", student_id: "s1", program_id: "p1", track_slug: "a", submitted_at: "2026-01-02T09:00:00-05:00", content: "PRIVATE" },
      { id: "a3", student_id: "other", program_id: "p1", track_slug: "a", submitted_at: "2026-01-09T00:00:00Z" },
      { id: "a4", student_id: "s1", program_id: "p2", track_slug: "private", submitted_at: "2026-01-09T00:00:00Z" },
    ];
    tables.reflections = [{ id: "r1", student_id: "s1", program_id: "p1", track_slug: "a", submitted_at: "2026-01-03T09:00:00-05:00", answers: "PRIVATE" }];
    tables.week_progress = [
      { id: "v1", user_id: "s1", program_id: "p1", track_slug: "a", video_watched_at: "2026-01-03T16:00:00+01:00" },
      { id: "v2", user_id: "s1", program_id: "p1", track_slug: "b", video_watched_at: "2026-01-01T12:00:00Z" },
    ];
    const result = await freshLearners();
    expect(result.directory[0].enrollments.map(e => e.lastActivity)).toEqual([
      { at: "2026-01-03T15:00:00.000Z", state: "recorded" },
      { at: "2026-01-01T12:00:00.000Z", state: "recorded" },
    ]);
    expect(JSON.stringify(result.directory)).not.toContain("PRIVATE");
    expect(requests).not.toContain("attendance");
  });
  it.each(["bad", "2999-01-01T00:00:00Z", "2026-01-01T12:00:00"])("marks invalid activity unavailable without contaminating other courses: %s", async submitted_at => {
    seedActivityLearner();
    tables.submissions = [{ id: "a1", student_id: "s1", program_id: "p1", track_slug: "a", submitted_at }];
    const result = await freshLearners();
    expect(result.directory[0].enrollments.map(e => e.lastActivity.state)).toEqual(["unavailable", "none_recorded"]);
  });
  it("does not treat draft timestamps or staff changes as learner activity", async () => {
    seedActivityLearner();
    tables.submissions = [{ id: "a1", student_id: "s1", program_id: "p1", track_slug: "a", submitted_at: null, updated_at: "2026-01-01T12:00:00Z" }];
    expect((await freshLearners()).directory[0].enrollments[0].lastActivity).toEqual({ at: null, state: "none_recorded" });
  });
  it.each(["submissions", "reflections", "week_progress"])("fails rather than reporting no activity when %s cannot be read", async source => {
    seedActivityLearner(); failure = source;
    await expect(freshLearners()).rejects.toThrow("complete learner activity");
  });
  it("does not read activity when the authorized search has no matching learners", async () => {
    seedActivityLearner();
    expect((await freshLearners({ search: "no match" })).directory).toEqual([]);
    expect(requests.some(source => ["submissions", "reflections", "week_progress"].includes(source))).toBe(false);
  });
  it("batches over 100 courses without dropping enrollments or cohorts", async () => {
    serverCap = 500;
    const tracks = Array.from({ length: 101 }, (_, i) => ({ slug: `course-${String(i).padStart(3, "0")}`, name: `Course ${i}` }));
    mocks.configs.mockReturnValue([{ slug: "one", tracks }]);
    const students = { id: "s1", first_name: "Test", last_name: "Learner", email: "test@example.test", cohort_id: null, role: "student", is_test: false, is_staff: false };
    tables.student_tracks = tracks.map((track, i) => ({ id: `e${String(i).padStart(3, "0")}`, program_id: "p1", track_slug: track.slug, student_id: "s1", students }));
    tables.cohorts = tracks.map((track, i) => ({ id: `c${String(i).padStart(3, "0")}`, program_id: "p1", track_slug: track.slug, name: `Cohort ${i}`, display_name: null }));
    const result = await freshLearners();
    expect(result.directory[0].enrollments).toHaveLength(101);
    expect(result.pagination.totalMatching).toBe(1);
    expect(result.options.cohorts).toHaveLength(101);
    // Two bounded batches, each followed by an empty-page completeness check.
    expect(requests.filter(t => t === "student_tracks")).toHaveLength(4);
    expect(requests.filter(t => t === "cohorts")).toHaveLength(4);
  });
  it("rejects stuck cursors and late-page failures instead of returning partial rosters", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }] }]);
    tables.student_tracks = [{ id: "e1", program_id: "p1", track_slug: "a", student_id: "s1", students: { id: "s1", first_name: "Test", last_name: "Learner", email: null, cohort_id: null, role: "student", is_test: false, is_staff: false } }];
    ignoreRosterCursor = true;
    await expect(freshLearners()).rejects.toThrow("pagination did not advance");
    requests = []; ignoreRosterCursor = false; failRosterAfter = 1;
    await expect(freshLearners()).rejects.toThrow("complete learner directory");
  });
  it("keeps all matching cross-program enrollments without borrowing access from one course", async () => {
    mocks.configs.mockReturnValue([
      { slug: "one", tracks: [{ slug: "a", name: "A" }, { slug: "hidden", name: "Hidden" }] },
      { slug: "two", tracks: [{ slug: "b", name: "B" }, { slug: "private", name: "Private" }] },
    ]);
    tables.staff_program_access = [{ id: "g1", student_id: "actor", program_id: "p2", role: "admin", track_slug: "b" }];
    tables.hidden_courses = [{ track_slug: "hidden" }];
    tables.cohorts = [{ id: "c1", program_id: "p2", track_slug: "b", name: "Current", display_name: null }];
    const students = { id: "s1", first_name: "Test", last_name: "Learner", email: "test@example.test", cohort_id: "c1", role: "student", is_test: false, is_staff: false };
    tables.student_tracks = [
      { id: "e1", program_id: "p1", track_slug: "a", student_id: "s1", students },
      { id: "e2", program_id: "p2", track_slug: "b", student_id: "s1", students },
      { id: "e3", program_id: "p2", track_slug: "b", student_id: "s1", students },
      { id: "e4", program_id: "p2", track_slug: "private", student_id: "s1", students },
      { id: "e5", program_id: "p1", track_slug: "hidden", student_id: "s1", students },
    ];
    const run = async (params: Parameters<typeof getMvpLearnersData>[0] = {}) => { requests = []; return freshLearners(params); };
    const all = await run();
    expect(all.pagination.totalMatching).toBe(1);
    expect(all.directory[0].enrollments).toMatchObject([
      { programId: "p1", programName: "One", courseSlug: "a", courseName: "A", cohort: null, attendance: null, lastActivity: { at: null, state: "none_recorded" }, status: "not_evaluated" },
      { programId: "p2", programName: "Two", courseSlug: "b", courseName: "B", cohort: { id: "c1", name: "Current" }, attendance: null, lastActivity: { at: null, state: "none_recorded" }, status: "not_evaluated" },
    ]);
    expect(all.directory[0].enrollments.every(row => row.caughtUp.percent === null && !!row.caughtUp.unavailableReason)).toBe(true);
    expect((await run({ search: "TEST@EXAMPLE" })).directory[0].enrollments).toHaveLength(2);
    expect((await run({ programId: "p1" })).directory[0].enrollments.map(e => e.courseSlug)).toEqual(["a"]);
    expect((await run({ programId: "p2", courseSlug: "b", cohortId: "c1" })).directory[0].enrollments.map(e => e.courseSlug)).toEqual(["b"]);
    await expect(run({ programId: "p2", courseSlug: "private" })).rejects.toThrow("course is unavailable");
    // Revoking the cross-program grant removes that enrollment on the next call.
    tables.staff_program_access = [];
    expect((await run()).directory[0].enrollments.map(e => e.programId)).toEqual(["p1"]);
  });
  it("does not return a partial enrollment list when later course data fails", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }, { slug: "b", name: "B" }] }]);
    const students = { id: "s1", first_name: "Test", last_name: "Learner", email: "test@example.test", cohort_id: null, role: "student", is_test: false, is_staff: false };
    tables.student_tracks = [
      { id: "e1", program_id: "p1", track_slug: "a", student_id: "s1", students },
      { id: "e2", program_id: "p1", track_slug: "b", student_id: "s1", students: { ...students, email: "conflict@example.test" } },
    ];
    await expect(freshLearners()).rejects.toThrow("Conflicting learner profile records");
  });
  it("deduplicates before pagination, retaining every matching course and accurate counts", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }, { slug: "b", name: "B" }] }]);
    tables.student_tracks = Array.from({ length: 26 }, (_, index) => {
      const id = String(index).padStart(2, "0");
      const students = { id: `s${id}`, first_name: "Same", last_name: "Name", email: `learner${id}@example.test`, cohort_id: null, role: "student", is_test: false, is_staff: false };
      return ["a", "b"].map(track_slug => ({ id: `e${id}${track_slug}`, student_id: students.id, program_id: "p1", track_slug, students }));
    }).flat();
    // Duplicate enrollment must not create another learner or course entry.
    tables.student_tracks.push({ ...tables.student_tracks[0], id: "zzduplicate" });
    const first = await freshLearners();
    requests = [];
    const second = await freshLearners({ page: "2" });
    expect(first.directory).toHaveLength(25);
    expect(second.directory).toHaveLength(1);
    expect(first.pagination).toMatchObject({ totalMatching: 26, page: 1, totalPages: 2, start: 1, end: 25, hasNext: true });
    expect(second.pagination).toMatchObject({ totalMatching: 26, start: 26, end: 26, hasPrevious: true, hasNext: false });
    const all = [...first.directory, ...second.directory];
    expect(new Set(all.map(row => row.id)).size).toBe(26);
    expect(all.every(row => row.enrollments.length === 2)).toBe(true);
    expect(all.map(row => row.id)).toEqual(Array.from({ length: 26 }, (_, i) => `s${String(i).padStart(2, "0")}`));
    requests = [];
    const filtered = await freshLearners({ search: "learner00@", page: "999" });
    expect(filtered.pagination).toMatchObject({ page: 1, totalMatching: 1, totalPages: 1 });
    requests = [];
    const empty = await freshLearners({ search: "no match", page: "2" });
    expect(empty.pagination).toMatchObject({ page: 1, totalMatching: 0, start: 0, end: 0 });
  });
  it("searches authorized names/emails literally and returns only matching enrollments", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }, { slug: "b", name: "B" }] }]);
    const profile = { id: "s1", first_name: "Ada", last_name: "Example", email: "ada@example.test", cohort_id: "c1", role: "student", is_test: false, is_staff: false };
    tables.cohorts = [{ id: "c1", program_id: "p1", track_slug: "a", name: "One", display_name: null }];
    tables.student_tracks = [
      { id: "e1", student_id: "s1", program_id: "p1", track_slug: "a", students: profile },
      { id: "e2", student_id: "s1", program_id: "p1", track_slug: "b", students: profile },
      { id: "e3", student_id: "s2", program_id: "p2", track_slug: "a", students: { ...profile, id: "s2", first_name: "Secret" } },
      { id: "e4", student_id: "s3", program_id: "p1", track_slug: "a", students: { ...profile, id: "s3", is_test: true } },
      { id: "e5", student_id: "s4", program_id: "p1", track_slug: "a", students: { ...profile, id: "s4", is_staff: true } },
    ];
    const run = async (params: Parameters<typeof getMvpLearnersData>[0]) => { requests = []; return freshLearners(params); };
    const result = await run({ search: " ADA EXAMPLE " });
    expect(result.directory).toHaveLength(1);
    expect(result.directory[0].enrollments).toHaveLength(2);
    expect(result.directory[0].enrollments[1].cohort).toBeNull();
    expect((await run({ search: "ADA@EXAMPLE" })).directory).toHaveLength(1);
    expect((await run({ search: "%" })).directory).toEqual([]);
    expect((await run({ search: "Secret" })).directory).toEqual([]);
    const filtered = await run({ programId: "p1", courseSlug: "a", cohortId: "c1", status: "not_evaluated" });
    expect(filtered.directory[0].enrollments).toHaveLength(1);
    expect(filtered.directory[0].enrollments[0].status).toBe("not_evaluated");
    await expect(run({ programId: "p1", courseSlug: "b", cohortId: "c1" })).rejects.toThrow("cohort is unavailable");
    await expect(run({ programId: "p1", courseSlug: "secret" })).rejects.toThrow("course is unavailable");
  });
  it("rejects malformed filters and unsupported status evaluation without reading learners", async () => {
    for (const params of [{ search: ["a", "b"] }, { search: "a".repeat(201) }, { courseSlug: "a" }, { cohortId: "c1" }, { status: "invalid" }]) {
      await expect(freshLearners(params)).rejects.toThrow();
    }
    expect(requests).not.toContain("student_tracks");
  });
  it("fails closed when the roster cannot be read", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }] }]);
    failure = "student_tracks";
    await expect(freshLearners()).rejects.toThrow("complete learner directory");
  });
  it("returns only granted courses and explicitly linked cohorts, including later pages", async () => {
    tables.students[0].program_id = null;
    tables.staff_program_access = [{ id: "g1", student_id: "actor", program_id: "p2", role: "admin", track_slug: "a" }, { id: "g2", student_id: "actor", program_id: "p2", role: "instructor", track_slug: null }];
    mocks.configs.mockReturnValue([{ slug: "two", tracks: [{ slug: "a", name: "Original" }, { slug: "b", name: "Secret course" }] }]);
    tables.track_overrides = [{ id: "o1", program_id: "p2", track_slug: "a", name: "Updated" }];
    tables.cohorts = [
      { id: "c1", program_id: "p2", track_slug: "a", name: "Internal", display_name: "Public cohort" },
      { id: "c2", program_id: "p2", track_slug: "a", name: "Second", display_name: null },
      { id: "c3", program_id: "p2", track_slug: "b", name: "Secret", display_name: null },
      { id: "c4", program_id: "p1", track_slug: "a", name: "Wrong program", display_name: null },
      { id: "c5", program_id: "p2", track_slug: null, name: "Unlinked", display_name: null },
    ];
    const { options } = await freshLearners();
    expect(options.programs).toEqual([{ id: "p2", name: "Two" }]);
    expect(options.courses).toEqual([{ programId: "p2", slug: "a", name: "Updated" }]);
    expect(options.cohorts.map(c => c.id)).toEqual(["c1", "c2"]);
    expect(JSON.stringify(options)).not.toMatch(/Secret|Wrong program|Unlinked/);
    requests = [];
    expect(await getMvpLearnerFilterOptions()).toEqual(options);
    for (const table of ["student_tracks", "attendance", "submissions", "reflections", "week_progress"]) expect(requests).not.toContain(table);
  });
  it.each(["signed-out", "student", "preview"])("denies options before database reads for %s", async mode => {
    if (mode === "signed-out") mocks.session.mockResolvedValue(null);
    if (mode === "student") mocks.session.mockResolvedValue({ userId: "actor", student: { role: "student" } });
    if (mode === "preview") mocks.preview.mockResolvedValue(true);
    await expect(getMvpLearnerFilterOptions()).rejects.toThrow("Learner access is required");
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("returns empty options for an authorized staff member without program access", async () => {
    tables.students[0].program_id = null;
    expect(await getMvpLearnerFilterOptions()).toEqual({ programs: [], courses: [], cohorts: [] });
    expect(requests).not.toContain("student_tracks");
  });
  it("includes builder courses, excludes hidden courses and paginates definitions", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "hidden", name: "Hidden" }] }]);
    tables.track_overrides = [{ id: "o1", program_id: "p1", track_slug: "a", name: "Builder A" }, { id: "o2", program_id: "p1", track_slug: "b", name: "Builder B" }];
    tables.hidden_courses = [{ track_slug: "hidden" }];
    expect((await freshLearners()).options.courses.map(c => c.slug)).toEqual(["a", "b"]);
    requests = [];
    expect((await getMvpLearnerFilterOptions()).courses.map(c => c.slug)).toEqual(["a", "b"]);
    expect(requests).not.toContain("student_tracks");
  });
  it("fails closed on option lookup errors", async () => {
    mocks.configs.mockReturnValue([{ slug: "one", tracks: [{ slug: "a", name: "A" }] }]);
    for (const table of ["track_overrides", "hidden_courses", "cohorts"]) {
      requests = []; failure = table;
      await expect(freshLearners()).rejects.toThrow();
      await expect(getMvpLearnerFilterOptions()).rejects.toThrow();
    }
  });
  it("rejects signed-out, missing-profile, student and instructor access before creating a service client", async () => {
    for (const session of [null, { userId: "actor", student: null }, ...["student", "instructor"].map(role => ({ userId: "actor", student: { role } }))]) {
      mocks.session.mockResolvedValue(session);
      await expect(freshLearners()).rejects.toThrow("Learner access");
    }
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("blocks student preview even for super admins", async () => {
    mocks.preview.mockResolvedValue(true);
    for (const role of ["admin", "super_admin"]) {
      mocks.session.mockResolvedValue({ userId: "actor", student: { role } });
      await expect(freshLearners()).rejects.toThrow("Learner access");
    }
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("limits admins to home and permitted course grants, not instructor grants", async () => {
    tables.staff_program_access = [
      { id: "g1", student_id: "actor", program_id: "p2", role: "admin", track_slug: "course-a" },
      { id: "g2", student_id: "actor", program_id: "p2", role: "instructor", track_slug: null },
      { id: "g3", student_id: "other", program_id: "p2", role: "admin", track_slug: null },
    ];
    const result = await freshLearners();
    expect(result.programs.map(p => [p.id, p.courseSlugs])).toEqual([["p1", null], ["p2", ["course-a"]]]);
    expect(result.directory).toEqual([]);
    expect(requests.every(table => ["students", "staff_program_access", "programs", "track_overrides"].includes(table))).toBe(true);
  });
  it("rejects unauthorized and repeated program selections", async () => {
    await expect(freshLearners({ programId: "p2" })).rejects.toThrow("unavailable");
    await expect(freshLearners({ programId: ["p1", "p2"] })).rejects.toThrow("one program");
  });
  it("fails closed on home, grant and program lookup errors", async () => {
    for (const table of ["students", "staff_program_access", "programs"]) {
      requests = []; failure = table;
      await expect(freshLearners()).rejects.toThrow();
    }
  });
  it("returns no scope for an admin without a home or qualifying grants", async () => {
    tables.students[0].program_id = null;
    expect((await freshLearners()).programs).toEqual([]);
    expect(requests).not.toContain("programs");
  });
  it("loads all super-admin programs despite a one-row database cap and rejects nonexistent selections", async () => {
    mocks.session.mockResolvedValue({ userId: "actor", student: { role: "super_admin" } });
    expect((await freshLearners()).programs).toHaveLength(2);
    expect(requests).not.toContain("staff_program_access");
    expect((await freshLearners({ programId: "p2" })).programs.map(p => p.id)).toEqual(["p2"]);
    await expect(freshLearners({ programId: "missing" })).rejects.toThrow("unavailable");
  });
});
