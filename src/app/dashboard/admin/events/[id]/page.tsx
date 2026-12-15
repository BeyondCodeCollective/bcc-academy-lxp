import Link from "next/link";
import { CopyEventLink } from "./copy-event-link";
import { EventMoreMenu } from "./event-more-menu";
import { notFound, redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";
import { getSessionContext } from "@/lib/auth/session";
import { canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { requireManager, allowedProgramIdsForActor } from "../../actions-shared";
import { ATTENDEE_STATUS_LABEL, EVENT_COLUMNS, formatEventWhen, type EventRow } from "@/lib/events";
import { DataTable, buttonClass } from "@/components/ui";
import { ManageMenu } from "../../manage-menu";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f-]{36}$/i;

type AttendeeRow = {
  id: string;
  first_name: string;
  last_name: string;
  grade: string | null;
  tshirt_size: string | null;
  allergies: string | null;
  ticket_code: string;
  status: string;
  created_at: string;
  student_id: string | null;
  event_registrations: {
    parent_first_name: string;
    parent_last_name: string;
    parent_email: string;
    parent_phone: string | null;
  } | null;
};

// Roster for one event: one row per attendee with the parent's contact
// beside it. The CSV carries every field; the screen carries what staff need
// at the door.
export default async function EventRosterPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const allowedIds = allowedProgramIdsForActor(await requireManager());
  const svc = createServiceClient();
  const { data: event } = await svc.from("events").select(EVENT_COLUMNS).eq("id", id).maybeSingle<EventRow>();
  if (!event || (allowedIds !== null && !allowedIds.includes(event.program_id))) notFound();
  const { data: program } = await svc.from("programs").select("name").eq("id", event.program_id).maybeSingle<{ name: string }>();

  const { data: attendees } = await svc
    .from("event_attendees")
    .select(
      "id, first_name, last_name, grade, tshirt_size, allergies, ticket_code, status, created_at, student_id, event_registrations(parent_first_name, parent_last_name, parent_email, parent_phone)",
    )
    .eq("event_id", event.id)
    .order("created_at", { ascending: true });
  // registration_id is many-to-one, so PostgREST returns one object here, not an array.
  const rows = (attendees ?? []) as unknown as AttendeeRow[];
  const active = rows.filter((r) => ["confirmed", "offered", "attended"].includes(r.status)).length;
  const waiting = rows.filter((r) => r.status === "waitlisted").length;
  const families = new Set(rows.map((r) => r.event_registrations?.parent_email)).size;
  const attended = rows.filter((r) => r.status === "attended").length;

  const { data: surveyRows } = await svc.from("event_survey_responses").select("rating").eq("event_id", event.id);
  const surveyCount = (surveyRows ?? []).length;
  const ratings = (surveyRows ?? []).map((r) => r.rating as number | null).filter((r): r is number => r !== null);
  const avgRating = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : null;

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  // Trailing dot rides on the segment before it, so a wrap never strands a dot at a line start.
  const dot = "after:mx-1.5 after:text-ink-faint after:content-['·']";

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-5 py-8 space-y-6">
      <header className="space-y-3">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{event.title}</h1>
          <p className="text-sm leading-relaxed text-ink-soft">
            <span className={dot}>{program?.name ?? "Unknown program"}</span>
            <span className={dot}>{formatEventWhen(event.starts_at, event.ends_at, event.timezone)}</span>
            <span className={`${dot} whitespace-nowrap`}>
              {active}
              {event.capacity ? ` of ${event.capacity}` : ""} seated
              {waiting ? `, ${waiting} waitlisted` : ""}
            </span>
            <span className="whitespace-nowrap">
              {families} famil{families === 1 ? "y" : "ies"}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Link href={`/dashboard/admin/events/${event.id}/check-in`} className={buttonClass("primary", "sm")}>
            <ClipboardCheck size={14} />
            Check in
          </Link>
          <Link href={`/dashboard/admin/events/${event.id}/edit`} className={buttonClass("secondary", "sm")}>
            Edit
          </Link>
          <EventMoreMenu
            items={[
              { label: "QR code", href: `/dashboard/admin/events/${event.id}/qr` },
              { label: "Import", href: `/dashboard/admin/events/${event.id}/import` },
              { label: "Survey", href: `/dashboard/admin/events/${event.id}/survey` },
              { label: "Export CSV", href: `/api/events/${event.id}/csv`, download: true },
            ]}
          />
          <ManageMenu />
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-rule bg-paper-tint-soft px-3.5 py-2.5 text-sm">
        <span className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-faint">Public link</span>
        <span className="min-w-0 break-all font-mono text-xs text-ink-soft">/events/{event.slug}/register</span>
        <span className="flex items-center gap-2 sm:ml-auto">
          <CopyEventLink path={`/events/${event.slug}/register`} />
          <Link
            href={`/events/${event.slug}/register`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("secondary", "sm")}
          >
            View page
          </Link>
        </span>
      </div>
      <p className="text-sm">
        <Link href="/dashboard/admin/events" className="text-ink-soft hover:text-ink hover:underline">
          All events
        </Link>
        {attended > 0 && (
          <>
            <span className="text-ink-faint"> · </span>
            <span className="text-ink-soft">{attended} checked in</span>
          </>
        )}
        {surveyCount > 0 && (
          <>
            <span className="text-ink-faint"> · </span>
            <span className="text-ink-soft">
              Survey: {surveyCount} response{surveyCount === 1 ? "" : "s"}
              {avgRating ? `, avg ${avgRating} of 5` : ""}
            </span>
            <span className="text-ink-faint"> · </span>
            <a href={`/api/events/${event.id}/survey-csv`} className="text-ink-soft underline hover:text-ink">
              Export survey
            </a>
          </>
        )}
      </p>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-rule bg-paper-tint-soft px-4 py-8 text-center text-sm text-ink-soft">
          No one has registered yet.
        </p>
      ) : (
        <DataTable columns={["Attendee", "Parent / guardian", "Grade", "Shirt", "Ticket", "Status"]}>
          {rows.map((r) => {
            const p = r.event_registrations;
            const cancelled = r.status === "cancelled";
            return (
              <tr key={r.id} className={cancelled ? "text-ink-faint line-through" : "text-ink"}>
                <td className="px-4 py-3 align-top">
                  <span className="font-medium">
                    {r.first_name} {r.last_name}
                  </span>
                  {r.student_id && (
                    <Link
                      href={`/dashboard/admin/events/learner/${r.student_id}`}
                      className="ml-2 inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-micro font-semibold text-primary no-underline hover:bg-primary/20"
                    >
                      Learner
                    </Link>
                  )}
                  {r.allergies && !cancelled && (
                    <div className="text-xs text-ink-soft no-underline">Allergies: {r.allergies}</div>
                  )}
                </td>
                <td className="px-4 py-3 align-top text-sm">
                  {p ? (
                    <>
                      <div>
                        {p.parent_first_name} {p.parent_last_name}
                      </div>
                      <div className="text-xs text-ink-soft">{p.parent_email}</div>
                      {p.parent_phone && <div className="text-xs text-ink-soft">{p.parent_phone}</div>}
                    </>
                  ) : null}
                </td>
                <td className="px-4 py-3 align-top text-sm">{r.grade ?? ""}</td>
                <td className="px-4 py-3 align-top text-sm">{r.tshirt_size ?? ""}</td>
                <td className="px-4 py-3 align-top font-mono text-xs tracking-wider">{r.ticket_code}</td>
                <td className="px-4 py-3 align-top text-xs text-ink-soft">
                  {r.status === "confirmed" ? fmt(r.created_at) : ATTENDEE_STATUS_LABEL[r.status] ?? r.status}
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
    </div>
  );
}
