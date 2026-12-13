import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const upserts: Record<string, unknown>[] = [];
const fail = vi.hoisted(() => ({ error: null as null | { code: string; message: string } }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: () => ({ upsert: async (r: Record<string, unknown>) => (upserts.push(r), { error: fail.error }) }) }),
}));

import { POST } from "./route";

const SECRET = "whsec_" + Buffer.from("test-secret").toString("base64");
const sign = (id: string, ts: string, body: string) =>
  "v1," + createHmac("sha256", Buffer.from("test-secret")).update(`${id}.${ts}.${body}`).digest("base64");

const send = (payload: unknown, opts: { sig?: string; ts?: string } = {}) => {
  const body = JSON.stringify(payload);
  const ts = opts.ts ?? String(Math.floor(Date.now() / 1000));
  return POST(new Request("https://x/api/resend/webhook", {
    method: "POST",
    body,
    headers: { "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": opts.sig ?? sign("msg_1", ts, body) },
  }));
};
const bounce = { type: "email.bounced", created_at: "2026-12-12T10:00:00Z", data: { to: ["a@x.org"], subject: "Hi", bounce: { message: "mailbox full" } } };

beforeEach(() => {
  upserts.length = 0;
  fail.error = null;
  vi.unstubAllEnvs();
  vi.stubEnv("RESEND_WEBHOOK_SECRET", SECRET);
});

describe("resend webhook", () => {
  it("refuses everything when no secret is set", async () => {
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
    expect((await send(bounce)).status).toBe(503);
  });
  it("rejects a bad signature and a stale timestamp", async () => {
    expect((await send(bounce, { sig: "v1,AAAA" })).status).toBe(401);
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    const body = JSON.stringify(bounce);
    expect((await send(bounce, { ts: old, sig: sign("msg_1", old, body) })).status).toBe(401);
    expect(upserts).toHaveLength(0);
  });
  it("stores a signed bounce", async () => {
    expect((await send(bounce)).status).toBe(200);
    expect(upserts[0]).toMatchObject({ provider_event_id: "msg_1", type: "bounced", email: "a@x.org", reason: "mailbox full" });
  });
  it("ignores events it does not track", async () => {
    expect((await (await send({ type: "email.delivered", data: {} })).json()).ignored).toBe(true);
    expect(upserts).toHaveLength(0);
  });
  it("returns 200 when email_events does not exist yet", async () => {
    fail.error = { code: "42P01", message: 'relation "public.email_events" does not exist' };
    const res = await send(bounce);
    expect(res.status).toBe(200);
    expect((await res.json()).recorded).toBe(false);
  });
  it("still returns 500 for other database errors so Resend retries", async () => {
    fail.error = { code: "XX000", message: "boom" };
    expect((await send(bounce)).status).toBe(500);
  });
});
