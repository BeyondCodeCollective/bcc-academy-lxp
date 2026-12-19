import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  consent: vi.fn(),
}));

vi.mock("@/lib/rate-limit-action", () => ({ publicActionLimit: async () => null }));
vi.mock("@/lib/programs/server", () => ({ resolveHomeProgramSlug: async () => "catalyst" }));
vi.mock("@/lib/marketing-consent", () => ({ captureMarketingConsent: mocks.consent }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.row }) }) }),
      update: (v: Record<string, unknown>) => {
        mocks.updates.push(v);
        return { eq: async () => ({ error: null }) };
      },
    }),
  }),
}));

import { saveSeatDetails } from "./seat-details-action";

const ID = "7b1c0b3e-3b0e-4b7e-9f55-2f2f0f4f0a11";

beforeEach(() => {
  mocks.updates = [];
  mocks.consent.mockReset();
  mocks.row = {
    id: ID,
    slug: "catalyst-labs",
    email: "ana@example.com",
    track_slug: "catalyst-labs",
    first_name: null,
    last_name: null,
    answers: { Existing: "kept" },
    created_at: new Date().toISOString(),
  };
});

describe("saveSeatDetails", () => {
  it("writes ZIP to zip_code, heard_about, and age into answers without losing other answers", async () => {
    const res = await saveSeatDetails({ signupId: ID, zipCode: "30303", ageRange: "25-34", heardAbout: "Friend or family" });
    expect(res).toEqual({ ok: true });
    expect(mocks.updates).toEqual([
      { zip_code: "30303", heard_about: "Friend or family", answers: { Existing: "kept", "Age range": "25-34" } },
    ]);
  });

  it("is fine with every field blank and writes nothing", async () => {
    expect(await saveSeatDetails({ signupId: ID })).toEqual({ ok: true });
    expect(mocks.updates).toHaveLength(0);
  });

  it("rejects a bad ZIP, a bad age range, and a malformed id", async () => {
    expect((await saveSeatDetails({ signupId: ID, zipCode: "ABCDE" })).ok).toBe(false);
    expect((await saveSeatDetails({ signupId: ID, ageRange: "12" })).ok).toBe(false);
    expect((await saveSeatDetails({ signupId: "nope" })).ok).toBe(false);
  });

  it("refuses a registration older than a day", async () => {
    mocks.row = { ...mocks.row, created_at: new Date(Date.now() - 25 * 3600_000).toISOString() };
    expect((await saveSeatDetails({ signupId: ID, zipCode: "30303" })).ok).toBe(false);
    expect(mocks.updates).toHaveLength(0);
  });

  it("captures marketing consent only when ticked", async () => {
    await saveSeatDetails({ signupId: ID, marketing: { consent: false, guardian: false, dateOfBirth: null } });
    expect(mocks.consent).not.toHaveBeenCalled();
    await saveSeatDetails({ signupId: ID, marketing: { consent: true, guardian: false, dateOfBirth: "1990-01-01" } });
    expect(mocks.consent).toHaveBeenCalledWith(expect.objectContaining({ email: "ana@example.com", programSlug: "catalyst" }));
  });
});
