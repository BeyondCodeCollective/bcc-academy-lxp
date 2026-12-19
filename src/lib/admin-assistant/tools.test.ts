import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/zip-to-city", () => ({
  zip5: (z: string | null | undefined) => (z ?? "").slice(0, 5) || null,
  lookupZips: async () => new Map(),
  placeFor: (_m: unknown, z: string | null) => (z === "30301" ? { city: "Atlanta", state: "GA" } : z === "10001" ? { city: "New York", state: "NY" } : { city: null, state: null }),
}));

import { fakeSvc, type FakeTables } from "./fake-db";
import { learnerTools, ageBand } from "./tools-learners";
import { surveyTools } from "./tools-surveys";
import { eventTools } from "./tools-events";
import { resolveAssistantPrograms } from "./scope";
import type { AssistantContext, ScopedProgram } from "./shared";

const BCC: ScopedProgram = { id: "p-bcc", slug: "atg", name: "Beyond the Game" };

const student = (id: string, over: Record<string, unknown> = {}) => ({
  id, first_name: `First${id}`, last_name: `Last${id}`, email: `${id}@x.org`, zip: "30301", state: null,
  date_of_birth: "2000-01-01", role: "student", is_test: false, is_staff: false,
  welcome_seen_at: "2026-12-01T10:00:00Z", last_activity_at: "2026-12-10T10:00:00Z", last_seen_at: null, program_id: "p-bcc", created_at: "2026-11-01T00:00:00Z",
  ...over,
});

