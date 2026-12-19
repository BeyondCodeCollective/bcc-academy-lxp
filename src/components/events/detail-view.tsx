import type { ReactNode } from "react";
import Link from "next/link";
import { CalendarPlus, CalendarX, Clock, MapPin, VideoCamera, Info } from "@phosphor-icons/react/dist/ssr";
import { BgcEventsHeader } from "./bgc-header";
import { Chip, EventCoverFallback, EventDateBadge, SeatState } from "./event-card";
import { LEARN_LIVE } from "@/lib/bcc-site-nav";
import { BccSiteHeader } from "./bcc-site-header";
import { BccAppHeader } from "@/components/bcc/app-header";
import { bccFontClass } from "./bcc-font";
import { ShareButton } from "./share-button";
import type { EventSeat } from "./types";
import { isRichDescription, sanitizeDescriptionHtml } from "@/lib/rich-description";

// Event detail, presentation only. The registration form is passed in as
// children. BCC shows it inline in the right column; other skins keep the
// Register button that jumps to the form in #register below.

export type EventDetailData = {
  skin: string | null;
  /** Sign-in affordance, passed for programs where the events pages are the front door. */
  entry?: { signedIn: boolean } | null;
  /** Signed-in state, shown in the BCC site header. */
  signedIn?: boolean;
  /** Show the Library tab in the BCC header (admins only until launch). */
  orgLabel: string;
  title: string;
  coverUrl: string | null;
  month: string;
  day: string;
  when: string;
  where: string | null;
  isVirtual: boolean;
  /** Hybrid: the address above, and the event is also streamed. Never carries the join link. */
  alsoOnline?: boolean;
  description: string | null;
  organizer: string | null;
  categories: string[];
  ageLabel: string | null;
  formatLabel: string | null;
  seat: EventSeat;
  maxPerRegistration: number;
  canceled: boolean;
  past: boolean;
  closed: boolean;
  calendar: { google: string; ics: string } | null;
  /** Date not set yet: show "Date to be announced" instead of a time. */
  dateTbc?: boolean;
  /** BCC only: the campaign landing page for this event (schedule, instructors, partners), when one is published. */
  programDetailsHref?: string | null;
  /** Registration happens off-site: the button links there instead of opening the dialog. */
  externalRegisterUrl?: string | null;
  /** Button text for the outside link; defaults to "Register for this event". */
  externalCtaLabel?: string | null;
  /** The event's own button text for its on-site sign-up ("Join the waitlist", "Express interest"); null keeps the default. */
  ctaLabel?: string | null;
};

const REGISTER_BTN =
  "events-cta flex h-12 w-full items-center justify-center bg-primary px-5 text-base font-bold text-[var(--on-primary,#fff)] hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

const LINK_BTN =
  "inline-flex h-11 items-center gap-2 rounded-lg px-1 text-sm font-semibold text-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2.5 rounded-xl bg-paper-tint in-data-[events-skin=bgc]:bg-white px-4 py-3 text-sm font-medium text-ink">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{children}</span>
    </p>
  );
}

