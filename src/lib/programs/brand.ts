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

/**
 * Where the public feed points registration for a brand. BGC's learn host is not
 * live yet, so BGC defaults to the apex, which already serves BGC-branded event
 * and register pages. Set BGC_LEARN_BASE (or BCC_LEARN_BASE) to change it, for
 * example to https://learn.wearebgc.org once DNS resolves. Sign-in and host
 * scoping keep using BRAND_ORIGINS.
 */
const FEED_REGISTER_DEFAULTS: Record<Org, string> = {
  bcc: BRAND_ORIGINS.bcc,
  bgc: "https://bccacademy.io",
};

export function registerBaseForBrand(brand: Org, env: Record<string, string | undefined> = process.env): string {
  const raw = (brand === "bgc" ? env.BGC_LEARN_BASE : env.BCC_LEARN_BASE)?.trim().replace(/\/+$/, "");
  return raw && /^https?:\/\/[^\s/]+$/.test(raw) ? raw : FEED_REGISTER_DEFAULTS[brand];
}

/** Absolute registration URL for an event, on the brand's configured register host. */
export function registerUrlForBrand(brand: Org, eventSlug: string): string {
  return `${registerBaseForBrand(brand)}/events/${eventSlug}/register`;
}

/**
 * Extra hosts that act as the BGC front door, from BGC_EXTRA_HOSTS (comma separated
 * hostnames). For testing the BGC experience before learn.wearebgc.org resolves, for
 * example a Vercel alias. Set it in non-production environments only.
 */
function extraBgcHosts(env: Record<string, string | undefined> = process.env): Set<string> {
  return new Set((env.BGC_EXTRA_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));
}

/** Brand for a request host, or null when the host is not a brand front door. */
export function brandForHost(host: string | null | undefined, env: Record<string, string | undefined> = process.env): Org | null {
  const bare = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  if (Object.hasOwn(BRAND_HOSTS, bare)) return BRAND_HOSTS[bare];
  return extraBgcHosts(env).has(bare) ? "bgc" : null;
}

/**
 * Brand whose events a host lists: the host's brand, else BCC (the apex bccacademy.io
 * and any unknown host are BCC Academy). Use for the events list; presentation keeps
 * using brandForHeaders so the apex look is unchanged.
 */
export function eventsBrandForHost(host: string | null | undefined, env: Record<string, string | undefined> = process.env): Org {
  return brandForHost(host, env) ?? "bcc";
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

/**
 * Where to send a learner who just signed in on the other brand's host, or null to
 * stay put. Sessions are host-scoped, so the learner signs in again on their own
 * brand's host instead of landing in an empty shell. Master never bounces.
 */
export function crossBrandOrigin(hostBrand: Org | null, learnerOrg: Org, viewerIsMaster: boolean): string | null {
  if (hostBrand === null || viewerIsMaster || learnerOrg === hostBrand) return null;
  return BRAND_ORIGINS[learnerOrg];
}

/** Owning org of a program by slug or id. Unknown program or failed read gives "bcc" (the column default), so mail still sends. */
export async function orgForProgram(svc: SupabaseClient, ref: { slug: string } | { id: string }): Promise<Org> {
  try {
    const q = svc.from("programs").select("org");
    const { data } = await ("slug" in ref ? q.eq("slug", ref.slug) : q.eq("id", ref.id)).maybeSingle<{ org: string | null }>();
    return isOrg(data?.org) ? data.org : "bcc";
  } catch {
    return "bcc";
  }
}

/** True when a program (by its org tag) is visible under `brand`; a null brand sees everything. */
export function programInBrand(programOrg: string | null | undefined, brand: Org | null): boolean {
  return brand === null || programOrg === brand;
}

/** Slugs of programs owned by a brand. Empty on a failed read, so callers fail closed. */
export async function programSlugsForBrand(svc: SupabaseClient, brand: Org): Promise<Set<string>> {
  const { data } = await svc.from("programs").select("slug").eq("org", brand);
  return new Set(((data ?? []) as { slug: string }[]).map((r) => r.slug));
}

/** Keep only programs whose slug is in the brand's set; a null set (no brand) keeps everything. */
export function filterToBrandSlugs<T extends { slug: string }>(items: T[], slugs: Set<string> | null): T[] {
  return slugs === null ? items : items.filter((p) => slugs.has(p.slug));
}

/**
 * The brand a viewer is confined to. Only the master tier (Fonz) crosses brands:
 * super_admin and staff stay inside the brand of the host they are on. A host that
 * is not a brand front door (apex, previews, localhost) confines nobody.
 */
export function confinedBrand(hostBrand: Org | null, viewerIsMaster: boolean): Org | null {
  return viewerIsMaster ? null : hostBrand;
}

/**
 * Whether content owned by `programSlug` shows on a brand host. `slugs` is the brand's
 * program set (null = unscoped host). Content with no program (platform-level pages)
 * belongs to BCC, matching the `/bcc/` prefix and the programs.org default.
 */
export function slugVisibleInBrand(programSlug: string | null | undefined, slugs: Set<string> | null, brand: Org | null): boolean {
  if (slugs === null || brand === null) return true;
  return programSlug ? slugs.has(programSlug) : brand === "bcc";
}

/**
 * Events skin per brand, switched on with `data-events-skin` (tokens in globals.css).
 * BCC matches wearebcc.org so the handoff from the marketing site is unnoticeable.
 * BGC's skin is still keyed off its program slug where it is applied, so it is not listed.
 */
const BRAND_EVENTS_SKINS: Partial<Record<Org, string>> = { bcc: "bcc" };

export function eventsSkinForBrand(brand: Org | null): string | null {
  return (brand && BRAND_EVENTS_SKINS[brand]) || null;
}

/** Brand whose logged-out front door is the events directory (see entryway.ts). BCC's is the Learn page instead (shouldRedirectRootToLearn). */
export const EVENTS_ENTRYWAY_BRANDS: ReadonlySet<Org> = new Set<Org>();

/** Keep rows whose program shows in the viewer's brand (null slugs = unscoped, keep all). Rows with no program count as BCC. */
export function filterRowsToBrand<T>(rows: T[], programSlugOf: (row: T) => string | null | undefined, slugs: Set<string> | null, brand: Org | null): T[] {
  return rows.filter((r) => slugVisibleInBrand(programSlugOf(r), slugs, brand));
}

/** Surveys owned by BGC, for titling a link preview on an unscoped host. */
const BGC_SURVEY_IDS = new Set(["bgc-participant-2026"]);

/** Site name for a survey's tab title and link preview: the host's brand when scoped, else the survey's own. */
export function surveySiteName(hostBrand: Org | null, surveyId: string): string {
  const org = hostBrand ?? (BGC_SURVEY_IDS.has(surveyId) ? "bgc" : "bcc");
  return org === "bgc" ? "Black Girls Code" : "BCC Academy";
}
