import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const enqueue = vi.fn(async () => {});
vi.mock("@/lib/contact-sync", () => ({ enqueueContactSync: (...a: unknown[]) => enqueue(...(a as [])) }));

import { isUnder18, mayQueue, outboxEnabled, upsertContact } from "./upsert";
import { readableContactBrands } from "./read";

type Row = { out_id: string; out_created: boolean; out_is_minor: boolean; out_status: string };

/** In-memory stand-in for the upsert_contact RPC: dedupes per (brand, lowercase email), minor flag only turns on. */
function fakeSvc(opts: { orgBySlug?: Record<string, string>; status?: string } = {}) {
  const store = new Map<string, { id: string; minor: boolean }>();
  const calls: Record<string, unknown>[] = [];
  const svc = {
    from: () => ({
      select: () => ({
        eq: (_c: string, slug: string) => ({
          maybeSingle: async () => ({ data: { org: opts.orgBySlug?.[slug] ?? null } }),
        }),
      }),
    }),
    rpc: async (_fn: string, args: Record<string, unknown>) => {
      calls.push(args);
      const key = `${args.p_brand}|${String(args.p_email).trim().toLowerCase()}`;
      const prev = store.get(key);
      const minor = (prev?.minor ?? false) || args.p_is_minor === true;
      const rec = { id: prev?.id ?? `c${store.size + 1}`, minor };
      store.set(key, rec);
      const row: Row = { out_id: rec.id, out_created: !prev, out_is_minor: minor, out_status: opts.status ?? "unknown" };
      return { data: [row], error: null };
    },
  } as unknown as SupabaseClient;
  return { svc, calls, store };
}

const base = { role: "learner" as const, source: { type: "signup" as const, table: "students", ref: "u1" } };

afterEach(() => {
  enqueue.mockClear();
  vi.unstubAllEnvs();
});

describe("upsertContact", () => {
  it("resolves brand from the program and dedupes on lowercase email within a brand", async () => {
    const { svc, store } = fakeSvc({ orgBySlug: { catalyst: "bcc", roblox: "bgc" } });
    const a = await upsertContact(svc, { ...base, email: " Ada@Example.test ", programSlug: "catalyst" });
    const b = await upsertContact(svc, { ...base, email: "ada@example.test", programSlug: "catalyst" });
    expect(a.ok && b.ok && a.id === b.id).toBe(true);
    expect(b.ok && b.created).toBe(false);
    expect(store.size).toBe(1);
  });

  it("keeps the same email in two brands as two contacts", async () => {
    const { svc, store } = fakeSvc({ orgBySlug: { catalyst: "bcc", roblox: "bgc" } });
    const a = await upsertContact(svc, { ...base, email: "x@example.test", programSlug: "catalyst" });
    const b = await upsertContact(svc, { ...base, email: "x@example.test", programSlug: "roblox" });
    expect(a.ok && b.ok && a.id !== b.id).toBe(true);
    expect(store.size).toBe(2);
  });

  it("refuses to guess a brand", async () => {
    const { svc, calls } = fakeSvc();
    const r = await upsertContact(svc, { ...base, email: "x@example.test" });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("rejects a bad email without calling the database", async () => {
    const { svc, calls } = fakeSvc();
    expect((await upsertContact(svc, { ...base, email: "nope", brand: "bcc" })).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("never throws when the database errors", async () => {
    const svc = { rpc: async () => ({ data: null, error: { message: "function missing" } }) } as unknown as SupabaseClient;
    const r = await upsertContact(svc, { ...base, email: "x@example.test", brand: "bcc" });
    expect(r).toEqual({ ok: false, error: "function missing" });
  });

  it("flags minors from date of birth and keeps the flag on later adult-looking writes", async () => {
    const { svc } = fakeSvc();
    const year = new Date().getUTCFullYear();
    const first = await upsertContact(svc, { ...base, email: "kid@example.test", brand: "bgc", dateOfBirth: `${year - 12}-01-01` });
    const second = await upsertContact(svc, { ...base, email: "kid@example.test", brand: "bgc" });
    expect(first.ok && first.isMinor).toBe(true);
    expect(second.ok && second.isMinor).toBe(true);
  });

  it("never queues a minor, even with the flag on and consent recorded", async () => {
    vi.stubEnv("CONTACTS_OUTBOX_ENABLED", "1");
    const { svc } = fakeSvc({ status: "opted_in" });
    const r = await upsertContact(svc, { ...base, email: "kid@example.test", brand: "bgc", programSlug: "roblox", isMinor: true });
    expect(r.ok && r.queued).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queues nothing while the flag is off, whatever the consent", async () => {
    const { svc } = fakeSvc({ status: "opted_in" });
    const r = await upsertContact(svc, { ...base, email: "a@example.test", brand: "bcc", programSlug: "catalyst" });
    expect(r.ok && r.queued).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("with the flag on, queues only opted-in adults", async () => {
    vi.stubEnv("CONTACTS_OUTBOX_ENABLED", "1");
    const unknown = await upsertContact(fakeSvc({ status: "unknown" }).svc, { ...base, email: "a@example.test", brand: "bcc", programSlug: "catalyst" });
    expect(unknown.ok && unknown.queued).toBe(false);
    const opted = await upsertContact(fakeSvc({ status: "opted_in" }).svc, { ...base, email: "b@example.test", brand: "bcc", programSlug: "catalyst" });
    expect(opted.ok && opted.queued).toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});

describe("helpers", () => {
  it("isUnder18 uses the birthday, not the year", () => {
    const now = new Date("2026-12-13T12:00:00Z");
    expect(isUnder18("2008-12-14", now)).toBe(true);
    expect(isUnder18("2008-12-13", now)).toBe(false);
    expect(isUnder18("garbage", now)).toBe(false);
    expect(isUnder18(null, now)).toBe(false);
  });

  it("outbox flag is off unless exactly 1", () => {
    expect(outboxEnabled({})).toBe(false);
    expect(outboxEnabled({ CONTACTS_OUTBOX_ENABLED: "true" })).toBe(false);
    expect(outboxEnabled({ CONTACTS_OUTBOX_ENABLED: "1" })).toBe(true);
  });

  it("mayQueue blocks minors, tests and non-opted-in", () => {
    expect(mayQueue({ status: "opted_in", isMinor: false, isTest: false })).toBe(true);
    expect(mayQueue({ status: "opted_in", isMinor: true, isTest: false })).toBe(false);
    expect(mayQueue({ status: "opted_in", isMinor: false, isTest: true })).toBe(false);
    expect(mayQueue({ status: "unknown", isMinor: false, isTest: false })).toBe(false);
    expect(mayQueue({ status: "suppressed", isMinor: false, isTest: false })).toBe(false);
  });

  it("only master crosses brands; others fail closed", () => {
    expect(readableContactBrands({ isMaster: true }, null)).toEqual(["bcc", "bgc"]);
    expect(readableContactBrands({ isMaster: true }, "bgc")).toEqual(["bgc"]);
    expect(readableContactBrands({ isMaster: false }, "bcc")).toEqual(["bcc"]);
    expect(readableContactBrands({ isMaster: false }, null)).toEqual([]);
  });
});
