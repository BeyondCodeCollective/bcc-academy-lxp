import { headers } from "next/headers";
import { getProgram, getProgramId } from "@/lib/programs/server";
import { mergeOverlay } from "@/lib/events-overlay";
import { brandForHeaders, eventsBrandForHost, eventsSkinForBrand, programIdsForBrand } from "@/lib/programs/brand";
import { pageTitleFor } from "@/lib/site-meta";
import { dateTbcIds, DATE_TBC_LABEL } from "@/lib/events-server";
import { MARKETING_SLUG } from "@/lib/programs/marketing";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { EVENT_FORMATS, formatEventWhen, type EventRow } from "@/lib/events";
import {
  DEFAULT_LIMIT,
  eventCardHref,
  eventsQueryString,
  listCategories,
  parseEventsQuery,
  queryEvents,
} from "@/lib/events-directory";
import { EventsDirectoryView } from "@/components/events/directory-view";
import { ageLabel, isCanceledTitle, type EventCardData } from "@/components/events/types";
import { embeddedProgramSlug, landingPath } from "@/lib/landing-pages";
import { descriptionToText } from "@/lib/rich-description";

// Public events directory for the current program: the page a program's
// website points its "Events" link at once Hivebrite is retired. Same query as
// /api/public/events (src/lib/events-directory.ts).
//
// Presentation lives in src/components/events/. This file only queries and maps
// rows to plain card data. The root carries `data-events-directory` and the BGC
// skin is switched on with `data-events-skin` (tokens in globals.css).

const PAGE_MAX_LIMIT = 200;

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const program = await getProgram();
  const brand = brandForHeaders(await headers());
  return { title: pageTitleFor(brand, "Events", program.organization ?? program.name) };
}

const INTRO: Record<string, string> = {
  bgc: "Workshops, webinars, and meetups for girls who want to build with technology.",
};
const DEFAULT_INTRO = "Workshops and events you can join. Pick one and save your spot.";
const BCC_INTRO = "Free workshops, meetups, and career events from Beyond Code Collective. Pick one and you are in.";

/** First sentence or two of the description, plain text, for card blurbs. */
function blurbOf(description: string | null): string | null {
  const text = descriptionToText(description).split("\n")[0].replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length <= 140 ? text : `${text.slice(0, 137).replace(/\s+\S*$/, "")}...`;
}

function dateBadge(iso: string, timezone: string) {
  const d = new Date(iso);
  return {
    month: d.toLocaleDateString("en-US", { month: "short", timeZone: timezone }),
    day: d.toLocaleDateString("en-US", { day: "numeric", timeZone: timezone }),
  };
}

export default async function EventsIndexPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseEventsQuery(await searchParams, PAGE_MAX_LIMIT);
  const program = await getProgram();
  // The apex (marketing) context has no programs row and no events of its own: it lists BCC's.
  // On a brand host (learn.wearebcc.org / learn.wearebgc.org) the scope is that brand's programs only.
  const svc = createServiceClient();
  const reqHeaders = await headers();
  const brand = brandForHeaders(reqHeaders);
  // The list never mixes brands: the apex and unknown hosts list BCC events only.
  const listBrand = eventsBrandForHost(reqHeaders.get("x-forwarded-host") ?? reqHeaders.get("host"));
  const programId = brand || program.slug === MARKETING_SLUG ? await programIdsForBrand(svc, listBrand) : await getProgramId();
  const [{ rows: dbRows, taken, hasMore }, categories] = await Promise.all([
    queryEvents(svc, programId, filters),
    listCategories(svc, programId),
  ]);
  // Local preview only: no-op unless EVENTS_OVERLAY_DIR is set outside production.
  const rows = brand === "bgc" ? mergeOverlay(dbRows, programId, filters).slice(0, filters.limit) : dbRows;

  const tbc = await dateTbcIds(svc, rows.map((e) => e.id));

  // A landing page that hosts the event is the page to send parents to.
  const { data: landings } = rows.length
    ? await svc.from("landing_pages").select("slug, event_slug, programs(slug)").eq("published", true).is("archived_at", null).in("event_slug", rows.map((e) => e.slug))
    : { data: [] };
  const landingFor = new Map<string, string>();
  for (const l of (landings ?? []) as unknown as { slug: string; event_slug: string; programs: unknown }[]) {
    landingFor.set(l.event_slug, landingPath({ programSlug: embeddedProgramSlug(l.programs), slug: l.slug }));
  }
  const isPast = filters.when === "past";
  const bgcSkin = brand ? brand === "bgc" : program.slug === "bgc";
  const hrefFor = (e: EventRow) => eventCardHref({ slug: e.slug, landingHref: landingFor.get(e.slug), branded: Boolean(brand) || bgcSkin });
  const cards: EventCardData[] = rows.map((e) => {
    const left = e.capacity == null ? null : Math.max(0, e.capacity - (taken.get(e.id) ?? 0));
    const full = left === 0;
    const isTbc = tbc.has(e.id);
    const badge = isTbc ? { month: "Date", day: "TBA" } : dateBadge(e.starts_at, e.timezone);
    const formatLabel = EVENT_FORMATS.find((f) => f.value === e.format)?.label ?? null;
    const past = !isTbc && (isPast || e.status === "closed");
    return {
      key: e.id,
      href: hrefFor(e),
      title: e.title,
      coverUrl: e.cover_image_url,
      month: badge.month,
      day: badge.day,
      weekday: isTbc ? null : new Date(e.starts_at).toLocaleDateString("en-US", { weekday: "short", timeZone: e.timezone }),
      blurb: blurbOf(e.description),
      when: isTbc ? DATE_TBC_LABEL : formatEventWhen(e.starts_at, e.ends_at, e.timezone),
      where: e.location ?? (e.join_url ? "Online" : null),
      formatLabel,
      categories: e.categories ?? [],
      ageLabel: ageLabel(e.age_min, e.age_max),
      organizer: e.organizer_name,
      seat:
        e.status === "closed" || left == null || !(e.show_remaining_seats || full)
          ? { kind: "none" }
          : full
            ? e.waitlist_enabled
              ? { kind: "waitlist" }
              : { kind: "full" }
            : { kind: "left", n: left },
      canceled: isCanceledTitle(e.title),
      past,
    };
  });

  // Entry affordance for the BGC skin: Sign in, or "Go to my dashboard" when signed in.
  let signedIn = false;
  if (bgcSkin || brand === "bcc") {
    const { data } = await (await createClient()).auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  }

  return (
    <EventsDirectoryView
      entry={bgcSkin || brand === "bcc" ? { signedIn } : null}
      skin={bgcSkin ? "bgc" : eventsSkinForBrand(brand)}
      orgLabel={brand === "bgc" ? "Black Girls Code" : (program.organization ?? program.name)}
      intro={INTRO[program.slug] ?? (brand === "bcc" ? BCC_INTRO : DEFAULT_INTRO)}
      filters={{ when: filters.when, q: filters.q ?? "", category: filters.category ?? "", format: filters.format ?? "" }}
      categories={categories}
      formats={EVENT_FORMATS}
      events={cards}
      hasMore={hasMore}
      loadMoreHref={`/events${eventsQueryString({ ...filters, limit: Math.min(PAGE_MAX_LIMIT, filters.limit + DEFAULT_LIMIT) })}`}
      clearHref={`/events${eventsQueryString({ when: filters.when })}`}
    />
  );
}
