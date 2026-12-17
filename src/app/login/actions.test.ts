import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase } from "@/test-utils/supabase-mock";

const mocks = vi.hoisted(() => ({
  sendSignInEmail: vi.fn(async (..._a: unknown[]) => {}),
  generateLink: vi.fn(),
  signInWithOtp: vi.fn(async (..._a: unknown[]) => ({ error: null })),
  allow: [] as { track_slug: string }[],
  student: null as { role: string } | null,
  host: "bccacademy.io",
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: mocks.host }) }));
vi.mock("@/lib/email", () => ({ sendSignInEmail: mocks.sendSignInEmail }));
vi.mock("@/lib/programs/server", () => ({
  getProgram: async () => ({ name: "Catalyst" }),
  resolveHomeProgramSlug: async () => null,
  fetchDynamicProgram: async () => null,
}));
vi.mock("@/lib/programs", () => ({ getHomeProgramForTrack: () => null, isProductionHost: (h: string) => h === "bccacademy.io" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signInWithOtp: mocks.signInWithOtp } }),
  createServiceClient: () => ({
    ...makeSupabase((table) => {
      if (table === "allowed_signup_emails") return { data: mocks.allow, count: mocks.allow.length };
      if (table === "students") return { data: mocks.student };
      return { data: null };
    }),
    auth: { admin: { createUser: async () => ({}), generateLink: mocks.generateLink } },
  }),
}));

import { sendLoginLink } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_API_KEY = "re_test";
  delete process.env.LOGIN_VIA_RESEND;
  mocks.allow = [{ track_slug: "catalyst-labs" }];
  mocks.student = null;
  mocks.host = "bccacademy.io";
  mocks.generateLink.mockResolvedValue({
    data: { properties: { hashed_token: "hash123", email_otp: "123456" } },
    error: null,
  });
});

describe("sendLoginLink admission", () => {
  it("rejects an unknown email without minting a link", async () => {
    mocks.allow = [];
    const r = await sendLoginLink({ email: "stranger@example.test", origin: "https://bccacademy.io" });
    expect(r.ok).toBe(false);
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(mocks.sendSignInEmail).not.toHaveBeenCalled();
  });

  it("admits a brand-new email on the BCC learn host (open sign-up)", async () => {
    mocks.allow = [];
    mocks.host = "learn.wearebcc.org";
    const r = await sendLoginLink({ email: "new@example.test", next: "/library/series/abcdefghijk" });
    expect(r.ok).toBe(true);
    expect(mocks.generateLink).toHaveBeenCalledTimes(1);
  });

  it("still rejects an unknown email on the BGC host", async () => {
    mocks.allow = [];
    mocks.host = "learn.wearebgc.org";
    const r = await sendLoginLink({ email: "new@example.test" });
    expect(r.ok).toBe(false);
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it("normalizes email case and whitespace", async () => {
    await sendLoginLink({ email: "  Kid@Example.TEST ", origin: "https://bccacademy.io" });
    expect(mocks.generateLink.mock.calls[0][0].email).toBe("kid@example.test");
  });

  it("emails the /auth/confirm interstitial with token_hash on the request host", async () => {
    const r = await sendLoginLink({ email: "kid@example.test", origin: "https://bccacademy.io", next: "/dashboard/x" });
    expect(r).toEqual({ ok: true });
    const link = new URL((mocks.sendSignInEmail.mock.calls[0][0] as { magicLink: string }).magicLink);
    expect(link.pathname).toBe("/auth/confirm");
    expect(link.searchParams.get("token_hash")).toBe("hash123");
    expect(link.searchParams.get("email")).toBe("kid@example.test");
    expect(link.searchParams.get("next")).toBe("/dashboard/x");
  });
});

describe("sendLoginLink origin handling", () => {
  it("builds the emailed link from the server-derived host", async () => {
    await sendLoginLink({ email: "kid@example.test", origin: "https://other.example.test" });
    const { magicLink } = mocks.sendSignInEmail.mock.calls[0][0] as { magicLink: string };
    expect(new URL(magicLink).host).toBe("bccacademy.io");
  });

  it("builds the generateLink redirectTo from the server-derived host", async () => {
    await sendLoginLink({ email: "kid@example.test", origin: "https://other.example.test" });
    const redirectTo = mocks.generateLink.mock.calls[0][0].options.redirectTo as string;
    expect(new URL(redirectTo).host).toBe("bccacademy.io");
  });
});

describe("sendLoginLink captcha", () => {
  it("passes the hCaptcha token to Supabase on the OTP path", async () => {
    process.env.LOGIN_VIA_RESEND = "false";
    await sendLoginLink({ email: "kid@example.test", captchaToken: "tok_1" });
    const arg = mocks.signInWithOtp.mock.calls[0][0] as { options: { captchaToken?: string } };
    expect(arg.options.captchaToken).toBe("tok_1");
  });
});

describe("sendLoginLink hCaptcha server verification (Resend path)", () => {
  const ok = { email: "kid@example.test", captchaToken: "tok" };
  const siteverify = (success: boolean) =>
    vi.fn(async () => new Response(JSON.stringify({ success }), { status: 200 }));

  beforeEach(() => {
    process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY = "site";
    process.env.HCAPTCHA_SECRET_KEY = "secret";
  });
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY;
    delete process.env.HCAPTCHA_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  it("passes through with no verification when keys are unset", async () => {
    delete process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY;
    delete process.env.HCAPTCHA_SECRET_KEY;
    const f = siteverify(false);
    vi.stubGlobal("fetch", f);
    expect(await sendLoginLink({ email: "kid@example.test" })).toEqual({ ok: true });
    expect(f).not.toHaveBeenCalled();
    expect(mocks.sendSignInEmail).toHaveBeenCalledTimes(1);
  });

  it("sends the email after a valid token", async () => {
    const f = siteverify(true);
    vi.stubGlobal("fetch", f);
    expect(await sendLoginLink(ok)).toEqual({ ok: true });
    expect(f).toHaveBeenCalledTimes(1);
    expect(mocks.sendSignInEmail).toHaveBeenCalledTimes(1);
    expect(mocks.signInWithOtp).not.toHaveBeenCalled();
  });

  it("rejects an invalid token and sends nothing", async () => {
    vi.stubGlobal("fetch", siteverify(false));
    const r = await sendLoginLink(ok);
    expect(r.ok).toBe(false);
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(mocks.sendSignInEmail).not.toHaveBeenCalled();
    expect(mocks.signInWithOtp).not.toHaveBeenCalled();
  });

  it("rejects a missing token without calling hCaptcha", async () => {
    const f = siteverify(true);
    vi.stubGlobal("fetch", f);
    expect((await sendLoginLink({ email: "kid@example.test" })).ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(mocks.sendSignInEmail).not.toHaveBeenCalled();
  });

  it("errors without falling back to OTP when Resend fails after a valid token", async () => {
    vi.stubGlobal("fetch", siteverify(true));
    mocks.sendSignInEmail.mockRejectedValueOnce(new Error("resend down"));
    const r = await sendLoginLink(ok);
    expect(r.ok).toBe(false);
    expect(mocks.signInWithOtp).not.toHaveBeenCalled();
  });
});
