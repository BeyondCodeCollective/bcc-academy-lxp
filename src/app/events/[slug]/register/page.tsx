import { notFound } from "next/navigation";
import { EVENT_FORMATS, formatEventWhen } from "@/lib/events";
import { getProgram } from "@/lib/programs/server";
import { EventDetailView } from "@/components/events/detail-view";
import { ageLabel, isCanceledTitle, isPastEvent, type EventSeat } from "@/components/events/types";
import { calendarLinks } from "@/components/events/calendar";
import { currentProgramIdOrNull, getEventBySlug } from "@/lib/events-server";
import { seatsTaken } from "@/lib/events-waitlist";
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
  const event = await getEventBySlug(slug, await currentProgramIdOrNull());
  if (!event || event.status === "draft") notFound();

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
        skin: program.slug === "bgc" || /black girls code/i.test(event.programName) ? "bgc" : null,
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
      {canceled || past || closed ? null : (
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
