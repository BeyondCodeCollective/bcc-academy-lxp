import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { EVENT_DESTINATIONS } from "./destinations";
import { consentAllowsSync, type ConsentRow } from "./consent";
import { backoffMs, MAX_ATTEMPTS } from "./queue";
import type { DeliveryResult, EventDestination, SyncContact, SyncEvent } from "./types";

// Event queue (design section 3). One outbox row per event and destination. Event
// rows are the ones with contact_id set; legacy rows (contact_id null) belong to
// drainContactSync. The whole path is dark unless CONTACT_EVENT_QUEUE_ENABLED is "1".
const TABLE = "contact_sync_outbox";
const BATCH = 25;
const LEASE_MS = 5 * 60_000;

export type EventType = SyncEvent["type"];

export function eventQueueEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CONTACT_EVENT_QUEUE_ENABLED === "1";
}

/** Unsubscribe and erasure outrank an upsert. Alphabetical order already gives deleted, unsubscribed, upserted. */
export const EVENT_PRIORITY: Record<EventType, number> = {
  "contact.deleted": 0,
  "contact.unsubscribed": 1,
  "contact.upserted": 2,
};

const COLUMNS =
  "id,brand,email,first_name,last_name,phone,roles,student_id,marketing_status,marketing_status_at,updated_at,is_minor,is_test,guardian_consent,deleted_at";

type ContactDb = ConsentRow & {
  id: string;
  brand: "bcc" | "bgc";
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  roles: string[] | null;
  student_id: string | null;
  marketing_status: SyncContact["marketingStatus"];
  marketing_status_at: string | null;
  updated_at: string;
};

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0);

export const emailHash = (email: string) =>
  createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");

/** Idempotency key: the same state twice is a no-op, a newer state is a new event. */
export function idempotencyKey(type: EventType, c: Pick<ContactDb, "id" | "updated_at" | "marketing_status_at">): string {
  if (type === "contact.upserted") return `${c.id}:${ms(c.updated_at)}`;
  if (type === "contact.unsubscribed") return `${c.id}:unsub:${ms(c.marketing_status_at)}`;
  return `${c.id}:deleted`;
}

/**
 * Queue an event for every destination. Never throws: a queue miss must not fail
 * the signup or consent write that caused it, and the nightly reconcile heals it.
 * Events carry no personal data; the worker loads the contact at delivery.
 * An unsubscribe cancels every pending upsert for the contact first.
 */
export async function enqueueContactEvent(
  contactId: string,
  type: EventType,
  svc: SupabaseClient = createServiceClient(),
): Promise<{ queued: number }> {
  try {
    const { data: c, error } = await svc.from("contacts").select(COLUMNS).eq("id", contactId).maybeSingle<ContactDb>();
    if (error || !c) throw new Error(error?.message ?? "contact not found");
    const key = idempotencyKey(type, c);
    const now = new Date().toISOString();

    if (type !== "contact.upserted") {
      await svc
        .from(TABLE)
        .update({ status: "cancelled", updated_at: now })
        .eq("contact_id", contactId)
        .eq("event_type", "contact.upserted")
        .eq("status", "pending");
    }

    let queued = 0;
    for (const dest of EVENT_DESTINATIONS) {
      const { error: insErr } = await svc.from(TABLE).insert({
        destination: dest.name,
        contact_key: key,
        contact_id: contactId,
        event_type: type,
        idempotency_key: key,
        payload: type === "contact.deleted" ? { emailHash: emailHash(c.email), brand: c.brand } : {},
        status: "pending",
        next_attempt_at: now,
      });
      if (insErr && insErr.code !== "23505") throw new Error(insErr.message);
      if (!insErr) queued++;
    }
    return { queued };
  } catch (err) {
    console.error("[contact-sync] enqueue event failed:", err);
    return { queued: 0 };
  }
}

/** Programs the contact belongs to: its enrollments plus the programs it was captured from. */
async function programSlugsFor(svc: SupabaseClient, c: ContactDb): Promise<string[]> {
  const ids = new Set<string>();
  if (c.student_id) {
    const { data } = await svc.from("student_tracks").select("program_id").eq("student_id", c.student_id);
    for (const r of (data ?? []) as { program_id: string | null }[]) if (r.program_id) ids.add(r.program_id);
  }
  const { data: src } = await svc.from("contact_sources").select("program_id").eq("contact_id", c.id);
  for (const r of (src ?? []) as { program_id: string | null }[]) if (r.program_id) ids.add(r.program_id);
  if (!ids.size) return [];
  const { data: progs } = await svc.from("programs").select("slug").in("id", [...ids]);
  return ((progs ?? []) as { slug: string }[]).map((p) => p.slug);
}

