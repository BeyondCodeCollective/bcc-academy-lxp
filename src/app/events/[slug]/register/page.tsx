import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EVENT_FORMATS, effectiveHiddenQuestions, eventCtaLabel, formatEventWhen, isListCta } from "@/lib/events";
import { getProgram } from "@/lib/programs/server";
import { EventDetailView } from "@/components/events/detail-view";
import { ageLabel, isCanceledTitle, isPastEvent, type EventSeat } from "@/components/events/types";
import { calendarLinks } from "@/components/events/calendar";
import { currentProgramIdOrNull, dateTbcIds, DATE_TBC_LABEL, getEventBySlug, landingHrefForEvent } from "@/lib/events-server";
import { brandForHeaders, eventsSkinForBrand } from "@/lib/programs/brand";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { seatsTaken } from "@/lib/events-waitlist";
import { overlayEventBySlug } from "@/lib/events-overlay";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { RegisterForm } from "./register-form";
import { QuickRegisterForm } from "./quick-register-form";
import { redirectEventToItsHost } from "@/lib/events-host-redirect";

// Public event registration. Outside /dashboard/* so the proxy does not gate
// it: a parent with no account registers one or more children here.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await getEventBySlug(slug, await currentProgramIdOrNull());
  return { title: event ? `Register: ${event.title}` : "Register" };
}

export default async function EventRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const event = (await getEventBySlug(slug, await currentProgramIdOrNull())) ?? overlayEventBySlug(slug, null);
  if (!event || event.status === "draft") notFound();
  if ("programOrg" in event) await redirectEventToItsHost(event.programOrg, `/events/${slug}/register`, await searchParams);
  // Local-preview overlay events link out; imported events never do (source_url stays in the DB for reference only).
  const externalUrl = "hivebrite" in event ? (event as { hivebrite: { registerUrl: string } }).hivebrite.registerUrl : (event.cta_url ?? null);
  const hivebrite = externalUrl ? { registerUrl: externalUrl } : null;

  const brand = brandForHeaders(await headers());
  // Independent lookups: run together instead of one after another.
  const [tbcIds, taken, program, claims] = await Promise.all([
    dateTbcIds(createServiceClient(), [event.id]),
    event.capacity == null ? Promise.resolve(0) : seatsTaken(event.id),
    getProgram(),
    brand === "bcc" || brand === "bgc" || brand === null ? createClient().then((c) => c.auth.getClaims()) : null,
  ]);
  const isTbc = tbcIds.has(event.id);
  const bcc = brand === "bcc";
  const when = isTbc ? DATE_TBC_LABEL : formatEventWhen(event.starts_at, event.ends_at, event.timezone);
  const left = event.capacity == null ? null : Math.max(0, event.capacity - taken);
  const full = left === 0 && !event.waitlist_enabled;
  const canceled = isCanceledTitle(event.title);
  const starts = new Date(event.starts_at);
  const closed = event.status === "closed";
  const past = !isTbc && isPastEvent(event.starts_at, event.ends_at);
  const badge = isTbc
    ? { month: "Date", day: "TBA" }
    : {
        month: starts.toLocaleDateString("en-US", { month: "short", timeZone: event.timezone }),
        day: starts.toLocaleDateString("en-US", { day: "numeric", timeZone: event.timezone }),
      };
  const bgcSkin = brand ? brand === "bgc" : program.slug === "bgc" || /black girls code/i.test(event.programName);
  // The BCC and BGC headers show Sign in or the dashboard link, so they need the session state.
  const signedIn = bcc || bgcSkin ? Boolean(claims?.data?.claims?.sub) : false;
  const sessionMail = bcc && signedIn ? await sessionEmail() : null;
  const mine = sessionMail && !canceled && !past ? await myRegistration(event.id, sessionMail) : null;
  const seat: EventSeat =
    event.status === "closed" || left == null || !(event.show_remaining_seats || left === 0)
      ? { kind: "none" }
      : left === 0
        ? event.waitlist_enabled
          ? { kind: "waitlist" }
          : { kind: "full" }
        : { kind: "left", n: left };

  return (
    <EventDetailView
      registered={
        mine ? (
          <RegisteredPanel
            waitlisted={mine.waitlisted}
            names={mine.names}
            onList={isListCta(eventCtaLabel(event))}
            // The join link goes only to a signed-in person who holds a confirmed spot.
            joinUrl={!mine.waitlisted && event.format !== "in_person" ? event.join_url : null}
            where={event.format !== "virtual" ? event.location : null}
          />
        ) : null
      }
      d={{
        skin: bgcSkin ? "bgc" : bcc ? eventsSkinForBrand(brand) : null,
        entry: bgcSkin ? { signedIn } : null,
        signedIn,
        dateTbc: isTbc,
        orgLabel: event.programName,
        title: event.title,
        coverUrl: event.cover_image_url,
        month: badge.month,
        day: badge.day,
        when,
        where: event.location?.trim() || (event.format === "in_person" ? "Venue to be announced" : "Online"),
        isVirtual: !event.location?.trim() && event.format !== "in_person",
        alsoOnline: event.format === "hybrid" && Boolean(event.location?.trim()),
        description: event.description,
        organizer: event.organizer_name,
        categories: event.categories ?? [],
        ageLabel: ageLabel(event.age_min, event.age_max),
        formatLabel: EVENT_FORMATS.find((f) => f.value === event.format)?.label ?? null,
        seat,
        maxPerRegistration: event.max_attendees_per_registration,
        canceled,
        past,
        closed,
        calendar: isTbc ? null : calendarLinks(event),
        externalCtaLabel: event.cta_url ? event.cta_label : null,
        ctaLabel: event.cta_url ? null : eventCtaLabel(event),
        externalRegisterUrl: hivebrite && !(canceled || past || closed || full) ? hivebrite.registerUrl : null,
        programDetailsHref: bcc ? await landingHrefForEvent(createServiceClient(), event.slug, event.id) : null,
      }}
    >
      {canceled || past || closed || full || hivebrite ? null : bcc ? (
        <QuickRegisterForm
          eventSlug={event.slug}
          eventTitle={event.title}
          when={when}
          waitlist={left === 0}
          spotsLeft={left}
          showSeats={event.show_remaining_seats}
          maxAttendees={event.max_attendees_per_registration}
          hiddenQuestions={effectiveHiddenQuestions(event.hidden_questions, false)}
          signedInEmail={sessionMail}
          ctaLabel={event.cta_url ? null : eventCtaLabel(event)}
        />
      ) : (
        <RegisterForm
          eventSlug={event.slug}
          eventTitle={event.title}
          maxAttendees={event.max_attendees_per_registration}
          spotsLeft={left}
          showSeats={event.show_remaining_seats}
          hiddenQuestions={effectiveHiddenQuestions(event.hidden_questions, "programOrg" in event ? event.programOrg === "bgc" : bgcSkin)}
          org={bgcSkin ? "bgc" : "bcc"}
          ctaLabel={event.cta_url ? null : eventCtaLabel(event)}
        />
      )}
    </EventDetailView>
  );
}

