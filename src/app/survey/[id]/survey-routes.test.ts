import { beforeEach, describe, expect, it, vi } from "vitest";

// Route rules for surveys:
//   /dashboard/survey/<id>  needs an account (enrolled learners and staff)
//   /survey/<id>            is public, for people with no account
// Surveys that belong to enrolled learners must not be answerable anonymously.

const mocks = vi.hoisted(() => ({
  claims: null as { sub?: string } | null,
  completedAt: null as string | null,
}));

class Redirect extends Error {
  constructor(public to: string) { super(`REDIRECT:${to}`); }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Redirect(to); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("@/lib/programs/server", () => ({
  getProgram: async () => ({ slug: "catalyst", organization: "BCC", surveys: [] }),
}));
vi.mock("@/lib/supabase/server", () => ({
  isSupabaseConfigured: () => true,
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: mocks.claims ? { claims: mocks.claims } : null }) },
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "not"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: mocks.completedAt ? { responses: {}, completed_at: mocks.completedAt } : null });
      return q;
    },
  }),
}));
// Page bodies are UI; only the routing decisions are under test.
vi.mock("@/components/survey-wizard", () => ({ SurveyWizard: () => null }));
vi.mock("@/components/text-scale-toggle", () => ({ TextScaleToggle: () => null }));
vi.mock("@/components/read-aloud-button", () => ({ ReadAloudButton: () => null }));
vi.mock("./survey-complete", () => ({ SurveyComplete: () => null }));
vi.mock("./public-network-plus-survey", () => ({ PublicNetworkPlusSurvey: () => null }));
vi.mock("./public-workshop-survey", () => ({ PublicWorkshopSurvey: () => null }));
vi.mock("./public-learner-intake", () => ({ PublicLearnerIntake: () => null }));
vi.mock("./public-pre-survey", () => ({ PublicPreSurvey: () => null }));
vi.mock("./public-post-survey", () => ({ PublicPostSurvey: () => null }));
vi.mock("./public-impact-survey", () => ({ PublicImpactSurvey: () => null }));
vi.mock("./public-cyberdeck-pre", () => ({ PublicCyberdeckPre: () => null }));
vi.mock("./public-cyberdeck-post", () => ({ PublicCyberdeckPost: () => null }));
vi.mock("./public-bgc-participant-survey", () => ({ PublicBgcParticipantSurvey: () => null }));
vi.mock("./public-field-ready-lab", () => ({ PublicFieldReadyLab: () => null }));

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const redirectsTo = async (run: () => Promise<unknown>) => {
  try { await run(); } catch (e) { if (e instanceof Redirect) return e.to; throw e; }
  return null;
};

beforeEach(() => {
  mocks.claims = null;
  mocks.completedAt = null;
});

describe("public /survey/<id>", () => {
  it("sends survey ids that belong to enrolled learners to the signed-in route", async () => {
    const { default: Page } = await import("./page");
    for (const id of ["security-plus-midpoint", "security-plus-post", "mass-fall-2026-post", "mass-sept-2026-post"]) {
      expect(await redirectsTo(() => Page(params(id))), id).toBe(`/dashboard/survey/${id}`);
    }
  });

  it("renders a public survey for a visitor with no account, without redirecting", async () => {
    const { default: Page } = await import("./page");
    expect(await redirectsTo(() => Page(params("bcc-learner-intake")))).toBeNull();
  });

  it("404s an id it does not know", async () => {
    const { default: Page } = await import("./page");
    await expect(Page(params("not-a-survey"))).rejects.toThrow("NOT_FOUND");
  });
});

describe("signed-in /dashboard/survey/<id>", () => {
  it("sends a visitor with no session to the front door", async () => {
    const { default: Page } = await import("../../dashboard/survey/[id]/page");
    expect(await redirectsTo(() => Page(params("bcc-learner-intake")))).toBe("/");
  });

  it("renders for a signed-in learner", async () => {
    mocks.claims = { sub: "11111111-0000-4000-8000-000000000001" };
    const { default: Page } = await import("../../dashboard/survey/[id]/page");
    expect(await redirectsTo(() => Page(params("bcc-learner-intake")))).toBeNull();
  });

  it("bounces an unknown id to the dashboard", async () => {
    mocks.claims = { sub: "11111111-0000-4000-8000-000000000001" };
    const { default: Page } = await import("../../dashboard/survey/[id]/page");
    expect(await redirectsTo(() => Page(params("not-a-survey")))).toBe("/dashboard");
  });
});
