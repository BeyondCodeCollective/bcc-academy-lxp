import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, unknown> | null;
let programs: Record<string, { id: string; is_dynamic: boolean }> = {};
let actorRole = "admin";
let actorProgramId: string | null = "p-ready";

function builder(table: string) {
  const f: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  b.select = () => b;
  b.eq = (c: string, v: unknown) => ((f[c] = v), b);
  const one = (): { data: Row } => {
    if (table === "students") return { data: { role: actorRole, program_id: actorProgramId } };
    if (table === "programs") return { data: programs[f.slug as string] ?? null };
    // track_overrides: pretend the slug is taken so a request that clears the
    // program checks stops here with a recognizable error.
    return { data: { track_slug: "taken" } };
  };
  b.single = async () => one();
  b.maybeSingle = async () => one();
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
  createServiceClient: () => ({ from: builder }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/landing-pages", () => ({ ensureLandingForCourse: vi.fn() }));
vi.mock("@/lib/course-import/source", () => ({ resolveSource: vi.fn() }));
vi.mock("@/lib/course-import/file", () => ({ extractFileSource: vi.fn(), MAX_FILE_BYTES: 1 }));
vi.mock("@/lib/course-import/generate", () => ({ generateCourseDraft: vi.fn() }));
vi.mock("@/lib/course-import/hero", () => ({ resolveHeroPhoto: vi.fn(), generateCoverGraphic: vi.fn() }));

import { createCourseFromDraftAction } from "./import-actions";

const draft = {
  name: "Intro to Field Work",
  instructor: "A. Teacher",
  sessions: [{ date: "2026-12-14", time: "10:00" }],
} as never;

beforeEach(() => {
  programs = {
    "field-ready": { id: "p-ready", is_dynamic: true },
    other: { id: "p-other", is_dynamic: true },
  };
  actorRole = "admin";
  actorProgramId = "p-ready";
});

describe("createCourseFromDraftAction program authorization", () => {
  it("accepts a dynamic org from the programs table", async () => {
    const r = await createCourseFromDraftAction({ draft, programSlug: "field-ready" });
    expect(r).toEqual({ success: false, error: expect.stringContaining("already exists") });
  });

  it("rejects a slug that is not in the programs table", async () => {
    const r = await createCourseFromDraftAction({ draft, programSlug: "nope" });
    expect(r).toEqual({ success: false, error: "Invalid program." });
  });

  it("rejects a program the admin does not belong to", async () => {
    const r = await createCourseFromDraftAction({ draft, programSlug: "other" });
    expect(r).toEqual({ success: false, error: "You can only create courses in your own program." });
  });

  it("lets a super admin file into any known program", async () => {
    actorRole = "super_admin";
    actorProgramId = null;
    const r = await createCourseFromDraftAction({ draft, programSlug: "other" });
    expect(r).toEqual({ success: false, error: expect.stringContaining("already exists") });
  });
});