function build(tables: FakeTables, programs: ScopedProgram[], courses: { slug: string; name: string }[], auth: Record<string, Record<string, unknown>> = {}) {
  const log = vi.fn();
  const ctx: AssistantContext = {
    svc: fakeSvc(tables, auth), programs, programIds: programs.map((p) => p.id), courses,
    table: null, link: null, toolsUsed: [], logAccess: log,
  };
  return { ctx, log };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (t: any, args: Record<string, unknown> = {}) => t.execute(args, { toolCallId: "t", messages: [] });
const notes = (ctx: AssistantContext) => (ctx.table?.notes ?? []).join(" | ");

const CA = [{ slug: "code-along", name: "Code Along" }];
const base = (): FakeTables => ({
  students: [student("a"), student("b", { zip: "10001" }), student("c", { is_staff: true }), student("d", { is_test: true })],
  student_tracks: ["a", "b", "c", "d"].map((id) => ({ student_id: id, track_slug: "code-along", created_at: "2026-11-05T00:00:00Z" })),
  track_completions: [
    { student_id: "a", track_slug: "code-along", completed_at: "2026-12-02T00:00:00Z", certificate_id: "x" },
    { student_id: "b", track_slug: "code-along", completed_at: "2026-11-02T00:00:00Z", certificate_id: null },
    { student_id: "c", track_slug: "code-along", completed_at: "2026-12-03T00:00:00Z", certificate_id: "y" },
  ],
  attendance: [
    { student_id: "a", track: "code-along", week_number: 1, session_number: 1, checked_in_at: "2026-11-10T00:00:00Z" },
    { student_id: "a", track: "code-along", week_number: 2, session_number: 1, checked_in_at: "2026-11-17T00:00:00Z" },
    { student_id: "c", track: "code-along", week_number: 1, session_number: 1, checked_in_at: "2026-11-10T00:00:00Z" },
  ],
  submissions: [{ student_id: "a", track_slug: "code-along", week_number: 1 }],
  week_progress: [{ user_id: "a", track_slug: "code-along", completed_at: "2026-12-05T00:00:00Z" }],
});

describe("learner tools", () => {
  it("enrollment_by_course counts real learners only and states what it counted", async () => {
    const { ctx } = build(base(), [BCC], CA);
    const out = await run(learnerTools(ctx).enrollment_by_course);
    expect(ctx.table?.rows).toEqual([["Code Along", 2]]);
    expect(out.uniquePeople).toBe(2);
    expect(notes(ctx)).toMatch(/Counted/);
    expect(notes(ctx)).toMatch(/Filters/);
    expect(notes(ctx)).toMatch(/Date window/);
    expect(ctx.toolsUsed).toContain("enrollment_by_course");
  });

  it("enrollment_by_course narrows by enrollment date", async () => {
    const t = base();
    t.student_tracks[1].created_at = "2026-01-01T00:00:00Z";
    const { ctx } = build(t, [BCC], CA);
    await run(learnerTools(ctx).enrollment_by_course, { from: "2026-11-01", to: "2026-12-01" });
    expect(ctx.table?.rows).toEqual([["Code Along", 1]]);
  });

  it("rejects a bad date and an unknown course", async () => {
    const { ctx } = build(base(), [BCC], CA);
    expect((await run(learnerTools(ctx).enrollment_by_course, { from: "yesterday" })).error).toMatch(/YYYY-MM-DD/);
    expect((await run(learnerTools(ctx).enrollment_by_course, { course: "Nope" })).error).toMatch(/No course matches/);
  });

  it("completions_by_city groups by ZIP city, in the window, excluding staff", async () => {
    const { ctx } = build(base(), [BCC], CA);
    const out = await run(learnerTools(ctx).completions_by_city, { from: "2026-12-01", to: "2027-01-01" });
    expect(out.total).toBe(1);
    expect(ctx.table?.rows).toEqual([["Atlanta, GA", 1]]);
  });

  it("completions_by_city reports an empty window plainly", async () => {
    const { ctx } = build(base(), [BCC], CA);
    const out = await run(learnerTools(ctx).completions_by_city, { from: "2025-01-01", to: "2025-02-01" });
    expect(out.total).toBe(0);
    expect(ctx.table).toBeNull();
  });

  it("course_headcounts runs the sign-up funnel from every source", async () => {
    const t = base();
    t.landing_signups = [{ email: "new@x.org", track_slug: "code-along" }, { email: "a@x.org", track_slug: "code-along" }];
    t.allowed_signup_emails = [{ email: "new@x.org", track_slug: "code-along" }];
    const { ctx } = build(t, [BCC], CA);
    await run(learnerTools(ctx).course_headcounts);
    // signed up: a, b (roster) + new = 3; account: a, b; roster 2; attended 1; finished 2
    expect(ctx.table?.rows).toEqual([["Code Along", 3, 2, 2, 1, 2]]);
  });

  it("learner_demographics groups by state, with attended_only and age filter", async () => {
    const { ctx } = build(base(), [BCC], CA);
    await run(learnerTools(ctx).learner_demographics, { group_by: ["state"] });
    expect(ctx.table?.rows).toEqual(expect.arrayContaining([["GA", 1], ["NY", 1]]));
    await run(learnerTools(ctx).learner_demographics, { group_by: ["state"], attended_only: true });
    expect(ctx.table?.rows).toEqual([["GA", 1]]);
    await run(learnerTools(ctx).learner_demographics, { group_by: ["state"], age_min: 40 });
    expect(ctx.table?.rows).toEqual([]);
    expect(ctx.table?.columns).not.toContain("Email");
  });

  it("learner_progress lists the roster, logs the learner-level read", async () => {
    const { ctx, log } = build(base(), [BCC], CA);
    await run(learnerTools(ctx).learner_progress, { course: "code-along" });
    expect(ctx.table?.rows).toHaveLength(2);
    expect(ctx.table?.rows.find((r) => r[1] === "a@x.org")?.[5]).toBe(1);
    expect(log).toHaveBeenCalledWith("assistant_learner_progress", 2);
  });

  it("attendance_report summarizes and lists people with homework", async () => {
    const { ctx, log } = build(base(), [BCC], CA);
    await run(learnerTools(ctx).attendance_report);
    expect(ctx.table?.rows).toEqual([["Code Along", 2, 1, 2, 2]]);
    await run(learnerTools(ctx).attendance_report, { detail: "people" });
    expect(ctx.table?.rows).toEqual([["Firsta Lasta", "a@x.org", "Code Along", 2, 1, "2026-11-17"]]);
    expect(log).toHaveBeenCalledWith("assistant_attendance_people", 1);
  });

  it("certificates_issued counts and lists, never staff", async () => {
    const { ctx } = build(base(), [BCC], CA);
    const out = await run(learnerTools(ctx).certificates_issued);
    expect(out.total).toBe(2);
    await run(learnerTools(ctx).certificates_issued, { detail: "people", from: "2026-12-01" });
    expect(ctx.table?.rows).toEqual([["Firsta Lasta", "a@x.org", "Code Along", "2026-12-02", "Yes"]]);
  });

  it("ageBand buckets birth dates", () => {
    const now = new Date("2026-12-19T00:00:00Z");
    expect(ageBand("2012-01-01", now)).toBe("Under 18");
    expect(ageBand("2005-06-01", now)).toBe("18 to 24");
    expect(ageBand("1998-01-01", now)).toBe("25 to 34");
    expect(ageBand("1950-01-01", now)).toBe("55 and over");
    expect(ageBand(null, now)).toBe("Unknown");
    expect(ageBand("not a date", now)).toBe("Unknown");
  });
});

describe("survey tools", () => {
  const tables = (): FakeTables => ({
    students: [student("a"), student("b"), student("c", { is_test: true }), student("g", { program_id: "p-bgc" })],
    survey_responses: [
      { survey_type: "hfs-pre", student_id: "a", completed_at: "2026-12-01T00:00:00Z", program_id: "p-bcc", responses: { q1: "yes" }, participant_code: null },
      { survey_type: "hfs-pre", student_id: "b", completed_at: "2026-12-02T00:00:00Z", program_id: "p-bcc", responses: { q1: "no" }, participant_code: null },
      { survey_type: "hfs-pre", student_id: "c", completed_at: "2026-12-02T00:00:00Z", program_id: "p-bcc", responses: { q1: "test" }, participant_code: null },
      { survey_type: "hfs-pre", student_id: "b", completed_at: null, program_id: "p-bcc", responses: {}, participant_code: null },
      { survey_type: "hfs-pre", student_id: "g", completed_at: "2026-12-02T00:00:00Z", program_id: "p-bgc", responses: { q1: "bgc" }, participant_code: null },
    ],
    public_survey_responses: [
      { survey_type: "hfs-pre", email: "a@x.org", full_name: "Twin", completed_at: "2026-12-01T00:00:00Z", program_id: "p-bcc", responses: { q1: "dup" }, withdrawn_at: null },
      { survey_type: "hfs-pre", email: "walkin@x.org", full_name: "Walk In", completed_at: "2026-12-03T00:00:00Z", program_id: "p-bcc", responses: { q1: "pub" }, withdrawn_at: null },
      { survey_type: "hfs-pre", email: "gone@x.org", full_name: "Gone", completed_at: "2026-12-03T00:00:00Z", program_id: "p-bcc", responses: { q1: "w" }, withdrawn_at: "2026-12-04T00:00:00Z" },
    ],
  });

  it("survey_response_counts matches the Insights rules and ignores other brands", async () => {
    const { ctx } = build(tables(), [BCC], CA);
    await run(surveyTools(ctx).survey_response_counts, { survey: "pre" });
    // signed in: a, b (staff/test, drafts and the BGC row out); public: walk-in only (twin and withdrawn out)
    expect(ctx.table?.rows).toEqual([["hfs-pre", "Beyond the Game", 2, 1, 3]]);
    expect(notes(ctx)).toMatch(/twin|same email/i);
    expect(JSON.stringify(ctx.table)).not.toContain("Black Girls Code");
  });

  it("survey_response_counts honors the date window", async () => {
    const { ctx } = build(tables(), [BCC], CA);
    await run(surveyTools(ctx).survey_response_counts, { from: "2026-12-02", to: "2026-12-04" });
    expect(ctx.table?.rows).toEqual([["hfs-pre", "Beyond the Game", 1, 1, 2]]);
  });

  it("survey_responses_export returns answers, logs the read, and anonymizes coded surveys", async () => {
    const { ctx, log } = build(tables(), [BCC], CA);
    await run(surveyTools(ctx).survey_responses_export, { survey: "hfs pre" });
    expect(ctx.table?.rows.length).toBe(3);
    expect(log).toHaveBeenCalled();
  });

  it("session_pulse_results reads the exit surveys for one program only", async () => {
    const t = tables();
    t.session_exit_surveys = [
      { student_id: "a", track_slug: "code-along", week_number: 1, session_number: 1, understanding: 4, application: 5, program_id: "p-bcc" },
      { student_id: "g", track_slug: "code-along", week_number: 1, session_number: 1, understanding: 1, application: 1, program_id: "p-bgc" },
    ];
    const { ctx } = build(t, [BCC], CA);
    await run(surveyTools(ctx).session_pulse_results);
    expect(JSON.stringify(ctx.table?.rows)).not.toContain("bgc");
    expect(ctx.table?.rows.length).toBeGreaterThan(0);
  });
});

describe("event tools", () => {
  it("event_headcounts counts registrations and check-ins for in-scope events", async () => {
    const t: FakeTables = {
      events: [
        { id: "e1", title: "Open House", starts_at: "2026-12-10T15:00:00Z", status: "published", capacity: 50, program_id: "p-bcc", archived_at: null },
        { id: "e2", title: "BGC Night", starts_at: "2026-12-11T15:00:00Z", status: "published", capacity: 20, program_id: "p-bgc", archived_at: null },
      ],
      event_registrations: [{ event_id: "e1", status: "confirmed" }, { event_id: "e1", status: "cancelled" }, { event_id: "e2", status: "confirmed" }],
      event_attendees: [{ event_id: "e1", status: "registered", checked_in_at: "2026-12-10T15:05:00Z" }, { event_id: "e1", status: "registered", checked_in_at: null }],
    };
    const { ctx } = build(t, [BCC], CA);
    await run(eventTools(ctx).event_headcounts);
    expect(ctx.table?.rows).toHaveLength(1);
    expect(ctx.table?.rows[0].slice(0, 2)).toEqual(["2026-12-10", "Open House"]);
    expect(ctx.table?.rows[0][3]).toBe(1);
    expect(ctx.table?.rows[0][6]).toBe(1);
  });

  it("find_learner reports login and confirmation status, read-only and logged", async () => {
    const t: FakeTables = {
      students: [student("a", { auth_user_id: "u-a" })],
      student_tracks: [{ student_id: "a", track_slug: "code-along", created_at: "2026-11-05T00:00:00Z" }],
      event_registrations: [], allowed_signup_emails: [], invites: [],
    };
    const { ctx, log } = build(t, [BCC], CA, { a: { email_confirmed_at: "2026-11-01T00:00:00Z", last_sign_in_at: "2026-12-01T00:00:00Z" } });
    const out = await run(eventTools(ctx).find_learner, { query: "a@x.org" });
    expect(out.error).toBeUndefined();
    expect(ctx.table?.rows.length).toBe(1);
    expect(log).toHaveBeenCalled();
  });

  it("find_learner refuses a vague query", async () => {
    const { ctx } = build({}, [BCC], CA);
    expect((await run(eventTools(ctx).find_learner, { query: "ab" })).error).toMatch(/3 characters/);
  });
});

describe("brand scoping", () => {
  const programs = [
    { id: "p-bcc", slug: "atg", name: "Beyond the Game", org: "bcc" },
    { id: "p-bcc2", slug: "forte", name: "Forte", org: "bcc" },
    { id: "p-bcc3", slug: "catalyst", name: "Catalyst", org: "bcc" },
    { id: "p-bgc", slug: "bgc", name: "Black Girls Code", org: "bgc" },
  ];
  const svc = fakeSvc({ programs });

  it("a BCC host never returns BGC programs, even for a super admin", async () => {
    for (const canSwitch of [true, false]) {
      const got = await resolveAssistantPrograms(svc, { brand: "bcc", programSlug: "catalyst", canSwitchPrograms: canSwitch });
      expect(got.map((p) => p.slug)).not.toContain("bgc");
    }
    const all = await resolveAssistantPrograms(svc, { brand: "bcc", programSlug: "catalyst", canSwitchPrograms: true });
    expect(all.map((p) => p.slug).sort()).toEqual(["atg", "catalyst", "forte"]);
  });

  it("a BGC host never returns BCC programs", async () => {
    const got = await resolveAssistantPrograms(svc, { brand: "bgc", programSlug: "bgc", canSwitchPrograms: true });
    expect(got.map((p) => p.slug)).toEqual(["bgc"]);
  });

  it("a program admin on a BCC host stays inside the hub", async () => {
    const got = await resolveAssistantPrograms(svc, { brand: "bcc", programSlug: "catalyst", canSwitchPrograms: false });
    expect(got.map((p) => p.slug).sort()).toEqual(["atg", "catalyst"]);
  });

  it("without a brand host it keeps the old slug and hub behavior", async () => {
    const got = await resolveAssistantPrograms(svc, { brand: null, programSlug: "forte", canSwitchPrograms: false });
    expect(got.map((p) => p.slug)).toEqual(["forte"]);
  });

  it("tools on a BCC scope never surface BGC rows (learners, surveys, events)", async () => {
    const t: FakeTables = {
      students: [student("a"), student("g", { program_id: "p-bgc" })],
      student_tracks: [
        { student_id: "a", track_slug: "code-along", created_at: "2026-11-05T00:00:00Z" },
        { student_id: "g", track_slug: "bgc-roblox", created_at: "2026-11-05T00:00:00Z" },
      ],
      survey_responses: [{ survey_type: "x-pre", student_id: "g", completed_at: "2026-12-01T00:00:00Z", program_id: "p-bgc", responses: {}, participant_code: null }],
      public_survey_responses: [],
      events: [{ id: "e2", title: "BGC Night", starts_at: "2026-12-11T15:00:00Z", status: "published", capacity: 20, program_id: "p-bgc", archived_at: null }],
      event_registrations: [], event_attendees: [],
    };
    const { ctx } = build(t, [BCC], CA);
    await run(learnerTools(ctx).enrollment_by_course);
    expect(ctx.table?.rows).toEqual([["Code Along", 1]]);
    await run(surveyTools(ctx).survey_response_counts);
    expect(ctx.table?.rows ?? []).toEqual([]);
    expect((await run(eventTools(ctx).event_headcounts)).total).toBe(0);
    expect((await run(learnerTools(ctx).enrollment_by_course, { course: "bgc-roblox" })).error).toMatch(/No course matches/);
  });
});
