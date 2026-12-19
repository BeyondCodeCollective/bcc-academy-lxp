import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  enroll: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [{ name: "sb-x-auth-token-code-verifier", value: "v" }] }) }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { exchangeCodeForSession: async () => (mocks.user ? { data: { user: mocks.user }, error: null } : { data: {}, error: new Error("bad") }) },
  }),
}));
vi.mock("@/app/bcc/[slug]/enroll-action", () => ({ enrollInCourse: mocks.enroll }));

import { GET } from "./route";

const call = (qs: string) => GET(new Request(`https://learn.wearebcc.org/auth/callback/seat?${qs}`));

beforeEach(() => {
  mocks.enroll.mockReset().mockResolvedValue({ ok: true, enrolled: true, signupId: "sid-1" });
  mocks.user = { email: "Ana@Example.com", user_metadata: { given_name: "Ana", family_name: "Reyes", email_verified: true } };
});

describe("seat Google callback", () => {
  it("saves the seat with the Google name and sends the learner back with the registration id", async () => {
    const res = await call("code=abc&return=/bcc/catalyst-labs&session=2027-01-12");
    expect(mocks.enroll).toHaveBeenCalledWith({ slug: "catalyst-labs", firstName: "Ana", lastName: "Reyes", email: "ana@example.com", sessionId: "2027-01-12" });
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/bcc/catalyst-labs");
    expect(loc.searchParams.get("seat")).toBe("sid-1");
    expect(res.headers.get("set-cookie")).toContain("code-verifier");
  });

  it("returns with an error and saves nothing when there is no code or the exchange fails", async () => {
    expect(new URL((await call("return=/bcc/x")).headers.get("location")!).searchParams.get("seat_error")).toBe("google");
    mocks.user = null;
    expect(new URL((await call("code=abc&return=/bcc/x")).headers.get("location")!).searchParams.get("seat_error")).toBe("google");
    expect(mocks.enroll).not.toHaveBeenCalled();
  });

  it("refuses an unverified Google email", async () => {
    mocks.user = { email: "a@b.co", user_metadata: { email_verified: false } };
    await call("code=abc&return=/bcc/x");
    expect(mocks.enroll).not.toHaveBeenCalled();
  });

  it("never redirects off-site", async () => {
    const res = await call("code=abc&return=https://evil.example");
    expect(new URL(res.headers.get("location")!).origin).toBe("https://learn.wearebcc.org");
  });
});
