import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase } from "@/test-utils/supabase-mock";

const mocks = vi.hoisted(() => ({ verifyOtp: vi.fn() }));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "learn.wearebcc.org" }) }));
vi.mock("@/lib/email", () => ({ sendSignInEmail: vi.fn() }));
vi.mock("@/lib/programs/server", () => ({
  getProgram: async () => ({ name: "BCC" }),
  resolveHomeProgramSlug: async () => null,
  fetchDynamicProgram: async () => null,
}));
vi.mock("@/lib/programs", () => ({ getHomeProgramForTrack: () => null, isProductionHost: () => false }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp: mocks.verifyOtp } }),
  createServiceClient: () => ({ ...makeSupabase(() => ({ data: [] })), auth: { admin: {} } }),
}));

import { verifyLoginCode } from "./actions";

const bad = { error: { message: "Token has expired or is invalid" } };

beforeEach(() => vi.clearAllMocks());

describe("verifyLoginCode", () => {
  it("accepts a code that only verifies as a recovery token (existing user)", async () => {
    mocks.verifyOtp.mockImplementation(async ({ type }: { type: string }) =>
      type === "recovery" ? { error: null } : bad,
    );
    const res = await verifyLoginCode({ email: "A@x.org", code: "1234 5678" });
    expect(res.ok).toBe(true);
    const types = mocks.verifyOtp.mock.calls.map((c) => c[0].type);
    expect(types).toEqual(["email", "recovery"]);
    expect(mocks.verifyOtp.mock.calls[0][0]).toMatchObject({ email: "a@x.org", token: "12345678" });
  });

  it("accepts a plain email-type code on the first try", async () => {
    mocks.verifyOtp.mockResolvedValue({ error: null });
    const res = await verifyLoginCode({ email: "a@x.org", code: "12345678" });
    expect(res.ok).toBe(true);
    expect(mocks.verifyOtp).toHaveBeenCalledTimes(1);
  });

  it("tells the user to use the newest email when every type fails", async () => {
    mocks.verifyOtp.mockResolvedValue(bad);
    const res = await verifyLoginCode({ email: "a@x.org", code: "12345678" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/newest sign-in email/);
    expect(mocks.verifyOtp).toHaveBeenCalledTimes(3);
  });
});
