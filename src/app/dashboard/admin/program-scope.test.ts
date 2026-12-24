import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Call } from "@/test-utils/supabase-mock";

// Staff of program A calling admin actions with program B's ids. The real
// guards run; only the database, session and side effects are stubbed.
const st = vi.hoisted(() => ({
  actor: { role: "admin", program_id: "progA", email: "a@example.test" },
  grants: [] as { programId: string; role: "admin" | "instructor"; trackSlug: string | null }[],
  browsed: "prog-b",
  calls: [] as Call[],
  filters: [] as { table: string; filters: Record<string, unknown> }[],
}));

const PROGRAMS = [
  { id: "progA", slug: "prog-a" },
  { id: "progB", slug: "prog-b" },
];
const TRACKS = [
  { track_slug: "a-course", program_id: "progA" },
  { track_slug: "b-course", program_id: "progB" },
];

function resolve(table: string, op: string, f: Record<string, unknown>) {
  st.filters.push({ table, filters: { ...f } });
  const pick = <T extends Record<string, unknown>>(rows: T[]) =>
    rows.filter((r) =>
      Object.entries(f).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)),
    );
  const many = <T>(rows: T[]) => ({ data: rows, error: null });
  switch (table) {
    case "programs": {
      const rows = pick(PROGRAMS);
      return "slug" in f && !Array.isArray(f.slug) ? { data: rows[0] ?? null, error: null } : many(rows);
    }
    case "track_overrides": {
      const rows = pick(TRACKS);
      return "track_slug" in f ? { data: rows[0] ?? null, error: null } : many(rows);
    }
    case "students":
      if (f.id === "u1") return { data: st.actor, error: null };
      // "b-learner" belongs wholly to program B.
      return many([{ id: "b-learner", role: "student", program_id: "progB" }]);
    case "student_tracks":
      return many([{ student_id: "b-learner", track_slug: "b-course", program_id: "progB" }]);
    case "announcements":
      return { data: { program_id: "progB", track_slug: null }, error: null };
    case "submissions":
    case "reflections":
      return { data: { program_id: "progB", track_slug: "b-course" }, error: null };
    case "instructor_flags":
      return { data: { track_slug: "b-course" }, error: null };
    case "public_survey_responses":
    case "survey_responses":
      return many(op === "select" ? [{ program_id: "progB", survey_type: "s" }] : []);
    default:
      return { data: null, error: null };
  }
}

const svc = () => ({
  ...makeSupabase(resolve, st.calls),
  storage: {
    from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://signed.example.test" }, error: null }) }),
  },
});

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/auth/program-access", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/program-access")>()),
  getProgramGrants: async () => st.grants,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
  createServiceClient: () => svc(),
}));
vi.mock("@/lib/programs/server", () => ({
  getProgram: async () => ({ slug: st.browsed, name: "Program" }),
  getProgramWithOverrides: async () => ({ tracks: [] }),
}));
vi.mock("@/lib/notifications", () => ({ notifyAnnouncement: vi.fn(), notifyFeedback: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendCertificateEmail: vi.fn() }));
vi.mock("@/lib/contacts", () => ({ captureContact: vi.fn() }));
vi.mock("@/lib/contact-sync", () => ({ enqueueContactSync: vi.fn() }));
vi.mock("@/lib/analytics/log-event", () => ({ logActivityEvent: vi.fn() }));
vi.mock("@/lib/ta-changes", () => ({
  learnerName: async () => "x",
  recordIfAssistant: async () => {},
  isAssistantOn: async () => false,
  truncate: (s: string) => s,
  changedFields: () => [],
  listPhrase: () => "",
  recordTaChange: async () => {},
  SESSION_FIELD_LABELS: {},
}));

import * as misc from "./actions-misc";
import * as tracks from "./actions-tracks";
import * as surveys from "./actions-surveys";
import * as instructor from "./instructor/actions";

const writes = () =>
  st.calls.filter((c) => c.table !== "admin_access_log" && ["insert", "update", "upsert", "delete"].includes(c.op));

beforeEach(() => {
  st.actor = { role: "admin", program_id: "progA", email: "a@example.test" };
  st.grants = [];
  st.browsed = "prog-b";
  st.calls = [];
  st.filters = [];
});

