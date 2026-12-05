import { beforeEach, describe, expect, it, vi } from "vitest";
import { getHomeProgramForTrack } from "@/lib/programs";

const USER = "11111111-0000-4000-8000-000000000001";

const mocks = vi.hoisted(() => ({
  user: null as { id: string } | null,
  studentProgramId: "prog-student" as string | null,
  enrollments: [] as { track_slug: string; program_id?: string | null }[],
  upserts: [] as { row: Record<string, unknown>; opts: unknown }[],
  upsertError: null as { message: string } | null,
}));

vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({ getSessionContext: async () => null, bustProfileCache: () => {} }));
vi.mock("@/lib/analytics/log-event", () => ({ logActivityEvent: async () => {} }));
vi.mock("@/lib/profile-promotion", () => ({ promoteProfileFields: async () => {} }));

// Chainable stand-in for the PostgREST builder. Every filter returns the builder;
// awaiting it or calling maybeSingle resolves what the test configured for the table.
function builder(table: string, scope: "auth" | "service") {
  const q: Record<string, unknown> = {};
  const self = () => q;
  for (const m of ["select", "eq", "in", "not", "limit", "update"]) q[m] = self;
  q.maybeSingle = async () => {
    if (table === "students") return { data: { program_id: mocks.studentProgramId }, error: null };
    if (table === "programs") return { data: { id: "prog-owner" }, error: null };
    if (table === "student_tracks") return { data: mocks.enrollments[0] ?? null, error: null };
    return { data: null, error: null };
  };
  q.upsert = async (row: Record<string, unknown>, opts: unknown) => {
    expect(scope, "survey_responses must be written with the learner's own session").toBe("auth");
    expect(table).toBe("survey_responses");
    mocks.upserts.push({ row, opts });
    return { error: mocks.upsertError };
  };
  q.then = (resolve: (v: unknown) => void) =>
    resolve({ data: table === "student_tracks" ? mocks.enrollments : [], error: null });
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
    from: (t: string) => builder(t, "auth"),
  }),
  createServiceClient: () => ({ from: (t: string) => builder(t, "service") }),
}));

import { saveSurveyResponse } from "./actions";

const saved = () => mocks.upserts[0]?.row as Record<string, unknown> & { responses: Record<string, unknown> };

beforeEach(() => {
  mocks.user = { id: USER };
  mocks.studentProgramId = "prog-student";
  mocks.enrollments = [];
  mocks.upserts = [];
  mocks.upsertError = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("saveSurveyResponse: submit", () => {
  it("refuses an unauthenticated caller and writes nothing", async () => {
    mocks.user = null;
    await expect(saveSurveyResponse("bcc-learner-intake", { q: "a" }, "catalyst")).rejects.toThrow(/Not authenticated/);
    expect(mocks.upserts).toHaveLength(0);
  });

  it("saves the answers against the signed-in learner, one row per learner and survey", async () => {
    await saveSurveyResponse("bcc-learner-intake", { q: "a" }, "catalyst");
    expect(mocks.upserts).toHaveLength(1);
    expect(saved()).toMatchObject({ student_id: USER, survey_type: "bcc-learner-intake" });
    expect(saved().completed_at).toEqual(expect.any(String));
    expect(saved().responses).toMatchObject({ q: "a" });
    expect(mocks.upserts[0].opts).toEqual({ onConflict: "student_id,survey_type" });
  });

  it("surfaces a database error instead of reporting success", async () => {
    mocks.upsertError = { message: "boom" };
    await expect(saveSurveyResponse("bcc-learner-intake", {}, "catalyst")).rejects.toThrow(/Save failed: boom/);
  });
});

describe("saveSurveyResponse: cohort tagging (program_variant from enrollment)", () => {
  it("tags a learner with the canonical label of their enrolled course", async () => {
    mocks.enrollments = [{ track_slug: "ai-fundamentals" }];
    await saveSurveyResponse("bcc-learner-intake", { q: "a" }, "catalyst");
    expect(saved().responses).toMatchObject({ program_variant: "AI Fundamentals", _cohort_track: "ai-fundamentals" });
  });

  it("prefers the enrollment whose home program is the one being browsed", async () => {
    const home = getHomeProgramForTrack("mass");
    expect(home?.slug, "precondition: mass is a TS-config track of atg").toBe("atg");
    expect(getHomeProgramForTrack("ai-fundamentals")?.slug, "precondition: homes differ").not.toBe("atg");
    mocks.enrollments = [{ track_slug: "ai-fundamentals" }, { track_slug: "mass" }];
    await saveSurveyResponse("bcc-learner-intake", {}, "atg");
    const name = home?.tracks.find((t) => t.slug === "mass")?.name;
    expect(saved().responses).toMatchObject({ program_variant: name, _cohort_track: "mass" });
  });

  it("keeps a cohort the survey already collected", async () => {
    mocks.enrollments = [{ track_slug: "ai-fundamentals" }];
    await saveSurveyResponse("bcc-learner-intake", { program_variant: "Home for the Summer" }, "catalyst");
    expect(saved().responses.program_variant).toBe("Home for the Summer");
    expect(saved().responses).not.toHaveProperty("_cohort_track");
  });

  it("adds no cohort tag when the learner has no enrollment", async () => {
    await saveSurveyResponse("bcc-learner-intake", { q: "a" }, "catalyst");
    expect(saved().responses).not.toHaveProperty("program_variant");
    expect(saved().responses).not.toHaveProperty("_cohort_track");
  });

  it("files a course instrument under the course the learner is taking, program and cohort", async () => {
    mocks.enrollments = [{ track_slug: "field-ready-staff-cohort", program_id: "prog-field-ready" }];
    await saveSurveyResponse("field-ready-staff-pre", { q: "a" }, "catalyst");
    expect(saved().program_id).toBe("prog-field-ready");
    expect(saved().responses).toMatchObject({ _cohort_track: "field-ready-staff-cohort" });
  });
});
