import Link from "next/link";
import { getProgram, getProgramId } from "@/lib/programs/server";
import { MARKETING_SLUG } from "@/lib/programs/marketing";
import { createServiceClient } from "@/lib/supabase/server";
import { EVENT_FORMATS, formatEventWhen, type EventRow } from "@/lib/events";
import {
  DEFAULT_LIMIT,
  eventsQueryString,
  listCategories,
  parseEventsQuery,
  plainText,
  queryEvents,
  type EventWhen,
} from "@/lib/events-directory";
import { buttonClass } from "@/components/ui";
import { embeddedProgramSlug, landingPath } from "@/lib/landing-pages";

// Public events directory for the current program: the page a program's
// website points its "Events" link at once Hivebrite is retired. Same query as
// /api/public/events (src/lib/events-directory.ts).
//
// Theming hooks for the design pass: the root carries `data-events-directory`,
// cards carry `data-events-card`, and every color is a skin token
// (primary / ink / rule / surface), so a program skin restyles it without
// touching this file.

const PAGE_MAX_LIMIT = 200;

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const program = await getProgram();
  return { title: `Events · ${program.organization ?? program.name}` };
}

const CHIPS: { when: EventWhen; label: string }[] = [
  { when: "upcoming", label: "Upcoming" },
  { when: "next7", label: "Next 7 days" },
  { when: "next30", label: "Next 30 days" },
  { when: "past", label: "Past" },
];

const FIELD =
  "rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none";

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
  // The apex (marketing) context has no programs row and no events of its own: show every program's.
  const allPrograms = program.slug === MARKETING_SLUG;
  const programId = allPrograms ? null : await getProgramId();
  const svc = createServiceClient();
  const [{ rows, taken, hasMore }, categories] = await Promise.all([
    queryEvents(svc, programId, filters),
    listCategories(svc, programId),
  ]);

  // A landing page that hosts the event is the page to send parents to.
  const { data: landings } = rows.length
    ? await svc.from("landing_pages").select("slug, event_slug, programs(slug)").eq("published", true).is("archived_at", null).in("event_slug", rows.map((e) => e.slug))
    : { data: [] };
  const landingFor = new Map<string, string>();
  for (const l of (landings ?? []) as unknown as { slug: string; event_slug: string; programs: unknown }[]) {
    landingFor.set(l.event_slug, landingPath({ programSlug: embeddedProgramSlug(l.programs), slug: l.slug }));
  }
  const hrefFor = (e: EventRow) => landingFor.get(e.slug) ?? `/events/${e.slug}/register`;
  const isPast = filters.when === "past";
  const filtered = Boolean(filters.q || filters.category || filters.format);

  return (
    <div data-events-directory className="min-h-screen bg-neutral-50">
      <div className="mx-auto w-full max-w-5xl px-5 pt-10 pb-20">
        <p className="text-xs font-medium tracking-wide text-primary uppercase">{program.organization ?? program.name}</p>
        <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">{isPast ? "Past events" : "Upcoming events"}</h1>

        <nav aria-label="Time range" className="mt-6 flex flex-wrap gap-2">
          {CHIPS.map((c) => {
            const on = c.when === filters.when;
            return (
              <Link
                key={c.when}
                href={`/events${eventsQueryString({ ...filters, when: c.when, limit: DEFAULT_LIMIT })}`}
                aria-current={on ? "page" : undefined}
                className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${
                  on ? "border-primary bg-primary text-white" : "border-rule bg-white text-ink hover:border-ink"
                }`}
              >
                {c.label}
              </Link>
            );
          })}
        </nav>

        <form method="get" action="/events" className="mt-4 flex flex-wrap gap-2">
          {filters.when !== "upcoming" && <input type="hidden" name="when" value={filters.when} />}
          <input type="search" name="q" defaultValue={filters.q} placeholder="Search events" aria-label="Search events" className={`${FIELD} min-w-0 flex-1 basis-56`} />
          {categories.length > 0 && (
            <select name="category" defaultValue={filters.category} aria-label="Category" className={FIELD}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <select name="format" defaultValue={filters.format} aria-label="Format" className={FIELD}>
            <option value="">Any format</option>
            {EVENT_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <button type="submit" className={buttonClass("secondary", "md")}>
            Search
          </button>
          {filtered && (
            <Link href={`/events${eventsQueryString({ when: filters.when })}`} className={buttonClass("ghost", "md")}>
              Clear
            </Link>
          )}
        </form>

        {rows.length === 0 ? (
          <p className="mt-8 rounded-lg border border-rule bg-white px-5 py-8 text-center text-sm text-ink-soft">
            {filtered ? "No events match those filters." : isPast ? "No past events yet." : "Nothing scheduled right now. Check back soon."}
          </p>
        ) : (
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((e) => {
              const left = e.capacity == null ? null : Math.max(0, e.capacity - (taken.get(e.id) ?? 0));
              const full = left === 0;
              const badge = dateBadge(e.starts_at, e.timezone);
              const closed = e.status === "closed";
              const blurb = plainText(e.description, 140);
              const formatLabel = EVENT_FORMATS.find((f) => f.value === e.format)?.label;
              const tags = [...(formatLabel ? [formatLabel] : []), ...(e.categories ?? [])];
              return (
                <li key={e.id} data-events-card className="flex flex-col overflow-hidden rounded-lg border border-rule bg-white">
                  <div className="relative aspect-[16/9] bg-surface">
                    {e.cover_image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={e.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    )}
                    <div className="absolute top-3 left-3 rounded-md bg-white px-2.5 py-1 text-center leading-tight shadow-sm">
                      <p className="text-micro font-semibold tracking-wide text-primary uppercase">{badge.month}</p>
                      <p className="text-base font-bold text-ink">{badge.day}</p>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <h2 className="text-base font-bold text-ink">{e.title}</h2>
                    <p className="text-sm text-ink-soft">{formatEventWhen(e.starts_at, e.ends_at, e.timezone)}</p>
                    {(e.location || e.join_url) && <p className="text-sm text-ink-soft">{e.location ?? "Online"}</p>}
                    {blurb && <p className="text-sm text-ink-soft">{blurb}</p>}
                    {tags.length > 0 && (
                      <ul className="flex flex-wrap gap-1.5">
                        {tags.map((t) => (
                          <li key={t} className="rounded-full bg-surface px-2.5 py-0.5 text-micro text-ink-soft">
                            {t}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-auto flex items-center justify-between gap-3 pt-3">
                      <span className="text-xs text-ink-soft">
                        {closed || isPast
                          ? ""
                          : left != null && (e.show_remaining_seats || full)
                            ? full
                              ? e.waitlist_enabled ? "Full · waitlist open" : "Full"
                              : `${left} spot${left === 1 ? "" : "s"} left`
                            : ""}
                      </span>
                      {closed || isPast ? null : full && !e.waitlist_enabled ? (
                        <span className="text-sm text-ink-soft">Full</span>
                      ) : (
                        <Link href={hrefFor(e)} className={buttonClass(full ? "secondary" : "primary", "md")}>
                          {full ? "Join waitlist" : "Register"}
                        </Link>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {hasMore && (
          <div className="mt-8 text-center">
            <Link
              href={`/events${eventsQueryString({ ...filters, limit: Math.min(PAGE_MAX_LIMIT, filters.limit + DEFAULT_LIMIT) })}`}
              scroll={false}
              className={buttonClass("secondary", "md")}
            >
              Load more
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
