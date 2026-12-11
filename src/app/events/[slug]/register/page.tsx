import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { brandForHeaders } from "@/lib/programs/brand";
import { createClient } from "@/lib/supabase/server";
import { EVENT_FORMATS, formatEventWhen } from "@/lib/events";
import { getProgram } from "@/lib/programs/server";
import { EventDetailView } from "@/components/events/detail-view";
import { ageLabel, isCanceledTitle, isPastEvent, type EventSeat } from "@/components/events/types";
import { calendarLinks } from "@/components/events/calendar";
import { currentProgramIdOrNull, getEventBySlug, getEventSourceUrl } from "@/lib/events-server";
import { seatsTaken } from "@/lib/events-waitlist";
import { overlayEventBySlug } from "@/lib/events-overlay";
import { RegisterForm } from "./register-form";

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
  // Preview events still run in Hivebrite: link out, never take an LXP registration.
  const externalUrl = "hivebrite" in event ? (event as { hivebrite: { registerUrl: string } }).hivebrite.registerUrl : await getEventSourceUrl(event.id);
  const hivebrite = externalUrl ? { registerUrl: externalUrl } : null;

  const when = formatEventWhen(event.starts_at, event.ends_at, event.timezone);
  const left = event.capacity == null ? null : Math.max(0, event.capacity - (await seatsTaken(event.id)));
  const full = left === 0 && !event.waitlist_enabled;
  const canceled = isCanceledTitle(event.title);
  const starts = new Date(event.starts_at);
  const closed = event.status === "closed" || full;
  const past = isPastEvent(event.starts_at, event.ends_at);
  const badge = {
    month: starts.toLocaleDateString("en-US", { month: "short", timeZone: event.timezone }),
    day: starts.toLocaleDateString("en-US", { day: "numeric", timeZone: event.timezone }),
  };
  const program = await getProgram();
  const brand = brandForHeaders(await headers());
  const bgcSkin = brand ? brand === "bgc" : program.slug === "bgc" || /black girls code/i.test(event.programName);
  let signedIn = false;
  if (bgcSkin) {
    const { data } = await (await createClient()).auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  }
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
        skin: bgcSkin ? "bgc" : null,
        entry: bgcSkin ? { signedIn } : null,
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
        calendar: calendarLinks(event),
      }}
    >
      {canceled || past || closed ? null : hivebrite ? (
        <a href={hivebrite.registerUrl} className="events-cta flex h-12 w-full items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-on-primary">
          Register on Hivebrite
        </a>
      ) : (
        <RegisterForm
          eventSlug={event.slug}
          eventTitle={event.title}
          maxAttendees={event.max_attendees_per_registration}
          spotsLeft={left}
          showSeats={event.show_remaining_seats}
          hiddenQuestions={event.hidden_questions ?? []}
        />
      )}
    </EventDetailView>
  );
}