export function EventDetailView({ d, children, registered }: { d: EventDetailData; children?: ReactNode; registered?: ReactNode }) {
  const bgc = d.skin === "bgc";
  const inlineForm = d.skin === "bcc";
  const registrable = !d.canceled && !d.past && !d.closed && d.seat.kind !== "full";
  const WhereIcon = d.isVirtual ? VideoCamera : MapPin;
  const chips = [...(d.ageLabel ? [d.ageLabel] : []), ...d.categories, ...(d.formatLabel ? [d.formatLabel] : [])];
  const hostedAndCategories = (
    <>
            {d.organizer && (
              <section className="mt-8" aria-labelledby="org-heading">
                <h2 id="org-heading" className="font-mono text-xs font-semibold tracking-[0.15em] text-ink-soft uppercase">
                  Hosted by
                </h2>
                <p className="mt-1.5 text-base font-medium">{d.organizer}</p>
              </section>
            )}

            {chips.length > 0 && (
              <section className="mt-6" aria-labelledby="cats-heading">
                <h2 id="cats-heading" className="font-mono text-xs font-semibold tracking-[0.15em] text-ink-soft uppercase">
                  Categories
                </h2>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {chips.map((c) => (
                    <Chip key={c}>{c}</Chip>
                  ))}
                </ul>
              </section>
            )}
    </>
  );
  return (
    <div data-events-directory data-events-skin={d.skin ?? undefined} {...(d.skin === "bcc" && d.signedIn ? { "data-bcc-col-page": "" } : {})} className={`min-h-screen text-ink ${bgc ? "bg-[var(--events-cream)]" : "bg-white"} ${d.skin === "bcc" ? bccFontClass : ""}`}>
      {bgc && <BgcEventsHeader entry={d.entry ?? null} />}
      {d.skin === "bcc" && (d.signedIn ? <BccAppHeader /> : <BccSiteHeader signedIn={false} current="events" />)}
      {d.skin === "bcc" ? (
        <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6">
          <a
            href={LEARN_LIVE}
            className="inline-flex h-11 items-center font-mono text-xs font-semibold tracking-[0.15em] text-ink uppercase underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
          >
            [ All sessions ]
          </a>
        </div>
      ) : (
        <div className="bg-[var(--events-hero,color-mix(in_srgb,var(--primary)_12%,white))]">
          <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6">
            <Link
              href="/events"
              className="inline-flex h-11 items-center font-mono text-xs font-semibold tracking-[0.15em] text-[var(--events-hero-ink,var(--events-ink,var(--ink)))] uppercase underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              {`[ All ${d.orgLabel} events ]`}
            </Link>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl px-4 pt-8 pb-16 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
          <aside className="lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1 lg:self-start">
            <div className="flex items-start gap-3">
              <EventDateBadge month={d.month} day={d.day} muted={d.canceled || d.past} />
              <h1 className="min-w-0 font-display text-3xl leading-tight font-black sm:text-4xl">
                {d.canceled && <span className="sr-only">Canceled: </span>}
                {d.title}
              </h1>
            </div>

            <div className="mt-5 space-y-2 text-base">
              <p className="flex items-start gap-2.5">
                <Clock size={20} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{d.when}</span>
              </p>
              {d.where && (
                <p className="flex items-start gap-2.5">
                  <WhereIcon size={20} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span className="whitespace-pre-line">{d.where}</span>
                </p>
              )}
              {d.alsoOnline && (
                <p className="flex items-start gap-2.5">
                  <VideoCamera size={20} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>Also online. Registered guests get the link.</span>
                </p>
              )}
            </div>

            <div className="mt-5 space-y-3">
              {d.canceled && (
                <Notice icon={<CalendarX size={20} weight="bold" aria-hidden="true" />}>This event was canceled.</Notice>
              )}
              {!d.canceled && d.past && (
                <Notice icon={<Info size={20} weight="bold" aria-hidden="true" />}>This event has ended.</Notice>
              )}
              {!d.canceled && !d.past && d.closed && (
                <Notice icon={<Info size={20} weight="bold" aria-hidden="true" />}>Registration for this event is closed.</Notice>
              )}
              {!d.canceled && !d.past && !d.closed && d.seat.kind === "full" && (
                <Notice icon={<Info size={20} weight="bold" aria-hidden="true" />}>This event is full.</Notice>
              )}
              {!d.canceled && !d.past && !d.closed && d.seat.kind === "waitlist" && (
                <Notice icon={<Info size={20} weight="bold" aria-hidden="true" />}>
                  This event is full. Join the waitlist and we will email you if a spot opens.
                </Notice>
              )}
              {registrable && d.externalRegisterUrl && (
                <a href={d.externalRegisterUrl} data-bcc-cta className={`${REGISTER_BTN} ${bgc ? "rounded-full" : "rounded-lg"}`}>
                  {d.externalCtaLabel ?? "Register for this event"}
                </a>
              )}
              {registrable && !d.externalRegisterUrl && children && !inlineForm && (
                <a href="#register" data-bcc-cta className={`${REGISTER_BTN} ${bgc ? "rounded-full" : "rounded-lg"}`}>
                  {d.ctaLabel ?? (d.seat.kind === "waitlist" ? "Join the waitlist" : "Register for this event")}
                </a>
              )}
            </div>

            {inlineForm && hostedAndCategories}

            {inlineForm && !d.canceled && !d.past && registered && (
              <section id="register" aria-label="Your registration" className="mt-5 scroll-mt-6">
                {registered}
              </section>
            )}

            {inlineForm && registrable && children && !registered && (
              <section id="register" aria-label="Register" className="mt-5 scroll-mt-6">
                {children}
              </section>
            )}

            {d.calendar && !d.canceled && !d.past && (
              <div className="mt-3 flex flex-wrap items-center gap-x-5">
                <a href={d.calendar.google} target="_blank" rel="noopener noreferrer" className={LINK_BTN}>
                  <CalendarPlus size={18} weight="bold" aria-hidden="true" />
                  Add to Google Calendar
                </a>
                <a href={d.calendar.ics} download="event.ics" className={LINK_BTN}>
                  Download .ics
                </a>
              </div>
            )}

            {d.programDetailsHref && (
              <div className="mt-3">
                <Link href={d.programDetailsHref} className={LINK_BTN}>
                  Full program details
                </Link>
              </div>
            )}

            {!inlineForm && hostedAndCategories}

            <div className="mt-6">
              <ShareButton title={d.title} />
            </div>
          </aside>
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <div className={`overflow-hidden bg-paper-tint ${bgc ? "rounded-[20px]" : "rounded-2xl"} ${d.canceled ? "opacity-60 grayscale" : ""}`}>
              {d.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.coverUrl} alt="" className="h-auto max-h-[28rem] w-full object-contain" />
              ) : (
                <div className={bgc ? "aspect-[2/1]" : "aspect-[16/9]"}>
                  <EventCoverFallback label={d.orgLabel} bgc={bgc} />
                </div>
              )}
            </div>

            {d.description && (
              <section className="mt-8" aria-labelledby="about-heading">
                <h2 id="about-heading" className="font-display text-xl font-bold">
                  About this event
                </h2>
                {isRichDescription(d.description) ? (
                  <div
                    className="mt-3 max-w-prose space-y-4 text-base leading-relaxed text-ink-soft [&_a]:font-medium [&_a]:text-[var(--primary)] [&_a]:underline [&_a]:underline-offset-2 [&_h3]:font-display [&_h3]:text-lg [&_h3]:font-bold [&_h3]:text-ink [&_h4]:font-bold [&_h4]:text-ink [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_strong]:font-semibold [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-6"
                    // Sanitized to a fixed tag allowlist; see src/lib/rich-description.ts.
                    dangerouslySetInnerHTML={{ __html: sanitizeDescriptionHtml(d.description) }}
                  />
                ) : (
                  <p className="mt-3 max-w-prose text-base leading-relaxed whitespace-pre-line text-ink-soft">{d.description}</p>
                )}
              </section>
            )}

            <section className="mt-10" aria-labelledby="tickets-heading">
              <h2 id="tickets-heading" className="font-display text-xl font-bold">
                Tickets
              </h2>
              <div className="mt-3 flex items-center justify-between gap-4 border-t border-[var(--rule)] py-4">
                <div>
                  <p className="font-medium text-ink">General admission</p>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    {d.skin === "bcc" && d.maxPerRegistration <= 1
                      ? "One spot, in your name."
                      : `Up to ${d.maxPerRegistration} ${d.maxPerRegistration === 1 ? "person" : "people"} per registration.`}
                  </p>
                  {registrable && <SeatState seat={d.seat} className="mt-1.5" />}
                </div>
                <p className="font-display text-lg font-bold">Free</p>
              </div>
            </section>
          </div>

        </div>

        {children && !inlineForm && (
          <section id="register" className="mt-14 scroll-mt-6 border-t border-[var(--rule)] pt-4" aria-label="Register">
            {children}
          </section>
        )}
      </main>
    </div>
  );
}
