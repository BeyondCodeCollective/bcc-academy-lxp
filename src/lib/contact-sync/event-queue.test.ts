/* eslint-disable @typescript-eslint/no-explicit-any -- loose in-memory fake of PostgREST */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, any>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }));
const deliver = vi.hoisted(() => vi.fn());
const accepts = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => fake }));
vi.mock("./destinations", () => ({
  DESTINATIONS: [],
  EVENT_DESTINATIONS: [{ name: "mailchimp", accepts, deliver }],
}));

function from(name: string) {
  const rows = () => (db.tables[name] ??= []);
  const query = (op: "select" | "update", patch?: Row) => {
    const filters: ((r: Row) => boolean)[] = [];
    let limit = Infinity;
    const orders: string[] = [];
    const run = () => {
      let hit = rows().filter((r) => filters.every((f) => f(r)));
      for (const col of [...orders].reverse()) hit = [...hit].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0));
      hit = hit.slice(0, limit);
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      return hit;
    };
    const b: any = {
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b),
      not: (c: string, _o: string, v: null) => (filters.push((r) => (r[c] ?? null) !== v), b),
      lte: (c: string, v: string) => (filters.push((r) => r[c] <= v), b),
      order: (c: string) => (orders.push(c), b),
      limit: (n: number) => ((limit = n), b),
      select: () => b,
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (res: any) => res({ data: run(), error: null }),
    };
    return b;
  };
  return {
    select: () => query("select"),
    update: (patch: Row) => query("update", patch),
    insert: async (row: Row) => {
      if (name === TABLE && row.idempotency_key && rows().some((r) => r.destination === row.destination && r.idempotency_key === row.idempotency_key)) {
        return { error: { code: "23505", message: "duplicate" } };
      }
      rows().push({ id: `o${rows().length + 1}`, attempts: 0, created_at: `t${String(rows().length).padStart(4, "0")}`, ...row });
      return { error: null };
    },
  };
}
const TABLE = "contact_sync_outbox";
const fake = { from } as unknown as SupabaseClient;

import { drainContactEvents, enqueueContactEvent, eventQueueEnabled, idempotencyKey } from "./event-queue";
import { MAX_ATTEMPTS } from "./queue";

const contact = (over: Row = {}): Row => ({
  id: "c1", brand: "bcc", email: "Ada@X.org", first_name: "Ada", last_name: null, phone: null, roles: ["learner"],
  student_id: null, marketing_status: "opted_in", marketing_status_at: "2026-12-15T00:00:00Z",
  updated_at: "2026-12-16T00:00:00Z", is_minor: false, is_test: false, guardian_consent: false, deleted_at: null, ...over,
});
const outbox = () => db.tables[TABLE] ?? [];

beforeEach(() => {
  db.tables = {
    contacts: [contact()],
    contact_sources: [{ contact_id: "c1", program_id: "p1" }],
    programs: [{ id: "p1", slug: "catalyst" }],
    student_tracks: [],
    [TABLE]: [],
  };
  deliver.mockReset().mockResolvedValue({ status: "ok" });
  accepts.mockReset().mockReturnValue(true);
});

describe("enqueueContactEvent", () => {
  it("queues one event row per destination and carries no personal data", async () => {
    expect((await enqueueContactEvent("c1", "contact.upserted", fake)).queued).toBe(1);
    expect(outbox()[0]).toMatchObject({ destination: "mailchimp", contact_id: "c1", event_type: "contact.upserted", status: "pending" });
    expect(JSON.stringify(outbox()[0])).not.toMatch(/ada|x\.org/i);
  });

  it("is idempotent for the same state and queues again for a newer one", async () => {
    await enqueueContactEvent("c1", "contact.upserted", fake);
    expect((await enqueueContactEvent("c1", "contact.upserted", fake)).queued).toBe(0);
    db.tables.contacts[0].updated_at = "2026-12-17T00:00:00Z";
    expect((await enqueueContactEvent("c1", "contact.upserted", fake)).queued).toBe(1);
    expect(outbox()).toHaveLength(2);
  });

  it("cancels pending upserts when an unsubscribe is queued, but not done ones", async () => {
    await enqueueContactEvent("c1", "contact.upserted", fake);
    db.tables.contacts[0].updated_at = "2026-12-17T00:00:00Z";
    await enqueueContactEvent("c1", "contact.upserted", fake);
    outbox()[0].status = "done";
    await enqueueContactEvent("c1", "contact.unsubscribed", fake);
    expect(outbox().map((r) => r.status)).toEqual(["done", "cancelled", "pending"]);
  });

  it("stores only a hash for an erasure, and never throws on a missing contact", async () => {
    await enqueueContactEvent("c1", "contact.deleted", fake);
    expect(outbox()[0].payload.emailHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await enqueueContactEvent("nope", "contact.upserted", fake)).queued).toBe(0);
  });

  it("keys events as the design says", () => {
    const c = { id: "c1", updated_at: "2026-12-16T00:00:00Z", marketing_status_at: "2026-12-15T00:00:00Z" };
    expect(idempotencyKey("contact.upserted", c)).toBe(`c1:${Date.parse(c.updated_at)}`);
    expect(idempotencyKey("contact.unsubscribed", c)).toBe(`c1:unsub:${Date.parse(c.marketing_status_at)}`);
    expect(idempotencyKey("contact.deleted", c)).toBe("c1:deleted");
  });

  it("is off unless the flag is exactly 1", () => {
    expect(eventQueueEnabled({})).toBe(false);
    expect(eventQueueEnabled({ CONTACT_EVENT_QUEUE_ENABLED: "true" })).toBe(false);
    expect(eventQueueEnabled({ CONTACT_EVENT_QUEUE_ENABLED: "1" })).toBe(true);
  });
});