// Each entry names program B's course, learner or row, sometimes while
// claiming to act in program A.
const attacks: [string, () => Promise<unknown>][] = [
  ["addFeedback on a submission", () => misc.addFeedback({ submissionId: "s1", comment: "x" })],
  ["addFeedback on a reflection", () => misc.addFeedback({ reflectionId: "r1", comment: "x" })],
  ["createAnnouncement", () => misc.createAnnouncement({ programSlug: "prog-a", trackSlug: "b-course", message: "x", expiresAt: "2027-01-01" })],
  ["deleteAnnouncement", () => misc.deleteAnnouncement("an1")],
  ["grantCompletion", () => misc.grantCompletion("b-learner", "b-course", "prog-a")],
  ["issueCertificate, B course", () => misc.issueCertificate("b-learner", "b-course", "prog-a")],
  ["issueCertificate, B learner", () => misc.issueCertificate("b-learner", "a-course", "prog-a")],
  ["revokeCompletion", () => misc.revokeCompletion("b-learner", "b-course", "prog-a")],
  ["resendCertificateEmail", () => misc.resendCertificateEmail("b-learner", "b-course", "prog-a")],
  ["getTrackCompletions", () => misc.getTrackCompletions("b-course", "prog-a")],
  ["getCertificateEligibility", () => misc.getCertificateEligibility("b-course", "prog-a")],
  ["getActiveAnnouncements", () => misc.getActiveAnnouncements("prog-b")],
  ["assignStudentTrack, B course", () => tracks.assignStudentTrack("b-learner", "b-course", "prog-a")],
  ["assignStudentTrack, B learner", () => tracks.assignStudentTrack("b-learner", "a-course", "prog-a")],
  ["removeStudentTrack", () => tracks.removeStudentTrack("b-learner", "b-course", "prog-a")],
  ["bulkAssignTrack", () => tracks.bulkAssignTrack(["b-learner"], "a-course", "prog-a")],
  ["assignInstructorTrack", () => tracks.assignInstructorTrack("b-learner", "b-course", "prog-a")],
  ["removeInstructorTrack", () => tracks.removeInstructorTrack("b-learner", "b-course", "prog-a")],
  ["saveTrackOverview", () => tracks.saveTrackOverview("b-course", { name: "x" }, "prog-a")],
  ["getResourceOpens", () => tracks.getResourceOpens("b-course", 1)],
  ["resolveFlagAction", () => instructor.resolveFlagAction("f1", "x")],
  ["approveCheckpointAction", () => instructor.approveCheckpointAction({ studentId: "b-learner", programId: "progA", trackSlug: "b-course", key: "capstone_scored" })],
  ["revokeCheckpointAction", () => instructor.revokeCheckpointAction({ studentId: "b-learner", trackSlug: "b-course", key: "capstone_scored" })],
];

describe("program A staff against program B", () => {
  it.each(attacks)("%s is refused and writes nothing", async (_name, attack) => {
    await expect(attack()).rejects.toThrow("Not authorized");
    expect(writes()).toHaveLength(0);
  });

  it("cannot open a resume attached to another program's application", async () => {
    expect(await misc.getApplicationFileUrl("home-for-summer/x.pdf")).toMatchObject({ ok: false });
  });

  it("super admins keep full access", async () => {
    st.actor = { role: "super_admin", program_id: "progA", email: "s@example.test" };
    await expect(misc.deleteAnnouncement("an1")).resolves.toEqual({ success: true });
    await expect(tracks.assignStudentTrack("b-learner", "b-course", "prog-a")).resolves.toEqual({ success: true });
    expect(await misc.getApplicationFileUrl("home-for-summer/x.pdf")).toMatchObject({ ok: true });
  });
});

describe("survey answers follow the programs the admin runs", () => {
  const scopes = () =>
    st.filters
      .filter((q) => q.table === "survey_responses" || q.table === "public_survey_responses")
      .map((q) => q.filters.program_id);

  it("browsing a program you do not administer returns an empty scope", async () => {
    await surveys.getDashboardSurveyResponses("s");
    expect(scopes()).toEqual([[], []]);
  });

  it("ignores program ids the caller sends", async () => {
    await surveys.getDashboardAllSurveyResponses(["s"], ["progB"]);
    expect(scopes()).toEqual([[], []]);
  });

  it("an instructor grant there is not enough, an admin grant is", async () => {
    st.grants = [{ programId: "progB", role: "instructor", trackSlug: null }];
    await surveys.getDashboardSurveyStats();
    expect(scopes()).toEqual([[], []]);

    st.filters = [];
    st.grants = [{ programId: "progB", role: "admin", trackSlug: null }];
    await surveys.getDashboardSurveyStats();
    expect(scopes()).toEqual([["progB"], ["progB"]]);
  });

  it("returns no track responses for another program's course", async () => {
    expect(await surveys.getTrackSurveyResponses("s", "b-course")).toEqual([]);
    expect(scopes()).toEqual([]);
  });
});
