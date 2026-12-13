import { createHmac, timingSafeEqual } from "node:crypto";

// Resend signs webhooks with Svix: HMAC-SHA256 over `${id}.${timestamp}.${body}`
// keyed by the base64 part of the `whsec_...` secret. Verified by hand so this
// needs no extra dependency.

const TOLERANCE_SECONDS = 5 * 60;

export function verifyResendSignature(
  body: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export type EmailEventRow = {
  provider_event_id: string;
  type: string;
  email: string | null;
  subject: string | null;
  reason: string | null;
  occurred_at: string;
};

const TRACKED = new Set(["email.bounced", "email.complained", "email.failed", "email.suppressed"]);

/** Maps a Resend webhook payload to a row, or null for events we do not track. */
export function toEmailEventRow(svixId: string, payload: unknown): EmailEventRow | null {
  const p = payload as { type?: string; created_at?: string; data?: Record<string, unknown> } | null;
  if (!p?.type || !TRACKED.has(p.type)) return null;
  const data = p.data ?? {};
  const to = data.to;
  const email = Array.isArray(to) ? String(to[0] ?? "") : typeof to === "string" ? to : "";
  const bounce = data.bounce as { message?: string; type?: string } | undefined;
  const reason = bounce?.message ?? (typeof data.reason === "string" ? data.reason : null) ?? bounce?.type ?? null;
  const when = p.created_at ? new Date(p.created_at) : new Date();
  return {
    provider_event_id: svixId,
    type: p.type.replace("email.", ""),
    email: email || null,
    subject: typeof data.subject === "string" ? data.subject.slice(0, 200) : null,
    reason: reason ? reason.slice(0, 500) : null,
    occurred_at: (Number.isNaN(when.getTime()) ? new Date() : when).toISOString(),
  };
}
