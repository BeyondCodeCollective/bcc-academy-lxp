// Contacts hub v1 (#1422, docs/design/contacts-hub.md): capture only.
// One function every signup, event registration and enrollment path calls. It
// records who a person is, which brand they belong to and where we met them.
// It infers no consent, and it never sends anything anywhere unless the outbox
// flag is on (it is off) AND the contact is already opted in, not a minor and
// not a test account.

import type { SupabaseClient } from "@supabase/supabase-js";
import { enqueueContactSync } from "@/lib/contact-sync";
import { orgForProgram } from "@/lib/programs/brand";
import { isOrg, type Org } from "@/lib/programs/org";

export type ContactRole = "learner" | "registrant" | "applicant" | "volunteer" | "partner" | "staff" | "other";
export type ContactSourceType =
  | "signup" | "admin_add" | "enrollment" | "invite" | "allowlist" | "application" | "survey"
  | "event_registration" | "eventbrite" | "hivebrite_import" | "csv_import" | "crm_pull";

export type UpsertContactInput = {
  email: string;
  role: ContactRole;
  /** Brand comes from the program (programs.org). Pass one of these. */
  brand?: Org;
  programSlug?: string;
  programId?: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  cityState?: string | null;
  zip?: string | null;
  studentId?: string | null;
  /** Used only to decide is_minor. Never stored on the contact. */
  dateOfBirth?: string | null;
  isMinor?: boolean;
  isTest?: boolean;
  /** The upstream row, so a re-run is idempotent. */
  source: { type: ContactSourceType; table: string; ref: string };
  consentSnapshot?: Record<string, unknown> | null;
};

export type UpsertContactResult =
  | { ok: true; id: string; created: boolean; isMinor: boolean; status: string; queued: boolean }
  | { ok: false; error: string };

/** True when the date of birth (YYYY-MM-DD) is under 18 today. Unparseable means unknown, so false. */
export function isUnder18(dob: string | null | undefined, now = new Date()): boolean {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return false;
  const d = new Date(dob.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return false;
  const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  return d > cutoff;
}

/** The outbox flag. Off unless CONTACTS_OUTBOX_ENABLED is exactly "1". */
export function outboxEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CONTACTS_OUTBOX_ENABLED === "1";
}

/** The only state that may leave the building: opted in, adult, real. Minors are never queued. */
export function mayQueue(c: { status: string; isMinor: boolean; isTest: boolean }): boolean {
  return c.status === "opted_in" && !c.isMinor && !c.isTest;
}

/**
 * Upsert a contact per (brand, lowercase email) and record its source. Never
 * throws: a failed contact write must not fail the signup or registration that
 * called it. The nightly reconcile (design section 4) heals a miss.
 */
export async function upsertContact(svc: SupabaseClient, input: UpsertContactInput): Promise<UpsertContactResult> {
  try {
    const email = input.email?.trim();
    if (!email || !email.includes("@")) return { ok: false, error: "invalid email" };

    let brand: Org | null = isOrg(input.brand) ? input.brand : null;
    if (!brand && input.programSlug) brand = await orgForProgram(svc, { slug: input.programSlug });
    if (!brand && input.programId) brand = await orgForProgram(svc, { id: input.programId });
    if (!brand) return { ok: false, error: "no brand: pass brand, programSlug or programId" };

    const isMinor = input.isMinor === true || isUnder18(input.dateOfBirth);
    const isTest = input.isTest === true;

    const { data, error } = await svc.rpc("upsert_contact", {
      p_brand: brand,
      p_email: email,
      p_first_name: input.firstName ?? null,
      p_last_name: input.lastName ?? null,
      p_phone: input.phone ?? null,
      p_city_state: input.cityState ?? null,
      p_zip: input.zip ?? null,
      p_role: input.role,
      p_student_id: input.studentId ?? null,
      p_is_minor: isMinor,
      p_is_test: isTest,
      p_source_type: input.source.type,
      p_source_table: input.source.table,
      p_source_ref: input.source.ref,
      p_program_id: input.programId ?? null,
      p_consent_snapshot: input.consentSnapshot ?? null,
    });
    if (error) return { ok: false, error: error.message };
    const row = (Array.isArray(data) ? data[0] : data) as
      | { out_id: string; out_created: boolean; out_is_minor: boolean; out_status: string }
      | null;
    if (!row?.out_id) return { ok: false, error: "no row returned" };

    let queued = false;
    if (outboxEnabled() && input.programSlug && mayQueue({ status: row.out_status, isMinor: row.out_is_minor, isTest })) {
      await enqueueContactSync({
        email,
        firstName: input.firstName ?? undefined,
        lastName: input.lastName ?? undefined,
        programSlug: input.programSlug,
      });
      queued = true;
    }
    return { ok: true, id: row.out_id, created: row.out_created, isMinor: row.out_is_minor, status: row.out_status, queued };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Fire-and-forget wrapper for call sites: logs a failure, never throws. */
export async function captureContact(svc: SupabaseClient, input: UpsertContactInput): Promise<void> {
  const r = await upsertContact(svc, input);
  if (!r.ok) console.error("[contacts] capture failed:", r.error);
}
