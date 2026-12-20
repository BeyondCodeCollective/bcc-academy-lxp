import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccSiteFooter } from "@/components/events/bcc-site-footer";
import { BccFlyerCard } from "@/components/events/bcc-flyer-card";
import { bccFontClass } from "@/components/events/bcc-font";
import { ageLabel, isCanceledTitle, type EventCardData } from "@/components/events/types";
import { TopicFilter } from "@/components/library/topic-filter";
import { SeriesCard } from "@/components/library/series-card";
import { SIGN_IN, SIGN_UP } from "@/lib/bcc-site-nav";
import { dateTbcIds, DATE_TBC_LABEL } from "@/lib/events-server";
import { EVENT_FORMATS, eventCtaLabel, formatEventWhen } from "@/lib/events";
import { eventCardHref, parseEventsQuery, queryEvents } from "@/lib/events-directory";
import { canSeeLibrary } from "@/lib/library/access";
import { getLibrary, videoHref } from "@/lib/library/data";
import { startTarget } from "@/lib/library/series-start";
import { LIBRARY_TOPICS } from "@/lib/library/topics";
import { brandForHeaders, programIdsForBrand } from "@/lib/programs/brand";
import { pageTitleFor } from "@/lib/site-meta";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { descriptionToText } from "@/lib/rich-description";

// The one public Learn page on learn.wearebcc.org: signed-out visitors to "/" are rewritten here
// (src/proxy.ts), so the URL stays clean. Live sessions first, then the free video series.
// Signed-in visitors never see it: "/" sends them to the dashboard.

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: pageTitleFor("bcc", "Learn", "Beyond Code Collective") };
}

const LIVE_LIMIT = 12;
const PHRASES = ["Free live sessions", "Video series", "Learn at your pace", "Every generation", "Join in minutes"];

function blurbOf(description: string | null): string | null {
  const text = descriptionToText(description).split("\n")[0].replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length <= 140 ? text : `${text.slice(0, 137).replace(/\s+\S*$/, "")}...`;
}

export default async function LearnPage() {
  // Direct visits while signed in belong on the dashboard; the root URL does this in the proxy.
  const { data: claims } = await (await createClient()).auth.getClaims();
  if (claims?.claims.sub) redirect("/dashboard");

  const reqHeaders = await headers();
  const svc = createServiceClient();
  const showLibrary = await canSeeLibrary();
  const filters = parseEventsQuery({}, LIVE_LIMIT);
  const programIds = brandForHeaders(reqHeaders) === "bcc" ? await programIdsForBrand(svc, "bcc") : [];
  const [{ rows, taken }, series] = await Promise.all([
    queryEvents(svc, programIds, { ...filters, limit: LIVE_LIMIT }),
    showLibrary ? getLibrary() : Promise.resolve([]),
  ]);
  const tbc = await dateTbcIds(svc, rows.map((e) => e.id));

  const cards: EventCardData[] = rows.map((e) => {
    const isTbc = tbc.has(e.id);
    const d = new Date(e.starts_at);
    const left = e.capacity == null ? null : Math.max(0, e.capacity - (taken.get(e.id) ?? 0));
    return {
      key: e.id,
      href: eventCardHref({ slug: e.slug }),
      title: e.title,
      coverUrl: e.cover_image_url,
      month: isTbc ? "Date" : d.toLocaleDateString("en-US", { month: "short", timeZone: e.timezone }),
      day: isTbc ? "TBA" : d.toLocaleDateString("en-US", { day: "numeric", timeZone: e.timezone }),
      weekday: isTbc ? null : d.toLocaleDateString("en-US", { weekday: "short", timeZone: e.timezone }),
      blurb: blurbOf(e.description),
      when: isTbc ? DATE_TBC_LABEL : formatEventWhen(e.starts_at, e.ends_at, e.timezone),
      where: e.location ?? (e.join_url ? "Online" : null),
      formatLabel: EVENT_FORMATS.find((f) => f.value === e.format)?.label ?? null,
      categories: e.categories ?? [],
      ageLabel: ageLabel(e.age_min, e.age_max),
      organizer: e.organizer_name,
      seat: left === 0 && e.waitlist_enabled ? { kind: "waitlist" } : left === 0 ? { kind: "full" } : { kind: "none" },
      ctaLabel: eventCtaLabel(e),
      canceled: isCanceledTitle(e.title),
      past: false,
    };
  });

  const topicRank = (c: string) => (LIBRARY_TOPICS as readonly string[]).indexOf(c) + 1 || LIBRARY_TOPICS.length + 1;
  const items = [...series]
    .sort((a, b) => topicRank(a.category) - topicRank(b.category) || a.position - b.position)
    .map((s, i) => {
      const t = startTarget(s, new Map());
      return { topic: s.category, node: <SeriesCard s={s} category={s.category} index={i} watched={0} href={t ? videoHref(s, t.video) : undefined} /> };
    });

  return (
    <div data-events-directory data-events-skin="bcc" className={`flex min-h-screen flex-col bg-white text-ink ${bccFontClass}`}>
      <BccSiteHeader signedIn={false} current="events" />
      <main className="flex-1">
        <header data-bcc-learn-hero className="overflow-hidden bg-[var(--events-hero,var(--paper-tint))] text-[var(--events-hero-ink,var(--ink))]">
          <div className="mx-auto w-full max-w-7xl px-4 pt-8 sm:px-6 sm:pt-10">
            <h1 data-bcc-hero-title="series" className="max-w-4xl font-display font-black">Take a seat, or press play</h1>
            <p className="mt-3 max-w-xl text-base text-black/80 sm:text-lg">Free sessions with real people, and video series you can start tonight.</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href={SIGN_UP.href} data-bcc-cta className="inline-flex min-h-11 items-center gap-2 px-5 font-mono">
                {SIGN_UP.label}
                <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
              <Link href={SIGN_IN.href} className="inline-flex min-h-11 items-center border-[1.5px] border-ink px-5 font-mono text-sm uppercase tracking-[0.08em] text-ink hover:bg-ink hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bcc-cobalt)]">
                {SIGN_IN.label}
              </Link>
            </div>
          </div>
          <div data-bcc-marquee aria-hidden="true" className="mt-6 border-y-[1.5px] border-ink bg-[var(--bcc-lemon)] py-2 font-mono text-sm uppercase tracking-[0.12em] text-black">
            <div data-bcc-marquee-track>
              {[0, 1].map((n) => (
                <ul key={n}>
                  {PHRASES.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        </header>

        <section id="live" aria-labelledby="learn-live" className="mx-auto w-full max-w-7xl scroll-mt-20 px-4 pt-8 sm:px-6 sm:pt-10">
          <h2 id="learn-live" className="font-display text-3xl font-black leading-none sm:text-4xl">Live sessions</h2>
          {cards.length > 0 ? (
            <ul data-bcc-board className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {cards.map((e, i) => (
                <BccFlyerCard key={e.key} e={e} index={i} />
              ))}
            </ul>
          ) : (
            <p className="mt-3 max-w-xl text-lg">Nothing on the calendar right now. New sessions are posted every week.</p>
          )}
        </section>

        <section id="on-demand" aria-labelledby="learn-on-demand" className="mx-auto w-full max-w-7xl scroll-mt-20 px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h2 id="learn-on-demand" className="font-display text-3xl font-black leading-none sm:text-4xl">Video series</h2>
          {items.length > 0 ? (
            <TopicFilter items={items} />
          ) : (
            <p className="mt-3 max-w-xl text-lg">Video series open soon.</p>
          )}
        </section>
      </main>
      <BccSiteFooter />
    </div>
  );
}
