import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { getSessionContext } from "@/lib/auth/session";
import { canManageStudents } from "@/lib/roles";
import { createServiceClient } from "@/lib/supabase/server";
import { requireManager, allowedProgramIdsForActor } from "@/app/dashboard/admin/actions-shared";
import { filterRowsToBrand } from "@/lib/programs/brand";
import { getViewerBrand, getViewerBrandSlugs } from "@/lib/programs/brand-server";
import { formatEventWhen, type EventRow } from "@/lib/events";
import { PageHeader } from "@/components/page-header";
import { DataTable, buttonClass } from "@/components/ui";
import { eventsTabs } from "../section-tabs";
import { ManageMenu } from "../manage-menu";
import { ArchiveToggle } from "../archive-toggle";
import { setEventArchivedAction } from "./archive-action";

export const dynamic = "force-dynamic";

// Events across the programs the actor may manage, with live attendee counts.
// Each row opens the roster.
export default async function AdminEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>;
}) {
  const showArchived = (await searchParams).archived === "1";
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const allowedIds = allowedProgramIdsForActor(await requireManager());
  const svc = createServiceClient();
  let eventsQ = svc
    .from("events")
    .select("id, slug, title, starts_at, ends_at, timezone, location, capacity, status, archived_at, programs(slug)")
    .order("starts_at", { ascending: false })
    .limit(200);
  if (!showArchived) eventsQ = eventsQ.is("archived_at", null);
  let attendeesQ = svc.from("event_attendees").select("event_id, status, events!inner(program_id)");
  if (allowedIds) {
    eventsQ = eventsQ.in("program_id", allowedIds);
    attendeesQ = attendeesQ.in("events.program_id", allowedIds);
  }
  const [{ data: events }, { data: attendees }] = await Promise.all([eventsQ, attendeesQ]);

  const counts = new Map<string, { seated: number; waiting: number }>();
  for (const a of (attendees ?? []) as { event_id: string; status: string }[]) {
    const c = counts.get(a.event_id) ?? { seated: 0, waiting: 0 };
    if (a.status === "confirmed" || a.status === "offered" || a.status === "attended") c.seated += 1;
    else if (a.status === "waitlisted") c.waiting += 1;
    counts.set(a.event_id, c);
  }
  // A super-admin has no program scope, so confine them to the brand of the host
  // they are on (master crosses brands).
  const rows = filterRowsToBrand(
    (events ?? []) as unknown as (Pick<
      EventRow,
      "id" | "slug" | "title" | "starts_at" | "ends_at" | "timezone" | "location" | "capacity" | "status"
    > & { archived_at: string | null; programs: { slug: string } | { slug: string }[] | null })[],
    (e) => (Array.isArray(e.programs) ? e.programs[0] : e.programs)?.slug,
    await getViewerBrandSlugs(),
    await getViewerBrand(),
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 sm:px-5 py-8 space-y-6">
      <PageHeader
        title="Registrations and attendees"
        subtitle={`${rows.length} event${rows.length === 1 ? "" : "s"} · attendees registered without accounts`}
        noWrap
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {eventsTabs("events")}
            <Link
              href={showArchived ? "/dashboard/admin/events" : "/dashboard/admin/events?archived=1"}
              className={buttonClass("ghost", "sm")}
            >
              {showArchived ? "Hide archived" : "Show archived"}
            </Link>
            <Link href="/dashboard/admin/events/new" className={buttonClass("primary", "sm")}>
              <Plus size={14} />
              New event
            </Link>
            <ManageMenu />
          </div>
        }
      />

      {rows.length === 0 ? (
        <p className="rounded-lg border border-rule bg-paper-tint-soft px-4 py-8 text-center text-sm text-ink-soft">
          No events yet for this program. Create one and share its public link.
        </p>
      ) : (
        <DataTable columns={["Event", "When", { label: "Attendees", align: "right" }, "Status", ""]}>
          {rows.map((e) => {
            const c = counts.get(e.id) ?? { seated: 0, waiting: 0 };
            return (
              <tr key={e.id} className="text-ink">
                <td className="px-4 py-3 align-top">
                  <Link href={`/dashboard/admin/events/${e.id}`} className="font-medium text-ink hover:underline">
                    {e.title}
                  </Link>
                  {e.location && <div className="text-xs text-ink-soft">{e.location}</div>}
                </td>
                <td className="px-4 py-3 align-top text-sm text-ink-soft">
                  {formatEventWhen(e.starts_at, e.ends_at, e.timezone)}
                </td>
                <td className="px-4 py-3 align-top text-right tabular-nums">
                  {c.seated}
                  {e.capacity ? <span className="text-ink-soft"> / {e.capacity}</span> : null}
                  {c.waiting > 0 && <div className="text-xs text-ink-soft">{c.waiting} waitlisted</div>}
                </td>
                <td className="px-4 py-3 align-top">
                  <span className="inline-flex items-center rounded-full bg-paper-tint px-2 py-0.5 text-micro font-semibold text-ink-soft">
                    {e.archived_at ? "archived" : e.status}
                  </span>
                </td>
                <td className="px-4 py-3 align-top text-right">
                  <ArchiveToggle archived={!!e.archived_at} action={setEventArchivedAction.bind(null, e.id)} />
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
    </div>
  );
}
