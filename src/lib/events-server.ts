import { embeddedProgramSlug, landingPath } from "@/lib/landing-pages";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { getProgramId } from "@/lib/programs/server";
import { EVENT_COLUMNS, type EventRow } from "@/lib/events";
import { headers } from "next/headers";
import { isUpcoming } from "@/lib/events-upcoming";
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

export type EventOption = {
  id: string;
  slug: string;
  title: string;
  programSlug: string | null;
  org: "bcc" | "bgc";
  startsAt: string;
  timezone: string;
};

/** Events an admin can link from a landing page (null = every program). The picker narrows these to the page's brand. */
export async function listEventOptions(programIds: string[] | null): Promise<EventOption[]> {
  const svc = createServiceClient();
  let q = svc
    .from("events")
    .select("id, slug, title, program_id, starts_at, timezone, programs(slug, org)")
    .is("archived_at", null)
    .order("starts_at", { ascending: false })
    .limit(200);
  if (programIds) q = q.in("program_id", programIds);
  const { data } = await q;
  return ((data ?? []) as unknown as { id: string; slug: string; title: string; starts_at: string; timezone: string; programs: { slug: string; org?: string | null } | null }[]).map((e) => ({
    id: e.id,
    slug: e.slug,
    title: e.title,
    programSlug: e.programs?.slug ?? null,
    org: e.programs?.org === "bgc" ? "bgc" : "bcc",
    startsAt: e.starts_at,
    timezone: e.timezone,
  }));
}

/**
 * Ids of the events a landing page links to. Reads landing_page_events (migration
 * 20261214000000); until that is applied, or for a page it has no rows for, the
 * page's legacy event_slug is mapped to an event in the page's own program.
 */
export async function linkedEventIds(
  svc: SupabaseClient,
  page: { id: string; eventSlug: string | null; programSlug: string | null },
): Promise<string[]> {
  const { data, error } = await svc
    .from("landing_page_events")
    .select("event_id, position")
    .eq("landing_page_id", page.id)
    .order("position", { ascending: true });
  const ids = error ? [] : ((data ?? []) as { event_id: string }[]).map((r) => r.event_id);
  if (ids.length > 0 || !page.eventSlug) return ids;
  // Only an event of the page's own program counts; never another program's same-slug event.
  const { data: legacy } = await svc.from("events").select("id, programs(slug)").eq("slug", page.eventSlug).is("archived_at", null).limit(10);
  const hit = ((legacy ?? []) as unknown as { id: string; programs: unknown }[]).find((r) => embeddedProgramSlug(r.programs) === page.programSlug);
  return hit ? [hit.id] : [];
}

export type LinkedEvent = EventWithProgram & { dateTbc: boolean };

/**
 * The upcoming, published events a landing page links to, soonest first.
 * Same brand only: an event whose program is in the other org never renders,
 * even if a stray link row exists.
 */
export async function getLinkedUpcomingEvents(
  page: { id: string; eventSlug: string | null; programSlug: string | null },
  brand: "bcc" | "bgc",
): Promise<LinkedEvent[]> {
  const svc = createServiceClient();
  const ids = await linkedEventIds(svc, page);
  if (ids.length === 0) return [];
  const { data } = await svc
    .from("events")
    .select(`${EVENT_COLUMNS}, programs(name, slug, org)`)
    .in("id", ids)
    .neq("status", "draft")
    .is("archived_at", null);
  const rows = inScope((data ?? []) as unknown as (EventRow & { programs: { name: string; slug: string; org?: string | null } | null })[], await hostScopeIds());
  const tbc = await dateTbcIds(svc, rows.map((r) => r.id));
  return rows
    .map((row): LinkedEvent => {
      const { programs, ...event } = row;
      return { ...event, programName: programs?.name ?? "BCC Academy", programOrg: programs?.org === "bgc" ? "bgc" : "bcc", dateTbc: tbc.has(row.id) };
    })
    .filter((e) => e.programOrg === brand && isUpcoming(e, e.dateTbc))
    .sort((a, b) => Number(a.dateTbc) - Number(b.dateTbc) || a.starts_at.localeCompare(b.starts_at));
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

/** Path of the published campaign landing page that links an event, or null. Used for the "full program details" link. */
export async function landingHrefForEvent(svc: SupabaseClient, eventSlug: string, eventId?: string): Promise<string | null> {
  const select = "slug, programs(slug)";
  if (eventId) {
    const { data } = await svc
      .from("landing_pages")
      .select(`${select}, landing_page_events!inner(event_id)`)
      .eq("published", true)
      .is("archived_at", null)
      .eq("landing_page_events.event_id", eventId)
      .limit(1);
    const hit = (data ?? [])[0] as { slug: string; programs: unknown } | undefined;
    if (hit) return landingPath({ programSlug: embeddedProgramSlug(hit.programs), slug: hit.slug });
  }
  // Legacy single link, kept until every page has been re-saved.
  const { data } = await svc
    .from("landing_pages")
    .select(select)
    .eq("published", true)
    .is("archived_at", null)
    .eq("event_slug", eventSlug)
    .limit(1);
  const row = (data ?? [])[0] as { slug: string; programs: unknown } | undefined;
  return row ? landingPath({ programSlug: embeddedProgramSlug(row.programs), slug: row.slug }) : null;
}
