import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { requireManager, allowedProgramIdsForActor } from "@/app/dashboard/admin/actions-shared";
import { EVENT_COLUMNS, type EventRow } from "@/lib/events";
import { PageHeader } from "@/components/page-header";
import { ManageMenu } from "../../../manage-menu";
import { NewEventForm } from "../../new/new-event-form";
import type { NewEventInput } from "../../new/actions";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/** UTC instant → local YYYY-MM-DD and HH:MM in the event's zone, for the form. */
function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const allowedIds = allowedProgramIdsForActor(await requireManager());
  const svc = createServiceClient();
  const { data: event } = await svc
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", id)
    .maybeSingle<EventRow>();
  if (!event || (allowedIds !== null && !allowedIds.includes(event.program_id))) notFound();

  const { data: prog } = await svc.from("programs").select("org").eq("id", event.program_id).maybeSingle<{ org: string | null }>();
  const start = localParts(event.starts_at, event.timezone);
  const end = event.ends_at ? localParts(event.ends_at, event.timezone) : null;
  const initial: NewEventInput = {
    title: event.title,
    slug: event.slug,
    description: event.description ?? "",
    date: start.date,
    startTime: start.time,
    endTime: end?.time ?? "",
    timezone: event.timezone,
    location: event.location ?? "",
    joinUrl: event.join_url ?? "",
    capacity: event.capacity == null ? "" : String(event.capacity),
    maxAttendees: String(event.max_attendees_per_registration),
    waitlistEnabled: event.waitlist_enabled,
    showRemainingSeats: event.show_remaining_seats,
    hiddenQuestions: event.hidden_questions ?? [],
    status: event.status,
    coverImageUrl: event.cover_image_url ?? "",
    organizerName: event.organizer_name ?? "",
    format: event.format ?? "",
    categories: (event.categories ?? []).join(", "),
    ageMin: event.age_min == null ? "" : String(event.age_min),
    ageMax: event.age_max == null ? "" : String(event.age_max),
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 sm:px-5 py-8 space-y-6">
      <PageHeader
        title="Edit event"
        subtitle={event.title}
        noWrap
        actions={<ManageMenu />}
      />
      <NewEventForm eventId={event.id} initial={initial} programIsBgc={prog?.org === "bgc"} />
    </div>
  );
}
