/* eslint-disable @typescript-eslint/no-explicit-any -- loose in-memory fake of PostgREST */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>;
const db = vi.hoisted(() => ({ rows: [] as Row[], broken: false, noContactId: false }));
const deliver = vi.hoisted(() => vi.fn());

// Minimal in-memory stand-in for the PostgREST calls the queue makes.
function table() {
  const builder = (op: "select" | "update", patch?: Row) => {
    const filters: ((r: Row) => boolean)[] = [];
    let limit = Infinity;
    let err: { message: string } | null = null;
    const run = () => {
      const hit = db.rows.filter((r) => filters.every((f) => f(r))).slice(0, limit);
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      return hit;
    };
    const b: any = {
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      is: (c: string, v: null) => (db.noContactId ? (err = { message: "column contact_id does not exist" }, b) : (filters.push((r) => (r[c] ?? null) === v), b)),
      lte: (c: string, v: string) => (filters.push((r) => r[c] <= v), b),
      order: () => b,
      limit: (n: number) => ((limit = n), b),
      select: () => b,
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (res: any) => res(err ? { data: null, error: err } : { data: run(), error: null }),
    };
    return b;
  };
  return {
    select: () => builder("select"),
    update: (patch: Row) => builder("update", patch),
    upsert: async (row: Row) => {
      if (db.broken) return { error: { message: 'relation "contact_sync_outbox" does not exist' } };
      const i = db.rows.findIndex((r) => r.destination === row.destination && r.contact_key === row.contact_key);
      if (i >= 0) Object.assign(db.rows[i], row);
      else db.rows.push({ id: `id${db.rows.length}`, ...row });
      return { error: null };
    },
  };
}
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ from: table }) }));
vi.mock("./destinations", () => ({
  DESTINATIONS: [{ name: "mailchimp", accepts: (c: any) => c.programSlug !== "bgc", deliver }],
}));

const consent = vi.hoisted(() => vi.fn());
vi.mock("./consent", () => ({ hasSyncConsent: consent }));

import { backoffMs, drainContactSync, enqueueContactSync, MAX_ATTEMPTS } from "./queue";

const later = (ms: number) => new Date(Date.now() + ms);

beforeEach(() => {
  db.rows = [];
  db.broken = false;
  db.noContactId = false;
  deliver.mockReset().mockResolvedValue({ status: "ok" });
  consent.mockReset().mockResolvedValue(true);
});

describe("enqueueContactSync", () => {
  it("queues one row per contact and destination, keyed on lowercase email", async () => {
    await enqueueContactSync({ email: "A@x.org", programSlug: "catalyst" });
    await enqueueContactSync({ email: " a@X.org ", programSlug: "catalyst" });
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({ destination: "mailchimp", contact_key: "a@x.org", status: "pending" });
  });

  it("keeps a name when a later enqueue has none, and re-arms a dead row", async () => {
    await enqueueContactSync({ email: "a@x.org", firstName: "Ada", programSlug: "catalyst" });
    db.rows[0].status = "dead";
    db.rows[0].attempts = 6;
    await enqueueContactSync({ email: "a@x.org", programSlug: "catalyst" });
    expect(db.rows[0].payload.firstName).toBe("Ada");
    expect(db.rows[0]).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("queues nothing when no destination accepts the program", async () => {
    await enqueueContactSync({ email: "a@x.org", programSlug: "bgc" });
    expect(db.rows).toHaveLength(0);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("queues nothing and delivers nothing without a recorded marketing consent", async () => {
    consent.mockResolvedValue(false);
    await enqueueContactSync({ email: "a@x.org", programSlug: "catalyst" });
    expect(db.rows).toHaveLength(0);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("stamps queued payloads as consented, and delivers nothing inline without consent when the outbox is down", async () => {
    await enqueueContactSync({ email: "a@x.org", programSlug: "catalyst" });
    expect(db.rows[0].payload.consent).toBe(true);
    db.rows = [];
    db.broken = true;
    consent.mockResolvedValue(false);
    await enqueueContactSync({ email: "b@x.org", programSlug: "catalyst" });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("delivers inline and does not throw when the outbox is unavailable", async () => {
    db.broken = true;
    await expect(enqueueContactSync({ email: "a@x.org", programSlug: "catalyst" })).resolves.toBeUndefined();
    expect(deliver).toHaveBeenCalledOnce();
  });
});

describe("drainContactSync", () => {
  const queue = async () => enqueueContactSync({ email: "a@x.org", programSlug: "catalyst" });

  it("delivers a due row once and marks it done", async () => {
    await queue();
    expect(await drainContactSync(later(1000))).toMatchObject({ claimed: 1, done: 1 });
    expect(await drainContactSync(later(1000))).toMatchObject({ claimed: 0 });
    expect(deliver).toHaveBeenCalledOnce();
    expect(db.rows[0].status).toBe("done");
  });

  it("does not deliver a row another run has leased", async () => {
    await queue();
    db.rows[0].next_attempt_at = later(60_000).toISOString();
    expect(await drainContactSync(later(1000))).toMatchObject({ claimed: 0 });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("retries a transient failure with backoff, then dead-letters at the cap", async () => {
    deliver.mockResolvedValue({ status: "retry", error: "503" });
    await queue();
    let now = later(1000);
    expect(await drainContactSync(now)).toMatchObject({ retried: 1 });
    expect(db.rows[0]).toMatchObject({ status: "pending", attempts: 1, last_error: "503" });
    expect(new Date(db.rows[0].next_attempt_at).getTime()).toBe(now.getTime() + backoffMs(1));

    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      now = new Date(now.getTime() + 7 * 3_600_000);
      await drainContactSync(now);
    }
    expect(db.rows[0]).toMatchObject({ status: "dead", attempts: MAX_ATTEMPTS });
    expect(db.rows[0].last_error).toContain("gave up");
  });

  it("dead-letters a permanent failure immediately", async () => {
    deliver.mockResolvedValue({ status: "fail", error: "400 bad email" });
    await queue();
    expect(await drainContactSync(later(1000))).toMatchObject({ dead: 1 });
    expect(db.rows[0]).toMatchObject({ status: "dead", last_error: "400 bad email" });
  });

  it("treats a thrown destination as a retry", async () => {
    deliver.mockRejectedValue(new Error("boom"));
    await queue();
    expect(await drainContactSync(later(1000))).toMatchObject({ retried: 1 });
  });
});

describe("backoffMs", () => {
  it("doubles from two minutes and caps at six hours", () => {
    expect(backoffMs(1)).toBe(120_000);
    expect(backoffMs(2)).toBe(240_000);
    expect(backoffMs(20)).toBe(6 * 3_600_000);
  });
});

describe("drainContactSync before the event-queue migration", () => {
  it("still delivers legacy rows when contact_id does not exist yet", async () => {
    await enqueueContactSync({ email: "a@x.org", programSlug: "catalyst" });
    db.noContactId = true;
    const r = await drainContactSync(later(1000));
    expect(r).toMatchObject({ claimed: 1, done: 1 });
  });
});
