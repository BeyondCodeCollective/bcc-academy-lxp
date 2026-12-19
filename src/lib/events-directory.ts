// Events directory: the one query shared by the public JSON feed
// (/api/public/events) and the public listing page (/events), so the two can
// never disagree. Program-scoped, with no per-organization logic.

import type { SupabaseClient } from "@supabase/supabase-js";
import { EVENT_COLUMNS, EVENT_FORMATS, eventCtaLabel, isDateOnlyEvent, type EventFormat, type EventRow } from "@/lib/events";
import { descriptionToText } from "@/lib/rich-description";

export const EVENT_WHEN = ["upcoming", "next7", "next30", "past", "all"] as const;
export type EventWhen = (typeof EVENT_WHEN)[number];

export type EventsFilters = {
  when: EventWhen;
  q: string;
  category: string;
  format: EventFormat | "";
  limit: number;
  offset: number;
};

export const DEFAULT_LIMIT = 12;
export const MAX_LIMIT = 50;
const DESCRIPTION_MAX = 280;
const DAY_MS = 86_400_000;
/** Keep an event listed for six hours after it starts, so a running event stays findable. */
const LISTED_GRACE_MS = 6 * 3_600_000;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function pick(p: Params, key: string): string {
  const v = p instanceof URLSearchParams ? p.get(key) : p[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

function int(raw: string, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Normalizes untrusted query params into a safe filter set. */
export function parseEventsQuery(p: Params, maxLimit = MAX_LIMIT): EventsFilters {
  const when = pick(p, "when");
  const format = pick(p, "format");
  return {
    when: (EVENT_WHEN as readonly string[]).includes(when) ? (when as EventWhen) : "upcoming",
    q: pick(p, "q").slice(0, 80),
    category: pick(p, "category").slice(0, 60),
    format: EVENT_FORMATS.some((f) => f.value === format) ? (format as EventFormat) : "",
    limit: int(pick(p, "limit"), DEFAULT_LIMIT, 1, maxLimit),
    offset: int(pick(p, "offset"), 0, 0, 10_000),
  };
}

/** Time window and sort for a `when` value. */
export function windowFor(when: EventWhen, now: number): { from?: string; to?: string; ascending: boolean; statuses: string[] } {
  const since = new Date(now - LISTED_GRACE_MS).toISOString();
  const iso = (ms: number) => new Date(ms).toISOString();
  switch (when) {
    case "past":
      // Imported past events are stored as closed, so closed is listed here.
      return { to: since, ascending: false, statuses: ["open", "closed"] };
    case "all":
      // Feed-only: upcoming and past together, newest first.
      return { ascending: false, statuses: ["open", "closed"] };
    case "next7":
      return { from: since, to: iso(now + 7 * DAY_MS), ascending: true, statuses: ["open"] };
    case "next30":
      return { from: since, to: iso(now + 30 * DAY_MS), ascending: true, statuses: ["open"] };
    default:
      return { from: since, ascending: true, statuses: ["open"] };
  }
}

/** Strips characters that have meaning inside a PostgREST filter expression. */
export function safeSearchTerm(q: string): string {
  return q.replace(/[,()*%\\:"']/g, " ").replace(/\s+/g, " ").trim();
}

/** Plain text, whitespace collapsed, cut at a word boundary. */
export function plainText(input: string | null, max = DESCRIPTION_MAX): string {
  if (!input) return "";
  const text = descriptionToText(input).replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).trimEnd()}...`;
}

/** One program id, a set of them (a brand's), or null for every program. */
export type ProgramScopeIds = string | string[] | null;

/** Narrows an events query to a program scope. An empty set is "nothing", never "everything". */
export function scopeToPrograms<Q extends { eq(c: string, v: string): Q; in(c: string, v: string[]): Q }>(
  q: Q,
  scope: ProgramScopeIds,
): Q {
  if (scope === null) return q;
  return typeof scope === "string" ? q.eq("program_id", scope) : q.in("program_id", scope);
}

export type PublicEvent = {
  slug: string;
  program: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  location: string | null;
  format: EventFormat | null;
  categories: string[];
  age_min: number | null;
  age_max: number | null;
  cover_image_url: string | null;
  organizer_name: string | null;
  seats_left: number | null;
  register_url: string;
  /** True when only the dates matter (starts at midnight local, runs a day or more): show a date range, no time. */
  date_only: boolean;
  /** Button text the event sets (e.g. "Join the waitlist"), with or without cta_url; "Learn more" when only a URL is set; else null. */
  cta_label: string | null;
  /** Outside address the event's button opens (instead of register_url), or null. */
  cta_url: string | null;
};

/** The only shape that leaves the building. Built field by field, never spread from a row. */
export function toPublicEvent(e: EventRow, taken: number, programSlug: string, registerUrl: string): PublicEvent {
  return {
    slug: e.slug,
    program: programSlug,
    title: e.title,
    description: plainText(e.description),
    starts_at: e.starts_at,
    ends_at: e.ends_at,
    timezone: e.timezone,
    location: e.location,
    format: e.format,
    categories: e.categories ?? [],
    age_min: e.age_min,
    age_max: e.age_max,
    cover_image_url: e.cover_image_url,
    organizer_name: e.organizer_name,
    seats_left: e.capacity == null ? null : Math.max(0, e.capacity - taken),
    register_url: registerUrl,
    date_only: isDateOnlyEvent(e.starts_at, e.ends_at, e.timezone),
    cta_label: eventCtaLabel(e),
    cta_url: e.cta_url ?? null,
  };
}

/**
 * Open (or, for "past", open and closed), non-archived events for one program,
 * a set of programs (a brand's), or every program when `programId` is null (the
 * marketing apex). An empty set matches nothing. Returns one
 * extra row's worth of lookahead via `hasMore`.
 */
export async function queryEvents(
  svc: SupabaseClient,
  programId: ProgramScopeIds,
  f: EventsFilters,
  now = Date.now(),
): Promise<{ rows: EventRow[]; taken: Map<string, number>; hasMore: boolean }> {
  const w = windowFor(f.when, now);
  let q = svc.from("events").select(EVENT_COLUMNS).in("status", w.statuses).is("archived_at", null);
  q = scopeToPrograms(q, programId);
  if (w.from) q = q.gte("starts_at", w.from);
  if (w.to) q = q.lt("starts_at", w.to);
  if (f.format) q = q.eq("format", f.format);
  if (f.category) q = q.contains("categories", [f.category]);
  const term = safeSearchTerm(f.q);
  if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
  const { data } = await q
    .order("starts_at", { ascending: w.ascending })
    .range(f.offset, f.offset + f.limit); // limit + 1 rows
  const all = (data ?? []) as EventRow[];
  const rows = all.slice(0, f.limit);
  const taken = new Map<string, number>();
  if (rows.length) {
    // Counts only for the events on screen.
    const { data: seats } = await svc
      .from("event_attendees")
      .select("event_id")
      .in("event_id", rows.map((r) => r.id))
      .in("status", ["confirmed", "offered", "attended"]);
    for (const a of (seats ?? []) as { event_id: string }[]) taken.set(a.event_id, (taken.get(a.event_id) ?? 0) + 1);
  }
  return { rows, taken, hasMore: all.length > f.limit };
}

/** Distinct categories across a program's listed events, for the filter menu. */
export async function listCategories(svc: SupabaseClient, programId: ProgramScopeIds): Promise<string[]> {
  let q = svc.from("events").select("categories").in("status", ["open", "closed"]).is("archived_at", null);
  q = scopeToPrograms(q, programId);
  const { data } = await q.limit(500);
  const set = new Set<string>();
  for (const r of (data ?? []) as { categories: string[] | null }[]) for (const c of r.categories ?? []) set.add(c);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Query string for a filter set, dropping defaults so URLs stay short. */
export function eventsQueryString(f: Partial<EventsFilters>): string {
  const sp = new URLSearchParams();
  if (f.when && f.when !== "upcoming") sp.set("when", f.when);
  if (f.q) sp.set("q", f.q);
  if (f.category) sp.set("category", f.category);
  if (f.format) sp.set("format", f.format);
  if (f.limit && f.limit !== DEFAULT_LIMIT) sp.set("limit", String(f.limit));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/**
 * Where an events-directory card links. Every card, on both brands and past or upcoming, opens the
 * one shared event page (/events/<slug>/register), which the host brand themes (logo, header,
 * footer, colors, copy). A BCC campaign landing page is linked from that page, not from the card.
 */
export function eventCardHref(opts: { slug: string }): string {
  return `/events/${opts.slug}/register`;
}
