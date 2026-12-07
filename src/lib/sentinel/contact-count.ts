// Sentinel check: do Supabase contacts and the Mailchimp audience agree?
//
// Counts the distinct emails that should be in Mailchimp (learners in the
// programs that sync) against the audience's subscribed members, and reads the
// contact sync outbox backlog. Read-only: never writes to Mailchimp or the outbox.

import type { createServiceClient } from "@/lib/supabase/server";
import { fetchMailchimpMemberCount, mailchimpAccepts, type MailchimpCount } from "@/lib/mailchimp";
import type { SentinelRow } from "./checks";

type Svc = ReturnType<typeof createServiceClient>;

const PAGE = 1000;
/** Drift beyond this many contacts is reported. Small gaps are unsubscribes and in-flight signups. */
export const DRIFT_THRESHOLD = 5;
/** A pending backlog larger than this means the delivery cron is not keeping up. */
export const PENDING_THRESHOLD = 25;

/** Pure: turn the four numbers into report rows. Empty means all clear. */
export function contactCountRows(input: {
  supabase: number;
  mailchimp: MailchimpCount;
  pending: number;
  dead: number;
}): SentinelRow[] {
  const { supabase, mailchimp, pending, dead } = input;
  const out: SentinelRow[] = [];
  if (mailchimp.status === "not_configured") {
    out.push({ label: `Mailchimp not configured, count check skipped (${supabase} contacts in Supabase)`, key: "contact-count|not-configured" });
  } else if (mailchimp.status === "error") {
    out.push({ label: `Mailchimp count unavailable: ${mailchimp.error}`, key: "contact-count|mailchimp-error" });
  } else {
    const drift = supabase - mailchimp.count;
    if (Math.abs(drift) > DRIFT_THRESHOLD) {
      out.push({
        label: `Supabase has ${supabase} contacts, Mailchimp has ${mailchimp.count} subscribed (${drift > 0 ? `${drift} missing from` : `${-drift} extra in`} Mailchimp)`,
        key: "contact-count|drift",
      });
    }
  }
  if (dead > 0) out.push({ label: `${dead} contact(s) failed delivery for good (dead) in the sync outbox`, key: "contact-count|dead" });
  if (pending > PENDING_THRESHOLD) out.push({ label: `${pending} contacts waiting in the sync outbox`, key: "contact-count|pending" });
  return out;
}

export async function contactCountRowsFor(svc: Svc): Promise<SentinelRow[]> {
  const programs = await svc.from("programs").select("id, slug").limit(PAGE);
  if (programs.error) throw new Error(programs.error.message);
  const syncedIds = (programs.data ?? []).filter((p) => mailchimpAccepts(p.slug)).map((p) => p.id);

  const emails = new Set<string>();
  if (syncedIds.length) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await svc
        .from("students")
        .select("email")
        .in("program_id", syncedIds)
        .eq("is_test", false)
        .not("email", "is", null)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) if (r.email) emails.add(r.email.trim().toLowerCase());
      if ((data?.length ?? 0) < PAGE) break;
    }
  }

  const count = async (status: "pending" | "dead") => {
    const { count: n, error } = await svc
      .from("contact_sync_outbox")
      .select("id", { count: "exact", head: true })
      .eq("destination", "mailchimp")
      .eq("status", status);
    if (error) throw new Error(error.message);
    return n ?? 0;
  };

  return contactCountRows({
    supabase: emails.size,
    mailchimp: await fetchMailchimpMemberCount(),
    pending: await count("pending"),
    dead: await count("dead"),
  });
}