async function loadSyncContact(svc: SupabaseClient, contactId: string) {
  const { data: c } = await svc.from("contacts").select(COLUMNS).eq("id", contactId).maybeSingle<ContactDb>();
  if (!c) return null;
  const sync: SyncContact = {
    id: c.id,
    brand: c.brand,
    email: c.email,
    firstName: c.first_name ?? undefined,
    lastName: c.last_name ?? undefined,
    phone: c.phone ?? undefined,
    roles: c.roles ?? [],
    programSlugs: await programSlugsFor(svc, c),
    marketingStatus: c.marketing_status,
  };
  return { row: c, sync };
}

type OutboxRow = {
  id: string;
  destination: string;
  contact_id: string;
  event_type: EventType;
  attempts: number;
  next_attempt_at: string;
};

export type EventDrainResult = { claimed: number; done: number; retried: number; dead: number; deadCompliance: number };

/** Decide and deliver one event. Consent is re-checked at delivery, never trusted from enqueue time. */
async function deliverEvent(svc: SupabaseClient, dest: EventDestination | undefined, row: OutboxRow): Promise<DeliveryResult> {
  if (!dest) return { status: "fail", error: `unknown destination ${row.destination}` };
  const loaded = await loadSyncContact(svc, row.contact_id);
  // Nothing left to send: the contact is gone (an erasure already ran).
  if (!loaded) return { status: "skipped" };
  const { row: c, sync } = loaded;

  let event: SyncEvent;
  if (row.event_type === "contact.upserted") {
    if (!consentAllowsSync(c)) return { status: "skipped" };
    event = { type: row.event_type, contact: sync };
  } else if (row.event_type === "contact.unsubscribed") {
    event = { type: row.event_type, contact: sync };
  } else {
    event = { type: row.event_type, contact: sync, emailHash: emailHash(c.email) };
  }
  if (!dest.accepts(event)) return { status: "skipped" };
  return dest.deliver(event).catch((e): DeliveryResult => ({ status: "retry", error: String(e) }));
}

/**
 * Deliver due event rows, erasures and unsubscribes first. Claiming and backoff
 * match the legacy worker. A dead unsubscribe or erasure is a compliance failure:
 * it is stamped dead_at and counted in deadCompliance so the cron response and
 * logs make it loud.
 */
export async function drainContactEvents(now = new Date(), svc: SupabaseClient = createServiceClient()): Promise<EventDrainResult & { missing?: true }> {
  const out: EventDrainResult = { claimed: 0, done: 0, retried: 0, dead: 0, deadCompliance: 0 };
  const { data, error } = await svc
    .from(TABLE)
    .select("id,destination,contact_id,event_type,attempts,next_attempt_at")
    .eq("status", "pending")
    .not("contact_id", "is", null)
    .lte("next_attempt_at", now.toISOString())
    .order("event_type")
    .order("created_at")
    .limit(BATCH);
  if (error) {
    console.error("[contact-sync] event drain read failed:", error.message);
    return { ...out, missing: true };
  }

  for (const row of (data ?? []) as OutboxRow[]) {
    const { data: claimed } = await svc
      .from(TABLE)
      .update({ next_attempt_at: new Date(now.getTime() + LEASE_MS).toISOString() })
      .eq("id", row.id)
      .eq("status", "pending")
      .eq("next_attempt_at", row.next_attempt_at)
      .select("id");
    if (!claimed?.length) continue;
    out.claimed++;

    let result = await deliverEvent(svc, EVENT_DESTINATIONS.find((d) => d.name === row.destination), row);
    const attempts = row.attempts + 1;
    if (result.status === "retry" && attempts >= MAX_ATTEMPTS) {
      result = { status: "fail", error: `gave up after ${attempts} attempts: ${result.error}` };
    }
    const stamp = { attempts, updated_at: new Date().toISOString() };
    if (result.status === "ok" || result.status === "skipped") {
      await svc.from(TABLE).update({ ...stamp, status: "done", last_error: null, delivered_at: stamp.updated_at }).eq("id", row.id);
      out.done++;
    } else if (result.status === "retry") {
      await svc
        .from(TABLE)
        .update({ ...stamp, last_error: result.error, next_attempt_at: new Date(now.getTime() + backoffMs(attempts)).toISOString() })
        .eq("id", row.id);
      out.retried++;
    } else {
      await svc.from(TABLE).update({ ...stamp, status: "dead", dead_at: stamp.updated_at, last_error: result.error }).eq("id", row.id);
      out.dead++;
      if (row.event_type !== "contact.upserted") {
        out.deadCompliance++;
        console.error(`[contact-sync] COMPLIANCE: dead ${row.event_type} for ${row.destination} (outbox ${row.id}): ${result.error}`);
      }
    }
  }
  return out;
}
