// Brand scope: which organization's programs a request may see.
//
// The platform serves two brands from one app: learn.wearebcc.org (BCC) and
// learn.wearebgc.org (BGC). A brand is the owning organization tagged on each
// program (programs.org, see org.ts), so scope follows the data and covers
// admin-created programs too. Hosts that are not a brand front door (the
// bccacademy.io apex, previews, localhost) have no brand and stay unscoped.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isOrg, type Org } from "./org";

/** Hostname (no port, lowercase) to brand. Only the two learn.* front doors are branded. */
const BRAND_HOSTS: Record<string, Org> = {
  "learn.wearebcc.org": "bcc",
  "learn.wearebgc.org": "bgc",
};

/** Public learn.* origin per brand: where registration and sign-in live. */
export const BRAND_ORIGINS: Record<Org, string> = {
  bcc: "https://learn.wearebcc.org",
  bgc: "https://learn.wearebgc.org",
};

/** Parses an untrusted `brand` query value; null when absent or not a known brand. */
export function brandFromParam(raw: string | null | undefined): Org | null {
  const v = (raw ?? "").trim().toLowerCase();
  return isOrg(v) ? v : null;
}

/** Absolute registration URL for an event on its brand's learn host. */
export function registerUrlForBrand(brand: Org, eventSlug: string): string {
  return `${BRAND_ORIGINS[brand]}/events/${eventSlug}/register`;
}

/** Brand for a request host, or null when the host is not a brand front door. */
export function brandForHost(host: string | null | undefined): Org | null {
  const bare = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  return Object.hasOwn(BRAND_HOSTS, bare) ? BRAND_HOSTS[bare] : null;
}

/** Brand for a request's headers (prefers the forwarded host, like getLinkOrigin). */
export function brandForHeaders(h: { get(name: string): string | null }): Org | null {
  return brandForHost(h.get("x-forwarded-host") ?? h.get("host"));
}

/** Program ids owned by a brand. Empty on a failed read, so callers fail closed. */
export async function programIdsForBrand(svc: SupabaseClient, brand: Org): Promise<string[]> {
  const { data } = await svc.from("programs").select("id").eq("org", brand);
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

/** True when a program (by its org tag) is visible under `brand`; a null brand sees everything. */
export function programInBrand(programOrg: string | null | undefined, brand: Org | null): boolean {
  return brand === null || programOrg === brand;
}
