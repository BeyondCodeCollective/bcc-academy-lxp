import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function load() {
  vi.stubEnv("MAILCHIMP_API_KEY", "key-us21");
  vi.stubEnv("MAILCHIMP_AUDIENCE_ID", "aud1");
  vi.resetModules();
  return import("./mailchimp");
}

describe("pushMailchimpContact", () => {
  it("never subscribes a contact without the consent flag", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { pushMailchimpContact } = await load();
    expect(await pushMailchimpContact({ email: "a@x.org", programSlug: "catalyst" })).toEqual({ status: "skipped" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("subscribes a consented contact", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const { pushMailchimpContact } = await load();
    expect(await pushMailchimpContact({ email: "a@x.org", programSlug: "catalyst", consent: true })).toEqual({ status: "ok" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
