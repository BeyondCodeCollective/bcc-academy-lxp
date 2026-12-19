import { createServiceClient } from "@/lib/supabase/server";
import { DESTINATIONS } from "./destinations";
import { hasSyncConsent } from "./consent";
import type { ContactPayload, DeliveryResult, Destination } from "./types";

const TABLE = "contact_sync_outbox";
export const MAX_ATTEMPTS = 6;
const BATCH = 25;
const LEASE_MS = 5 * 60_000;

/** Wait before the next try: 2, 4, 8 ... minutes, capped at 6 hours. */
export function backoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 60_000, 6 * 3_600_000);
}

const contactKey = (email: string) => email.trim().toLowerCase();

async function deliverInline(dest: Destination, contact: ContactPayload) {
  const r = await dest.deliver(contact);
  if (r.status === "retry" || r.status === "fail") {
    console.error(`[contact-sync] ${dest.name} inline delivery failed:`, r.error);
  }
}

/**
 * Queue a contact for every destination that accepts it. One row per contact and
 * destination: enqueueing again merges names into the pending row and re-arms a
 * done or dead one. Never throws. If the outbox is unavailable (table not yet
 * migrated, DB error) it delivers inline, so a signup is never lost or blocked.
 *
 * Consent gate: nothing is queued unless the contact has an explicit marketing
 * opt-in (and guardian consent when under 18). A lookup failure means no consent.
 */
export async function enqueueContactSync(contact: ContactPayload): Promise<void> {
  const email = contact.email?.trim();
  if (!email) return;
  const targets = DESTINATIONS.filter((d) => d.accepts(contact));
  if (!targets.length) return;
  const clean: ContactPayload = { ...contact, email, consent: true };

  let consented = false;
  try {
    const svc = createServiceClient();
    if (!(await hasSyncConsent(svc, contact.programSlug, email))) return;
    consented = true;
    for (const dest of targets) {
      const key = contactKey(email);
      const { data: existing, error: readErr } = await svc
        .from(TABLE)
        .select("payload")
        .eq("destination", dest.name)
        .eq("contact_key", key)
        .maybeSingle();
      if (readErr) throw readErr;

      const prev = (existing?.payload ?? {}) as Partial<ContactPayload>;
      // A later call without a name must not erase one an earlier call carried.
      const payload: ContactPayload = {
        ...clean,
        firstName: clean.firstName || prev.firstName,
        lastName: clean.lastName || prev.lastName,
      };
      const { error } = await svc.from(TABLE).upsert(
        {
          destination: dest.name,
          contact_key: key,
          payload,
          status: "pending",
          attempts: 0,
          next_attempt_at: new Date().toISOString(),
          last_error: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "destination,contact_key" },
      );
      if (error) throw error;
    }
  } catch (err) {
    console.error("[contact-sync] enqueue failed, delivering inline:", err);
    // Inline delivery only after consent was confirmed; if the check itself failed, send nothing.
    if (!consented) return;
    for (const dest of targets) await deliverInline(dest, clean);
  }
}

type Row = {
  id: string;
  destination: string;
  payload: ContactPayload;
  attempts: number;
  next_attempt_at: string;
};

export type DrainResult = { claimed: number; done: number; retried: number; dead: number };

/**
 * Deliver due rows. A row is claimed by moving next_attempt_at forward by a
 * lease, conditional on the value we read, so two overlapping runs never
 * deliver the same row. A crashed run simply lets the lease expire.
 */
export async function drainContactSync(now = new Date()): Promise<DrainResult & { missing?: true }> {
  const out: DrainResult = { claimed: 0, done: 0, retried: 0, dead: 0 };
  const svc = createServiceClient();
  const due = () =>
    svc
      .from(TABLE)
      .select("id,destination,payload,attempts,next_attempt_at")
      .eq("status", "pending")
      .lte("next_attempt_at", now.toISOString())
      .order("next_attempt_at")
      .limit(BATCH);
  // Event rows (contact_id set) belong to drainContactEvents. Before the v2
  // migration the column does not exist and there are no event rows: read unfiltered.
  let { data, error } = await due().is("contact_id", null);
  if (error && /contact_id/.test(error.message)) ({ data, error } = await due());
  if (error) {
    console.error("[contact-sync] drain read failed:", error.message);
    return { ...out, missing: true };
  }

  for (const row of (data ?? []) as Row[]) {
    const { data: claimed } = await svc
      .from(TABLE)
      .update({ next_attempt_at: new Date(now.getTime() + LEASE_MS).toISOString() })
      .eq("id", row.id)
      .eq("status", "pending")
      .eq("next_attempt_at", row.next_attempt_at)
      .select("id");
    if (!claimed?.length) continue;
    out.claimed++;

    const dest = DESTINATIONS.find((d) => d.name === row.destination);
    let result: DeliveryResult = dest
      ? await dest.deliver(row.payload).catch((e): DeliveryResult => ({ status: "retry", error: String(e) }))
      : { status: "fail", error: `unknown destination ${row.destination}` };

    const attempts = row.attempts + 1;
    if (result.status === "retry" && attempts >= MAX_ATTEMPTS) {
      result = { status: "fail", error: `gave up after ${attempts} attempts: ${result.error}` };
    }
    const stamp = { attempts, updated_at: new Date().toISOString() };
    if (result.status === "ok" || result.status === "skipped") {
      await svc.from(TABLE).update({ ...stamp, status: "done", last_error: null }).eq("id", row.id);
      out.done++;
    } else if (result.status === "retry") {
      await svc
        .from(TABLE)
        .update({
          ...stamp,
          last_error: result.error,
          next_attempt_at: new Date(now.getTime() + backoffMs(attempts)).toISOString(),
        })
        .eq("id", row.id);
      out.retried++;
    } else {
      await svc.from(TABLE).update({ ...stamp, status: "dead", last_error: result.error }).eq("id", row.id);
      out.dead++;
    }
  }
  return out;
}