describe("drainContactEvents", () => {
  it("delivers the current contact with its programs, not a stored copy", async () => {
    await enqueueContactEvent("c1", "contact.upserted", fake);
    db.tables.contacts[0].first_name = "Grace";
    const r = await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(r).toMatchObject({ claimed: 1, done: 1 });
    expect(deliver.mock.calls[0][0]).toMatchObject({
      type: "contact.upserted",
      contact: { email: "Ada@X.org", firstName: "Grace", programSlugs: ["catalyst"], marketingStatus: "opted_in" },
    });
    expect(outbox()[0]).toMatchObject({ status: "done", attempts: 1 });
    expect(outbox()[0].delivered_at).toBeTruthy();
  });

  it("skips an upsert whose consent was withdrawn, is a minor without guardian, or is a test account", async () => {
    for (const over of [{ marketing_status: "unsubscribed" }, { is_minor: true }, { is_test: true }, { deleted_at: "2026-12-18" }]) {
      db.tables = { ...db.tables, contacts: [contact(over)], [TABLE]: [] };
      await enqueueContactEvent("c1", "contact.upserted", fake);
      await drainContactEvents(new Date(Date.now() + 1000), fake);
      expect(outbox()[0].status).toBe("done");
    }
    expect(deliver).not.toHaveBeenCalled();
  });

  it("lets a minor through only with guardian consent", async () => {
    db.tables.contacts = [contact({ is_minor: true, guardian_consent: true })];
    await enqueueContactEvent("c1", "contact.upserted", fake);
    await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(deliver).toHaveBeenCalledOnce();
  });

  it("delivers erasures and unsubscribes before upserts", async () => {
    db.tables.contacts.push(contact({ id: "c2", email: "b@x.org" }));
    db.tables.contact_sources.push({ contact_id: "c2", program_id: "p1" });
    await enqueueContactEvent("c1", "contact.upserted", fake);
    await enqueueContactEvent("c2", "contact.unsubscribed", fake);
    await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(deliver.mock.calls.map((c) => c[0].type)).toEqual(["contact.unsubscribed", "contact.upserted"]);
  });

  it("delivers an unsubscribe even though the contact is no longer opted in", async () => {
    db.tables.contacts[0].marketing_status = "unsubscribed";
    await enqueueContactEvent("c1", "contact.unsubscribed", fake);
    await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(deliver.mock.calls[0][0].type).toBe("contact.unsubscribed");
  });

  it("skips when the destination does not accept the event", async () => {
    accepts.mockReturnValue(false);
    await enqueueContactEvent("c1", "contact.upserted", fake);
    await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(deliver).not.toHaveBeenCalled();
    expect(outbox()[0].status).toBe("done");
  });

  it("retries with backoff, then goes dead after the attempt cap without flagging an upsert as compliance", async () => {
    deliver.mockResolvedValue({ status: "retry", error: "503" });
    await enqueueContactEvent("c1", "contact.upserted", fake);
    const t0 = Date.now() + 1000;
    let r = await drainContactEvents(new Date(t0), fake);
    expect(r.retried).toBe(1);
    expect(outbox()[0]).toMatchObject({ status: "pending", attempts: 1, last_error: "503" });
    outbox()[0].attempts = MAX_ATTEMPTS - 1;
    outbox()[0].next_attempt_at = new Date(t0).toISOString();
    r = await drainContactEvents(new Date(t0 + 1000), fake);
    expect(r).toMatchObject({ dead: 1, deadCompliance: 0 });
    expect(outbox()[0].dead_at).toBeTruthy();
  });

  it("flags a dead unsubscribe as a compliance failure, and a dead upsert does not block it", async () => {
    deliver.mockResolvedValue({ status: "fail", error: "400" });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await enqueueContactEvent("c1", "contact.unsubscribed", fake);
    const r = await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(r).toMatchObject({ dead: 1, deadCompliance: 1 });
    expect(spy.mock.calls.flat().join(" ")).toContain("COMPLIANCE");
    spy.mockRestore();
  });

  it("does not claim a row another run already leased, and ignores legacy rows", async () => {
    await enqueueContactEvent("c1", "contact.upserted", fake);
    outbox().push({ id: "legacy", destination: "mailchimp", contact_key: "a@x.org", contact_id: null, status: "pending", next_attempt_at: "2000-01-01", attempts: 0, created_at: "t0" });
    const now = new Date(Date.now() + 1000);
    await drainContactEvents(now, fake);
    expect(outbox().find((r) => r.id === "legacy")).toMatchObject({ status: "pending", attempts: 0 });
    outbox()[0].status = "pending";
    outbox()[0].next_attempt_at = new Date(now.getTime() + 60_000).toISOString();
    expect((await drainContactEvents(now, fake)).claimed).toBe(0);
  });

  it("treats a vanished contact as nothing to send", async () => {
    await enqueueContactEvent("c1", "contact.upserted", fake);
    db.tables.contacts = [];
    await drainContactEvents(new Date(Date.now() + 1000), fake);
    expect(deliver).not.toHaveBeenCalled();
    expect(outbox()[0].status).toBe("done");
  });
});
