import { afterEach, describe, expect, it, vi } from "vitest";
import { contactCountRows } from "./contact-count";

describe("contactCountRows", () => {
  const ok = (count: number) => ({ status: "ok" as const, count });
  it("is quiet within the threshold", () => {
    expect(contactCountRows({ supabase: 100, mailchimp: ok(97), pending: 3, dead: 0 })).toEqual([]);
  });
  it("reports missing contacts", () => {
    const [r] = contactCountRows({ supabase: 100, mailchimp: ok(80), pending: 0, dead: 0 });
    expect(r.label).toContain("20 missing from Mailchimp");
  });
  it("reports extras in Mailchimp", () => {
    const [r] = contactCountRows({ supabase: 10, mailchimp: ok(40), pending: 0, dead: 0 });
    expect(r.label).toContain("30 extra in Mailchimp");
  });
  it("reports dead and a large pending backlog", () => {
    const keys = contactCountRows({ supabase: 5, mailchimp: ok(5), pending: 60, dead: 2 }).map((r) => r.key);
    expect(keys).toEqual(["contact-count|dead", "contact-count|pending"]);
  });
  it("reports not configured and API errors without throwing", () => {
    expect(contactCountRows({ supabase: 5, mailchimp: { status: "not_configured" }, pending: 0, dead: 0 })[0].key).toBe("contact-count|not-configured");
    expect(contactCountRows({ supabase: 5, mailchimp: { status: "error", error: "401" }, pending: 0, dead: 0 })[0].key).toBe("contact-count|mailchimp-error");
  });
});

describe("fetchMailchimpMemberCount", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const load = async (env: boolean) => {
    vi.resetModules();
    vi.stubEnv("MAILCHIMP_API_KEY", env ? "key-us21" : "");
    vi.stubEnv("MAILCHIMP_AUDIENCE_ID", env ? "aud1" : "");
    return (await import("@/lib/mailchimp")).fetchMailchimpMemberCount;
  };
  it("is not_configured without env and never calls fetch", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await (await load(false))()).toEqual({ status: "not_configured" });
    expect(f).not.toHaveBeenCalled();
  });
  it("reads member_count with a GET", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ stats: { member_count: 42 } }) });
    vi.stubGlobal("fetch", f);
    expect(await (await load(true))()).toEqual({ status: "ok", count: 42 });
    expect(f.mock.calls[0][0]).toContain("us21.api.mailchimp.com/3.0/lists/aud1");
    expect(f.mock.calls[0][1].method).toBeUndefined();
  });
  it("returns an error on HTTP failure or network throw", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => "no" }));
    expect((await (await load(true))()).status).toBe("error");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    expect((await (await load(true))()).status).toBe("error");
  });
});
