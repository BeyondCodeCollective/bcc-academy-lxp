import { createServiceClient } from "@/lib/supabase/server";
import { enqueueContactEvent, enqueueContactSync, eventQueueEnabled } from "@/lib/contact-sync";
import { captureContact, type ContactRole, type ContactSourceType } from "@/lib/contacts";
import { orgForProgram } from "@/lib/programs/brand";
import { MARKETING_CONSENT_COPY } from "@/lib/marketing-consent-copy";

// Explicit marketing consent (decisions of 2026-12-15). Signing up is not
// consent. A form shows an unticked checkbox, and only a ticked box records an
// opt-in. Anyone under 18 also needs a guardian to agree.


export type MarketingConsentInput = {
  /** True only when the person ticked the marketing box. */
  consent: boolean;
  /** True only when a parent or guardian ticked the guardian box. */
  guardian?: boolean;
  /** Used only to decide whether the person is under 18. Never stored. */
  dateOfBirth?: string | null;
  /** Where the box was ticked, for example "join_form". Stored with the timestamp. */
  source: string;
};

/**
 * Records the contact and, when the box was ticked, the opt-in. Then asks the
 * sync queue, which re-checks consent itself. Never throws, so a failure here
 * cannot fail the signup that called it. Does nothing when consent is false.
 */
export async function captureMarketingConsent(args: {
  email: string;
  /** Pass the slug, or the program id when the caller only has that (events). */
  programSlug?: string;
  programId?: string;
  role: ContactRole;
  source: { type: ContactSourceType; table: string; ref: string };
  firstName?: string | null;
  lastName?: string | null;
  marketing: MarketingConsentInput | null | undefined;
  /** Set by the server action when the form only accepts adults (a parent registering). Never from the client. */
  assumeAdult?: boolean;
}): Promise<void> {
  const m = args.marketing;
  if (!m || m.consent !== true) return;
  // Age unknown means possibly a minor: hold back until a date of birth is given.
  if (!args.assumeAdult && !/^\d{4}-\d{2}-\d{2}/.test(m.dateOfBirth ?? "")) return;
  try {
    const svc = createServiceClient();
    let programSlug = args.programSlug;
    if (!programSlug && args.programId) {
      const { data } = await svc.from("programs").select("slug").eq("id", args.programId).maybeSingle<{ slug: string }>();
      programSlug = data?.slug;
    }
    if (!programSlug) return;
    await captureContact(svc, {
      email: args.email,
      role: args.role,
      programSlug,
      firstName: args.firstName,
      lastName: args.lastName,
      dateOfBirth: m.dateOfBirth ?? null,
      source: args.source,
    });
    const brand = await orgForProgram(svc, { slug: programSlug });
    const { data, error } = await svc.rpc("record_marketing_consent", {
      p_brand: brand,
      p_email: args.email,
      p_source: m.source,
      p_guardian: m.guardian === true,
      p_wording: MARKETING_CONSENT_COPY[brand].label,
    });
    if (error) {
      console.error("[marketing-consent] record failed:", error.message);
      return;
    }
    // The database decides: a minor without guardian consent stays 'unknown' and is never queued.
    const row = (Array.isArray(data) ? data[0] : data) as { out_id?: string; out_status?: string } | null;
    if (row?.out_status !== "opted_in") return;
    // Event queue, dark unless CONTACT_EVENT_QUEUE_ENABLED=1. The worker re-checks consent at delivery.
    if (eventQueueEnabled() && row.out_id) await enqueueContactEvent(row.out_id, "contact.upserted", svc);
    await enqueueContactSync({
      email: args.email,
      firstName: args.firstName ?? undefined,
      lastName: args.lastName ?? undefined,
      programSlug,
    });
  } catch (e) {
    console.error("[marketing-consent] failed:", e);
  }
}
