import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EVENT_FORMATS, effectiveHiddenQuestions, formatEventWhen } from "@/lib/events";
import { getProgram } from "@/lib/programs/server";
import { EventDetailView } from "@/components/events/detail-view";
import { ageLabel, isCanceledTitle, isPastEvent, type EventSeat } from "@/components/events/types";
import { calendarLinks } from "@/components/events/calendar";
import { currentProgramIdOrNull, dateTbcIds, DATE_TBC_LABEL, getEventBySlug, landingHrefForEvent } from "@/lib/events-server";
import { brandForHeaders, eventsSkinForBrand } from "@/lib/programs/brand";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { seatsTaken } from "@/lib/events-waitlist";
import { overlayEventBySlug } from "@/lib/events-overlay";
import { RegisterForm } from "./register-form";
import { QuickRegisterForm } from "./quick-register-form";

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
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = (await getEventBySlug(slug, await currentProgramIdOrNull())) ?? overlayEventBySlug(slug, null);
  if (!event || event.status === "draft") notFound();
  // Local-preview overlay events link out; imported events never do (source_url stays in the DB for reference only).
  const externalUrl = "hivebrite" in event ? (event as { hivebrite: { registerUrl: string } }).hivebrite.registerUrl : null;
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
  const closed = event.status === "closed" || full;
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
        where: event.location ?? (event.join_url ? "Online" : null),
        isVirtual: event.format === "virtual" || (!event.location && Boolean(event.join_url)),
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
        programDetailsHref: bcc ? await landingHrefForEvent(createServiceClient(), event.slug, event.id) : null,
      }}
    >
      {canceled || past || closed ? null : hivebrite ? (
        <a href={hivebrite.registerUrl} className="events-cta flex h-12 w-full items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-on-primary">
          Register on Hivebrite
        </a>
      ) : bcc ? (
        <QuickRegisterForm
          eventSlug={event.slug}
          eventTitle={event.title}
          when={when}
          waitlist={left === 0}
          signedInEmail={signedIn ? await sessionEmail() : null}
        />
      ) : (
        <RegisterForm
          eventSlug={event.slug}
          eventTitle={event.title}
          maxAttendees={event.max_attendees_per_registration}
          spotsLeft={left}
          showSeats={event.show_remaining_seats}
          hiddenQuestions={effectiveHiddenQuestions(event.hidden_questions, "programOrg" in event ? event.programOrg === "bgc" : bgcSkin)}
        />
      )}
    </EventDetailView>
  );
}

async function sessionEmail(): Promise<string | null> {
  const { data } = await (await createClient()).auth.getClaims();
  const email = data?.claims?.email;
  return typeof email === "string" ? email.toLowerCase() : null;
}