/** The signed-in person's own active registration for this event, if any. */
async function myRegistration(eventId: string, email: string): Promise<{ waitlisted: boolean; names: string[] } | null> {
  const { data } = await createServiceClient()
    .from("event_registrations")
    .select("event_attendees(first_name, last_name, status)")
    .eq("event_id", eventId)
    .eq("parent_email", email)
    .neq("status", "canceled")
    .limit(1)
    .maybeSingle<{ event_attendees: { first_name: string; last_name: string; status: string }[] }>();
  if (!data) return null;
  const live = (data.event_attendees ?? []).filter((a) => !["cancelled", "canceled", "expired"].includes(a.status));
  if (live.length === 0) return null;
  return { waitlisted: live.every((a) => a.status === "waitlisted"), names: live.map((a) => `${a.first_name} ${a.last_name}`) };
}

function RegisteredPanel({ waitlisted, names, joinUrl, where, onList }: { waitlisted: boolean; names: string[]; joinUrl: string | null; where: string | null; onList: boolean }) {
  return (
    <div role="status" className="border border-black p-5">
      <CheckCircle size={32} weight="fill" aria-hidden="true" className="text-[#1d59ff]" />
      <h2 className="mt-2 font-display text-2xl">{waitlisted ? "You're on the waitlist." : onList ? "You're on the list." : "You're registered."}</h2>
      <p className="mt-2 text-sm text-ink-soft">{names.join(", ")}</p>
      {joinUrl && (
        <a href={joinUrl} target="_blank" rel="noopener noreferrer" data-bcc-cta className="mt-4 flex h-12 w-full items-center justify-center px-6 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]">
          Join online
        </a>
      )}
      {!waitlisted && where && <p className="mt-3 text-sm text-ink">In person: {where}</p>}
      {waitlisted && <p className="mt-3 text-sm text-ink-soft">If a spot opens we email you a link to confirm it.</p>}
    </div>
  );
}

async function sessionEmail(): Promise<string | null> {
  const { data } = await (await createClient()).auth.getClaims();
  const email = data?.claims?.email;
  return typeof email === "string" ? email.toLowerCase() : null;
}
