import { beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({
  cover: null as string | null,
  upserts: [] as unknown[],
  requireError: null as Error | null,
  revalidate: vi.fn(),
  generate: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: st.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/course-import/hero", () => ({ generateCoverGraphic: st.generate }));
vi.mock("@/lib/landing-pages", () => ({ ensureLandingForCourse: vi.fn() }));
vi.mock("@/lib/programs", () => ({ getProgramBySlug: vi.fn(), getHomeProgramForTrack: vi.fn() }));
vi.mock("../actions-shared", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) q[m] = () => q;
  q.single = async () => ({ data: { id: "prog-1" } });
  q.maybeSingle = async () => ({ data: { name: "AI Basics", description: "Intro" } });
  q.upsert = async (row: unknown) => {
    st.upserts.push(row);
    return { error: null };
  };
  const svc = {
    from: () => q,
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://x.supabase.co/storage/v1/object/public/landing/covers/" } }) }) },
  };
  return {
    requireManager: async () => {
      if (st.requireError) throw st.requireError;
      return { svc };
    },
    resolveProgramForActor: async () => "prog-1",
    assertTrackInActorProgram: async () => undefined,
  };
});

import { generateCoverPreviewAction, saveGeneratedCoverAction } from "./actions";

beforeEach(() => {
  st.upserts = [];
  st.requireError = null;
  st.revalidate.mockClear();
  st.generate.mockReset();
});

describe("generateCoverPreviewAction", () => {
  it("returns the generated URL and changes nothing on the course", async () => {
    st.generate.mockResolvedValue("https://x.supabase.co/storage/v1/object/public/landing/covers/a.webp");
    const res = await generateCoverPreviewAction("catalyst", "ai-basics");
    expect(res).toEqual({ success: true, url: expect.stringContaining("/covers/a.webp") });
    expect(st.generate).toHaveBeenCalledOnce();
    expect(st.upserts).toHaveLength(0);
    expect(st.revalidate).not.toHaveBeenCalled();
  });

  it("gives a plain message when the gateway fails", async () => {
    st.generate.mockResolvedValue(null);
    const res = await generateCoverPreviewAction("catalyst", "ai-basics");
    expect(res.success).toBe(false);
    expect(st.upserts).toHaveLength(0);
  });

  it("does not generate for someone who is not an admin or is previewing as a student", async () => {
    st.requireError = new Error("Exit student preview to make changes.");
    await expect(generateCoverPreviewAction("catalyst", "ai-basics")).rejects.toThrow("Exit student preview");
    expect(st.generate).not.toHaveBeenCalled();
  });
});

describe("saveGeneratedCoverAction", () => {
  it("saves an accepted cover and revalidates", async () => {
    const url = "https://x.supabase.co/storage/v1/object/public/landing/covers/a.webp";
    expect(await saveGeneratedCoverAction("catalyst", "ai-basics", url)).toEqual({ success: true });
    expect(st.upserts).toEqual([{ program_id: "prog-1", track_slug: "ai-basics", cover_image_url: url }]);
    expect(st.revalidate).toHaveBeenCalled();
  });

  it("refuses a URL that did not come from cover generation", async () => {
    const res = await saveGeneratedCoverAction("catalyst", "ai-basics", "https://evil.example/a.png");
    expect(res.success).toBe(false);
    expect(st.upserts).toHaveLength(0);
  });

  it("is blocked while previewing as a student", async () => {
    st.requireError = new Error("Exit student preview to make changes.");
    await expect(saveGeneratedCoverAction("catalyst", "ai-basics", "x")).rejects.toThrow();
    expect(st.upserts).toHaveLength(0);
  });
});
