import { embeddedProgramSlug, landingPath } from "@/lib/landing-pages";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { getProgramId } from "@/lib/programs/server";
import { EVENT_COLUMNS, type EventRow } from "@/lib/events";
import { headers } from "next/headers";
import { brandForHeaders, programIdsForBrand } from "@/lib/programs/brand";

/**
 * Program ids the request's host may see (null = not a brand host, unscoped). Out-of-brand events 404.
 * TODO(learn-hosts cutover): the apex stays unscoped so BGC register links already
 * shared at bccacademy.io keep working until BGC_LEARN_BASE is set. Remove this
 * carve-out (scope to eventsBrandForHost) as a cutover step, see docs/launch/learn-hosts-cutover.md.
 */
async function hostScopeIds(): Promise<Set<string> | null> {
  const brand = brandForHeaders(await headers());
  return brand ? new Set(await programIdsForBrand(createServiceClient(), brand)) : null;
}

/** Keep only rows whose program is inside the scope; a null scope keeps all. */
export function inScope<T extends { program_id: string | null }>(rows: T[], scope: Set<string> | null): T[] {
  return scope === null ? rows : rows.filter((r) => r.program_id !== null && scope.has(r.program_id));
}

export type EventWithProgram = EventRow & { programName: string; programOrg: "bcc" | "bgc" };

/**
 * Find an event by slug. Prefers the current program, then any program: a
 * BGC registration link shared by email must work on the apex domain, where
 * the browsing context is marketing, not BGC.
 */
/** The current program's id, or null on the marketing apex (which has no programs row). */
export async function currentProgramIdOrNull(): Promise<string | null> {
  try {
    return await getProgramId();
  } catch {
    return null;
  }
}

export async function getEventBySlug(slug: string, preferredProgramId: string | null): Promise<EventWithProgram | null> {
  const svc = createServiceClient();
  const [{ data }, scopeIds] = await Promise.all([
    svc
      .from("events")
      .select(`${EVENT_COLUMNS}, programs(name, org)`)
      .eq("slug", slug)
      .is("archived_at", null)
      .order("created_at", { ascending: true })
      .limit(10),
    hostScopeIds(),
  ]);
  const rows = inScope((data ?? []) as unknown as (EventRow & { programs: { name: string; org?: string | null } | null })[], scopeIds);
  const hit = (preferredProgramId && rows.find((e) => e.program_id === preferredProgramId)) || rows[0];
  if (!hit) return null;
  const { programs, ...event } = hit;
  return { ...event, programName: programs?.name ?? "BCC Academy", programOrg: programs?.org === "bgc" ? "bgc" : "bcc" };
}

/** An event by slug for a landing page: the page's program first, then any. */
export async function getEventForLanding(eventSlug: string, programSlug: string | null): Promise<EventWithProgram | null> {
  const svc = createServiceClient();
  const { data } = await svc
    .from("events")
    .select(`${EVENT_COLUMNS}, programs(name, slug, org)`)
    .eq("slug", eventSlug)
    .neq("status", "draft")
    .is("archived_at", null)
    .limit(10);
  const rows = inScope((data ?? []) as unknown as (EventRow & { programs: { name: string; slug: string; org?: string | null } | null })[], await hostScopeIds());
  const hit = (programSlug && rows.find((e) => e.programs?.slug === programSlug)) || rows[0];
  if (!hit) return null;
  const { programs, ...event } = hit;
  return { ...event, programName: programs?.name ?? "BCC Academy", programOrg: programs?.org === "bgc" ? "bgc" : "bcc" };
}

/** Events an admin can attach to a landing page (null = every program). */
export async function listEventOptions(programIds: string[] | null): Promise<{ slug: string; title: string; programSlug: string | null }[]> {
  const svc = createServiceClient();
  let q = svc.from("events").select("slug, title, program_id, programs(slug)").order("starts_at", { ascending: false }).limit(200);
  if (programIds) q = q.in("program_id", programIds);
  const { data } = await q;
  return ((data ?? []) as unknown as { slug: string; title: string; programs: { slug: string } | null }[]).map((e) => ({
    slug: e.slug,
    title: e.title,
    programSlug: e.programs?.slug ?? null,
  }));
}

/**
 * Ids of events flagged date_tbc ("Date to be announced"). The column comes from
 * migration 20261211000000_events_date_tbc.sql; until that is applied the read
 * errors, and every event is treated as dated. Kept out of EVENT_COLUMNS so a
 * missing column can never break the main event query.
 */
export async function dateTbcIds(svc: SupabaseClient, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await svc.from("events").select("id").in("id", ids).eq("date_tbc", true);
  if (error) return new Set();
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

export const DATE_TBC_LABEL = "Date to be announced";

/** Path of the published campaign landing page that hosts an event, or null. Used for the "full program details" link. */
export async function landingHrefForEvent(svc: SupabaseClient, eventSlug: string): Promise<string | null> {
  const { data } = await svc
    .from("landing_pages")
    .select("slug, programs(slug)")
    .eq("published", true)
    .is("archived_at", null)
    .eq("event_slug", eventSlug)
    .limit(1);
  const row = (data ?? [])[0] as { slug: string; programs: unknown } | undefined;
  return row ? landingPath({ programSlug: embeddedProgramSlug(row.programs), slug: row.slug }) : null;
}
