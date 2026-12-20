import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, DoorOpen, RocketLaunch, Ticket } from "@phosphor-icons/react/dist/ssr";
import { BccSiteHeader } from "@/components/events/bcc-site-header";
import { BccSiteFooter } from "@/components/events/bcc-site-footer";
import { LearnLiveCard } from "@/components/learn/learn-live-card";
import { LearnSeriesTile } from "@/components/learn/learn-series-tile";
import { bccFontClass } from "@/components/events/bcc-font";
import { ageLabel, isCanceledTitle, type EventCardData } from "@/components/events/types";
import { TopicFilter } from "@/components/library/topic-filter";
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
const WHY = [
  { Icon: Ticket, lead: "Free.", body: "Every seat is free, in the room or on video." },
  { Icon: DoorOpen, lead: "No prerequisite.", body: "Start where you are. Live sessions have a teacher in the room." },
  { Icon: RocketLaunch, lead: "A real next step.", body: "Build an app, make a game, or work toward a CompTIA certification." },
];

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
    .map((s) => {
      const t = startTarget(s, new Map());
      return { topic: s.category, node: <LearnSeriesTile s={s} href={t ? videoHref(s, t.video) : `/library/${s.slug}`} /> };
    });

  return (
    <div data-events-directory data-events-skin="bcc" className={`flex min-h-screen flex-col bg-white text-ink ${bccFontClass}`}>
      <BccSiteHeader signedIn={false} current="events" />
      <main data-bcc-learn className="flex-1">
        <header data-learn-hero>
          <div data-learn-wrap>
            <h1 data-learn-headline className="font-display">Take a seat, or press play.</h1>
            <p data-learn-lede>Sit in with a teacher, or work through a series at your own speed. Either way, there is a person to talk to.</p>
            <div data-learn-actions>
              <Link href={SIGN_UP.href} data-learn-signup className="font-mono">
                {SIGN_UP.label}
                <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
              <Link href={SIGN_IN.href} data-learn-signin className="font-mono">{SIGN_IN.label}</Link>
            </div>
            <ul data-learn-why>
              {WHY.map(({ Icon, lead, body }, i) => (
                <li key={lead} style={{ "--i": i } as React.CSSProperties}>
                  <span data-learn-why-icon aria-hidden="true"><Icon size={32} weight="bold" /></span>
                  <span>
                    <b className="font-display">{lead}</b>
                    <span>{body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </header>

        <section id="live" aria-labelledby="learn-live" data-learn-live>
          <div data-learn-wrap>
            <h2 id="learn-live" className="font-display" data-learn-h2>Live sessions</h2>
            {cards.length > 0 ? (
              <ul data-learn-cards>
                {cards.map((e) => (
                  <LearnLiveCard key={e.key} e={e} />
                ))}
              </ul>
            ) : (
              <p data-learn-empty>Nothing on the calendar right now. New sessions are posted every week.</p>
            )}
          </div>
        </section>

        <section id="on-demand" aria-labelledby="learn-on-demand" data-learn-series>
          <div data-learn-wrap>
            <h2 id="learn-on-demand" className="font-display" data-learn-h2>Video series</h2>
            {items.length > 0 ? (
              <TopicFilter items={items} />
            ) : (
              <p data-learn-empty>Video series open soon.</p>
            )}
          </div>
        </section>
      </main>
      <BccSiteFooter />
    </div>
  );
}
