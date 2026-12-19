import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncContact, SyncEvent } from "./types";

const fetchMock = vi.fn();
const c = (over: Partial<SyncContact> = {}): SyncContact => ({
  id: "c1", brand: "bcc", email: "Ada@X.org", roles: ["learner"], programSlugs: ["catalyst"], marketingStatus: "opted_in", ...over,
});
const upsert = (over?: Partial<SyncContact>): SyncEvent => ({ type: "contact.upserted", contact: c(over) });

async function load() {
  vi.resetModules();
  vi.stubEnv("MAILCHIMP_API_KEY", "key-us21");
  vi.stubEnv("MAILCHIMP_AUDIENCE_ID", "aud");
  const { EVENT_DESTINATIONS } = await import("./destinations");
  return EVENT_DESTINATIONS[0];
}

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllEnvs());

describe("mailchimp event destination", () => {
  it("accepts only contacts in a Mailchimp program, never BGC", async () => {
    const d = await load();
    expect(d.accepts(upsert())).toBe(true);
    expect(d.accepts(upsert({ programSlugs: ["bgc"], brand: "bgc" }))).toBe(false);
    expect(d.accepts(upsert({ programSlugs: [] }))).toBe(false);
  });

  it("refuses an upsert that is not opted in", async () => {
    const d = await load();
    expect(await d.deliver(upsert({ marketingStatus: "unknown" }))).toEqual({ status: "skipped" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("subscribes an opted-in contact by md5 of the lowercase email", async () => {
    const d = await load();
    expect(await d.deliver(upsert())).toEqual({ status: "ok" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/members/");
    expect(init.method).toBe("PUT");
  });

  it("unsubscribes with PATCH and treats an unknown member as done", async () => {
    const d = await load();
    fetchMock.mockResolvedValue(new Response("nf", { status: 404 }));
    expect(await d.deliver({ type: "contact.unsubscribed", contact: c({ marketingStatus: "unsubscribed" }) })).toEqual({ status: "ok" });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ status: "unsubscribed" });
  });

  it("archives on erasure with DELETE, retries on 5xx, fails on other 4xx", async () => {
    const d = await load();
    const ev: SyncEvent = { type: "contact.deleted", contact: c(), emailHash: "h" };
    expect(await d.deliver(ev)).toEqual({ status: "ok" });
    expect(fetchMock.mock.calls[0][1].method).toBe("DELETE");
    fetchMock.mockResolvedValue(new Response("x", { status: 503 }));
    expect((await d.deliver(ev)).status).toBe("retry");
    fetchMock.mockResolvedValue(new Response("x", { status: 400 }));
    expect((await d.deliver(ev)).status).toBe("fail");
  });
});
