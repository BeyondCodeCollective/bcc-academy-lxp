import { createServiceClient } from "@/lib/supabase/server";
import { programIdsForBrand } from "@/lib/programs/brand";
import { DEFAULT_LIMIT, eventCardHref, queryEvents } from "@/lib/events-directory";
import { dateTbcIds } from "@/lib/events-server";
import { formatEventWhen, isDateOnlyEvent, type EventRow } from "@/lib/events";
import type { TrackConfig } from "@/lib/programs/types";
import { courseLandingPath } from "@/lib/enrollment";
import { computeCurrentWeek, trackHasStarted } from "@/lib/utils";
import type { LibrarySeries, LibraryVideo, ProgressRow } from "@/lib/library/data";
import { nextUnwatched, videoHref, watchedCount } from "@/lib/library/data";

// What "Your learning" shows. Pure shaping lives here so it can be tested; the page does the reads.

export type ContinueItem = {
  kind: "course" | "series";
  title: string;
  /** One plain line under the progress bar, e.g. "Episode 2 of 4" or "Week 3 of 8". */
  where: string;
  /** 0 to 100. Null when there is nothing honest to measure (self-paced course, not started). */
  percent: number | null;
  action: string;
  href: string;
};

export type ComingUpRow = {
  key: string;
  title: string;
  month: string;
  day: string;
  detail: string;
  registered: boolean;
  action: string;
  href: string;
};

const MAX_ROWS = 4;

/** The course the learner is taking, as the Continue card. `href` is where the button goes. */
export function continueFromCourse(track: TrackConfig, href: string | null, now = new Date()): ContinueItem {
  const started = trackHasStarted(track, now);
  const hasWeeks = !track.selfPaced && track.totalWeeks > 0;
  const week = started && hasWeeks ? computeCurrentWeek(track.startDate, track.totalWeeks, track.lastSessionDayOffset, now) : 0;
  const starts = new Date(`${track.startDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  return {
    kind: "course",
    title: track.name,
    where: !started ? (track.startDateTbd ? "Start date to be announced" : `Starts ${starts}`) : hasWeeks ? `Week ${week} of ${track.totalWeeks}` : "Go at your own pace",
    percent: hasWeeks && started ? Math.round((week / track.totalWeeks) * 100) : null,
    action: started ? "Open course" : "See the plan",
    href: href ?? courseLandingPath(track),
  };
}

/**
 * Opening an episode page records a progress row, so a row alone does not mean the learner started
 * anything. Only a watched mark (set by the toggle or by finishing a step) counts as started.
 */
export function startedOnly(progress: Map<string, ProgressRow>): Map<string, ProgressRow> {
  return new Map([...progress].filter(([, p]) => p.watched));
}

/**
 * Every series the learner has started but not finished, most recently active first. Each item
 * points at its next unwatched episode. Pass the started-only progress (see startedOnly).
 */
export function continueFromLibrary(series: LibrarySeries[], started: Map<string, ProgressRow>): ContinueItem[] {
  const items: { at: string; item: ContinueItem }[] = [];
  for (const s of series) {
    const total = s.videos.length;
    const watched = watchedCount(s, started);
    const next = nextUnwatched(s, started);
    if (!total || watched === 0 || !next) continue;
    const at = s.videos.map((v) => started.get(v.id)?.last_opened_at ?? "").sort().pop() ?? "";
    const n = s.videos.findIndex((v: LibraryVideo) => v.id === next.id) + 1;
    items.push({
      at,
      item: {
        kind: "series",
        title: s.title,
        where: `${watched} of ${total} watched · Next: episode ${n}`,
        percent: Math.round((watched / total) * 100),
        action: `Watch episode ${n}`,
        href: videoHref(s, next),
      },
    });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.item);
}

export function whenLine(e: Pick<EventRow, "starts_at" | "ends_at" | "timezone" | "location" | "join_url">, tbc: boolean): string {
  if (tbc) return "Date to be announced";
  const where = e.location ?? (e.join_url ? "Online" : null);
  // No real start time (midnight start, a day or longer): show the dates, never "12:00 AM".
  if (isDateOnlyEvent(e.starts_at, e.ends_at, e.timezone)) return [formatEventWhen(e.starts_at, e.ends_at, e.timezone), where].filter(Boolean).join(" · ");
  const d = new Date(e.starts_at);
  const weekday = d.toLocaleDateString("en-US", { weekday: "long", timeZone: e.timezone });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: e.timezone });
  return [weekday, time, where].filter(Boolean).join(" · ");
}

function row(e: EventRow, tbc: boolean, registered: boolean): ComingUpRow {
  const d = new Date(e.starts_at);
  return {
    key: e.id,
    title: e.title,
    month: tbc ? "Date" : d.toLocaleDateString("en-US", { month: "short", timeZone: e.timezone }),
    day: tbc ? "TBA" : d.toLocaleDateString("en-US", { day: "numeric", timeZone: e.timezone }),
    detail: whenLine(e, tbc),
    registered,
    action: registered ? "Details" : "Save a spot",
    href: registered ? `/events/${e.slug}` : eventCardHref({ slug: e.slug }),
  };
}

/** Registered events first, then open ones to join, soonest first, capped. */
export async function comingUpForYou(email: string | null): Promise<ComingUpRow[]> {
  const svc = createServiceClient();
  const programIds = await programIdsForBrand(svc, "bcc");
  if (programIds.length === 0) return [];
  const since = new Date(Date.now() - 6 * 3_600_000).toISOString();

  let registeredRows: EventRow[] = [];
  if (email) {
    const addresses = Array.from(new Set([email, email.toLowerCase()]));
    const { data: regs } = await svc
      .from("event_registrations")
      .select("event_id")
      .in("parent_email", addresses)
      .not("status", "in", "(cancelled,canceled)");
    const ids = Array.from(new Set(((regs ?? []) as { event_id: string }[]).map((r) => r.event_id)));
    if (ids.length > 0) {
      const { data } = await svc
        .from("events")
        .select("id, program_id, slug, title, description, starts_at, ends_at, timezone, location, join_url, capacity, max_attendees_per_registration, status, waitlist_enabled, show_remaining_seats, hidden_questions, offer_window_hours, cover_image_url, organizer_name, format, categories, age_min, age_max")
        .in("id", ids)
        .in("program_id", programIds)
        .neq("status", "draft")
        .is("archived_at", null)
        .gte("starts_at", since)
        .order("starts_at", { ascending: true })
        .limit(MAX_ROWS);
      registeredRows = (data ?? []) as EventRow[];
    }
  }
  const registeredIds = new Set(registeredRows.map((r) => r.id));

  const { rows: open } = await queryEvents(svc, programIds, {
    when: "upcoming", q: "", category: "", format: "", limit: DEFAULT_LIMIT, offset: 0,
  });
  const others = open.filter((e) => !registeredIds.has(e.id)).slice(0, Math.max(0, MAX_ROWS - registeredRows.length));

  const tbc = await dateTbcIds(svc, [...registeredRows, ...others].map((e) => e.id));
  return [
    ...registeredRows.map((e) => row(e, tbc.has(e.id), true)),
    ...others.map((e) => row(e, tbc.has(e.id), false)),
  ].slice(0, MAX_ROWS);
}
