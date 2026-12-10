import { describe, expect, it, vi } from "vitest";

// redirect() throws in Next; mimic that so each page's target can be read.
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/app/dashboard/admin/actions-shared", () => ({
  requireAdmin: async () => ({ svc: {} }),
  allowedTrackSlugsForActor: async () => null,
}));

async function target(run: () => unknown): Promise<string> {
  try {
    await run();
  } catch (e) {
    return (e as Error).message.replace("REDIRECT:", "");
  }
  return "no redirect";
}

describe("old admin routes go to their final page in one hop", () => {
  it("/surveys and /surveys/all land on the Insights tab", async () => {
    const surveys = (await import("./surveys/page")).default;
    const all = (await import("./surveys/all/page")).default;
    expect(await target(() => surveys())).toBe("/dashboard/admin?tab=insights");
    expect(await target(() => all())).toBe("/dashboard/admin?tab=insights");
  });

  it("/insights and /invites land on their tabs", async () => {
    const insights = (await import("./insights/page")).default;
    const invites = (await import("./invites/page")).default;
    expect(await target(() => insights())).toBe("/dashboard/admin?tab=insights");
    expect(await target(() => invites())).toBe("/dashboard/admin?tab=students");
  });

  it("/allowlist goes straight to the People tab, keeping the course", async () => {
    const allowlist = (await import("./allowlist/page")).default;
    expect(await target(() => allowlist({ searchParams: Promise.resolve({}) }))).toBe(
      "/dashboard/admin?tab=students",
    );
    expect(await target(() => allowlist({ searchParams: Promise.resolve({ track: "ai-basics" }) }))).toBe(
      "/dashboard/admin?tab=ai-basics&view=students",
    );
  });

  it("/exit-surveys without a course opens the course picker instead of a 404", async () => {
    const exit = (await import("./exit-surveys/page")).default;
    expect(await target(() => exit({ searchParams: Promise.resolve({}) }))).toBe("/dashboard/admin");
  });

  it("/locations, /announcements and /resources each redirect in one hop", async () => {
    const locations = (await import("./locations/page")).default;
    const announcements = (await import("./announcements/page")).default;
    const resources = (await import("./resources/page")).default;
    expect(await target(() => locations())).toBe("/dashboard/admin?tab=analytics");
    expect(await target(() => announcements())).toBe("/dashboard/admin");
    expect(await target(() => resources())).toBe("/dashboard/admin");
  });

  it("the old learner-sidebar /dashboard/insights lands on Admin > Analytics", async () => {
    const overview = (await import("../insights/page")).default;
    expect(await target(() => overview())).toBe("/dashboard/admin?tab=analytics");
  });
});
