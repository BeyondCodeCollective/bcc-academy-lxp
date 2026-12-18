import { BccSiteHeader } from "./bcc-site-header";
import { BccAppHeader } from "@/components/bcc/app-header";
import { bccFontClass } from "./bcc-font";
import Link from "next/link";
import { CalendarBlank, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { BgcEventsHeader } from "./bgc-header";
import { EventCard } from "./event-card";
import { BccFlyerCard } from "./bcc-flyer-card";
import type { EventCardData } from "./types";

// The events directory, presentation only. The page does the querying and
// hands this plain data. Filters are one GET form: the time chips are submit
// buttons (name=when), so they are real buttons with a pressed state, keep the
// search terms, and need no JavaScript.

export type DirectoryFilters = {
  when: "upcoming" | "next7" | "next30" | "past" | "all";
  q: string;
  category: string;
  format: string;
};

const CHIPS: { when: DirectoryFilters["when"]; label: string }[] = [
  { when: "upcoming", label: "Upcoming" },
  { when: "next7", label: "Next 7 days" },
  { when: "next30", label: "Next 30 days" },
  { when: "past", label: "Past" },
];

const FIELD =
  "h-11 w-full border border-[var(--rule)] bg-white px-3 text-ink placeholder:text-ink-faint focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

export function EventsDirectoryView({
  entry,
  showLibrary = false,
  skin,
  orgLabel,
  intro,
  filters,
  categories,
  formats,
  events,
  hasMore,
  loadMoreHref,
  clearHref,
}: {
  /** Sign-in affordance for programs where this page is the front door. */
  entry: { signedIn: boolean } | null;
  /** Show the Library tab in the BCC header (admins only until launch). */
  showLibrary?: boolean;
  skin: string | null;
  orgLabel: string;
  intro: string;
  filters: DirectoryFilters;
  categories: string[];
  formats: { value: string; label: string }[];
  events: EventCardData[];
  hasMore: boolean;
  loadMoreHref: string;
  clearHref: string;
}) {
  const bgc = skin === "bgc";
  const field = `${FIELD} ${bgc ? "rounded-full px-4" : "rounded-lg px-3"}`;
  const isPast = filters.when === "past";
  const filtered = Boolean(filters.q || filters.category || filters.format);
  // Signed-in BCC pages carry "Events" in the header, so the section title drops the word.
  const noun = skin === "bcc" && entry?.signedIn ? "" : " events";
  const sectionTitle = isPast ? `Past${noun}` : filters.when === "next7" ? "Next 7 days" : filters.when === "next30" ? "Next 30 days" : `Upcoming${noun}`;
  return (
    <div data-events-directory data-events-skin={skin ?? undefined} className={`min-h-screen text-ink ${bgc ? "bg-[var(--events-cream)]" : "bg-white"} ${skin === "bcc" ? bccFontClass : ""}`}>
      {bgc && <BgcEventsHeader entry={entry} />}
      {skin === "bcc" && (entry?.signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} library={showLibrary} />)}
      <header data-events-directory-hero className="bg-[var(--events-hero,color-mix(in_srgb,var(--primary)_12%,white))] text-[var(--events-hero-ink,var(--events-ink,var(--ink)))]">
        <div className={`mx-auto w-full max-w-7xl px-4 ${entry && skin !== "bcc" && !bgc ? "pt-6 sm:pt-8" : bgc ? "pt-10 sm:pt-16" : "pt-12 sm:pt-16"} pb-10 sm:px-6 sm:pb-14`}>
          {entry && skin !== "bcc" && !bgc && (
            <div className="flex justify-end">
              <Link
                href={entry.signedIn ? "/dashboard" : "/login"}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-[var(--events-ink,var(--ink))] px-4 text-sm font-semibold text-[var(--events-ink,var(--ink))] transition-colors hover:bg-[var(--events-ink,var(--ink))] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
              >
                {entry.signedIn ? "Go to my dashboard" : "Sign in"}
              </Link>
            </div>
          )}
          {skin === "bcc" ? (
            // Signed in: the app header already carries every link this trail would repeat.
            !entry?.signedIn && <nav aria-label="Breadcrumb" className="font-mono text-sm text-black/85">
              <a href="https://www.wearebcc.org/en" className="hover:text-[var(--primary)]">Home</a> / <span aria-current="page">Events</span>
            </nav>
          ) : (
            <p className={`font-mono text-xs font-semibold tracking-[0.2em] text-[var(--events-hero-ink,var(--events-ink,var(--ink)))] uppercase ${entry && !bgc ? "mt-6 sm:mt-8" : ""}`}>[ {orgLabel} ]</p>
          )}
          <h1 className={`${skin === "bcc" ? (entry?.signedIn ? "" : "mt-6 sm:mt-8") : "mt-3"} font-display font-black text-[var(--events-hero-ink,var(--events-ink,var(--ink)))] ${bgc ? "text-5xl sm:text-7xl" : "text-4xl sm:text-6xl"}`}>{skin === "bcc" && entry?.signedIn ? "Coming up" : "Events"}</h1>
          <p className="mt-4 max-w-xl text-base text-[var(--events-hero-ink,var(--events-ink,var(--ink)))]/80 sm:text-lg">{intro}</p>
        </div>
      </header>
      {bgc && <div className="events-checker" aria-hidden="true" />}

      <main className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">
        <form method="get" action="/events" className={bgc ? "mt-8 rounded-2xl bg-white p-4 sm:p-6" : "pt-8"} role="search" aria-label="Find events">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div>
              <label htmlFor="ev-q" className="mb-1.5 block text-sm font-medium text-ink">
                Search events
              </label>
              <div className="relative">
                <MagnifyingGlass size={18} aria-hidden="true" className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-faint ${bgc ? "left-4" : "left-3"}`} />
                <input id="ev-q" type="search" name="q" defaultValue={filters.q} placeholder="Type a keyword" className={`${field} ${bgc ? "pl-11" : "pl-10"}`} />
              </div>
            </div>
            <div>
              <label htmlFor="ev-format" className="mb-1.5 block text-sm font-medium text-ink">
                Location
              </label>
              <select id="ev-format" name="format" defaultValue={filters.format} className={field}>
                <option value="">Online and in person</option>
                {formats.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            {categories.length > 0 ? (
              <div>
                <label htmlFor="ev-cat" className="mb-1.5 block text-sm font-medium text-ink">
                  Category
                </label>
                <select id="ev-cat" name="category" defaultValue={filters.category} className={field}>
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="hidden lg:block" />
            )}
            <div className="flex items-end gap-2">
              {/* First submit button in the form: Enter in the search box lands here and keeps the time range. */}
              <button
                type="submit"
                name="when"
                value={filters.when}
                className={`inline-flex h-11 items-center justify-center bg-[var(--events-ink,var(--ink))] text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${bgc ? "rounded-full px-6" : "rounded-lg px-5"}`}
              >
                Search
              </button>
              {filtered && (
                <Link
                  href={clearHref}
                  className="inline-flex h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold text-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                >
                  Clear filters
                </Link>
              )}
            </div>
          </div>

          <div role="group" aria-label="Time range" className="mt-6 flex flex-wrap gap-2">
            {CHIPS.map((c) => {
              const on = c.when === filters.when;
              return (
                <button
                  key={c.when}
                  type="submit"
                  name="when"
                  value={c.when}
                  aria-pressed={on}
                  className={`inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${
                    bgc
                      ? on
                        ? "bg-[var(--events-ink)] text-white"
                        : "bg-white text-ink shadow-[inset_0_0_0_1.5px_var(--events-ink)] hover:bg-[var(--events-cream)]"
                      : on
                        ? "bg-primary text-[var(--on-primary,#fff)]"
                        : "bg-paper-tint text-ink hover:bg-[color-mix(in_srgb,var(--ink)_14%,white)]"
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </form>

        <h2 className={`mt-10 font-display text-ink ${bgc ? "text-3xl font-black" : "text-2xl font-bold"}`} aria-live="polite">
          {sectionTitle}
        </h2>

        {events.length === 0 ? (
          <div data-events-empty className={`mt-6 flex flex-col items-center rounded-2xl px-6 py-14 text-center ${bgc ? "bg-white" : "bg-paper-tint"}`}>
            <CalendarBlank size={36} weight="duotone" aria-hidden="true" className="text-ink" />
            <p className="mt-3 font-display text-lg font-bold text-ink">
              {filtered ? "No events match those filters" : isPast ? "No past events yet" : "Nothing scheduled right now"}
            </p>
            <p className="mt-1 max-w-sm text-sm text-ink-soft">
              {filtered
                ? "Try a different keyword, or clear the filters to see everything."
                : isPast
                  ? "Events show up here after they end."
                  : "New events are added often. Check back soon."}
            </p>
            {filtered ? (
              <Link href={clearHref} className={`mt-5 inline-flex h-11 items-center bg-primary text-sm font-semibold text-[var(--on-primary,#fff)] ${bgc ? "rounded-full px-6" : "rounded-lg px-5"} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]`}>
                Clear filters
              </Link>
            ) : null}
          </div>
        ) : (
          <ul
            data-bcc-board={skin === "bcc" ? "" : undefined}
            className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {events.map((e, i) =>
              skin === "bcc" ? <BccFlyerCard key={e.key} e={e} index={i} /> : <EventCard key={e.key} e={e} orgLabel={orgLabel} bgc={bgc} />,
            )}
          </ul>
        )}

        {hasMore && (
          <div className="mt-10 text-center">
            <Link
              href={loadMoreHref}
              scroll={false}
              className={`events-cta inline-flex items-center bg-primary font-semibold text-[var(--on-primary,#fff)] hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${bgc ? "h-12 rounded-full px-8 text-base" : "h-11 rounded-lg px-6 text-sm"}`}
            >
              Load more
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
