import type { SupabaseClient } from "@supabase/supabase-js";
import { orgForProgram } from "@/lib/programs/brand";

// The one rule for whether a contact may leave for Mailchimp or a CRM
// (decisions of 2026-12-15). Signing up is not consent: the contact needs an
// explicit marketing opt-in, and anyone under 18 also needs guardian consent.
export type ConsentRow = {
  marketing_status: string;
  is_minor: boolean;
  is_test: boolean;
  guardian_consent: boolean;
  deleted_at?: string | null;
};

export function consentAllowsSync(c: ConsentRow | null | undefined): boolean {
  if (!c || c.deleted_at) return false;
  if (c.marketing_status !== "opted_in" || c.is_test) return false;
  return !c.is_minor || c.guardian_consent === true;
}

/**
 * Looks the contact up in the brand that owns the program. Fails closed: a
 * missing row, a missing table or any error means no consent, so nothing syncs.
 */
export async function hasSyncConsent(svc: SupabaseClient, programSlug: string, email: string): Promise<boolean> {
  try {
    const brand = await orgForProgram(svc, { slug: programSlug });
    const { data, error } = await svc
      .from("contacts")
      .select("marketing_status,is_minor,is_test,guardian_consent,deleted_at")
      .eq("brand", brand)
      .eq("email_norm", email.trim().toLowerCase())
      .maybeSingle<ConsentRow>();
    if (error) return false;
    return consentAllowsSync(data);
  } catch {
    return false;
  }
}
