// LOCAL PREVIEW ONLY. When EVENTS_OVERLAY_DIR is set and this is not a production
// build, events scraped from the public Hivebrite pages (scripts/scrape-hivebrite-events.mjs)
// are merged into the directory and detail reads, with their covers served from the
// same folder. Nothing is written to the database. The `hivebrite` flag carries the
// original registration URL so the detail page links out instead of taking an LXP
// registration for an event that actually runs in Hivebrite.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EventRow } from "@/lib/events";
import { windowFor, type EventsFilters } from "@/lib/events-directory";

export type OverlayEvent = EventRow & { hivebrite: { registerUrl: string; sourceUrl: string } };

const dir = () => (process.env.NODE_ENV === "production" ? null : process.env.EVENTS_OVERLAY_DIR || null);

export function overlayCoverPath(slug: string): string | null {
  return dir() ? `/api/dev-event-cover/${slug}` : null;
}

export function overlayEvents(programId: string | null): OverlayEvent[] {
  const d = dir();
  if (!d || !programId) return [];
  const raw = JSON.parse(readFileSync(join(d, "events.json"), "utf8")) as Record<string, string>[];
  const now = Date.now();
  return raw.map((r) => {
    const starts = new Date(r.start).toISOString();
    const ends = r.end ? new Date(r.end).toISOString() : null;
    const past = new Date(ends ?? starts).getTime() < now;
    return {
      id: `overlay-${r.hivebrite_id}`, program_id: programId, slug: r.slug, title: r.title, description: r.description || null,
      starts_at: starts, ends_at: ends, timezone: r.timezone, location: r.location || null, join_url: null, capacity: null,
      max_attendees_per_registration: 5, status: past ? "closed" : "open", waitlist_enabled: false, show_remaining_seats: false,
      hidden_questions: [], offer_window_hours: 48, cover_image_url: overlayCoverPath(r.slug), organizer_name: r.organizer || null,
      format: (r.format || null) as EventRow["format"], categories: r.categories ? r.categories.split("; ").filter(Boolean) : [],
      age_min: r.age_min ? Number(r.age_min) : null, age_max: r.age_max ? Number(r.age_max) : null,
      hivebrite: { registerUrl: r.register_url, sourceUrl: r.source_url },
    };
  });
}

/** Merge overlay events into one page of directory rows, honoring the same window and filters. */
export function mergeOverlay(db: EventRow[], programId: string | string[] | null, f: EventsFilters, now = Date.now()): EventRow[] {
  if (f.offset > 0) return db;
  const pid = db[0]?.program_id ?? (Array.isArray(programId) ? programId[0] : programId);
  const w = windowFor(f.when, now);
  const term = f.q?.toLowerCase();
  const extra = overlayEvents(pid ?? null).filter((e) => {
    const t = new Date(e.starts_at).getTime();
    return w.statuses.includes(e.status) && (!w.from || t >= new Date(w.from).getTime()) && (!w.to || t < new Date(w.to).getTime())
      && (!f.format || e.format === f.format) && (!f.category || e.categories.includes(f.category))
      && (!term || e.title.toLowerCase().includes(term) || (e.description ?? "").toLowerCase().includes(term));
  });
  return [...db, ...extra].sort((a, b) => (new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()) * (w.ascending ? 1 : -1));
}

export function overlayEventBySlug(slug: string, programId: string | null): (OverlayEvent & { programName: string }) | null {
  const hit = overlayEvents(programId ?? "overlay").find((e) => e.slug === slug);
  return hit ? { ...hit, programName: "Black Girls Code" } : null;
}
