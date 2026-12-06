"use server";

import { revalidatePath } from "next/cache";
import { requireManager, allowedProgramIdsForActor } from "@/app/dashboard/admin/actions-shared";

/** Hide or restore an event. Archived events leave the public lists and the
 *  default admin list; registrations and attendees are untouched. */
export async function setEventArchivedAction(
  eventId: string,
  archived: boolean,
): Promise<{ success: boolean; error?: string }> {
  const actor = await requireManager();
  const allowedIds = allowedProgramIdsForActor(actor);
  let update = actor.svc
    .from("events")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", eventId);
  if (allowedIds) update = update.in("program_id", allowedIds);
  const { data, error } = await update.select("id, slug").maybeSingle<{ id: string; slug: string }>();
  if (error || !data) {
    if (error) console.error("[setEventArchivedAction] failed:", error);
    return { success: false, error: archived ? "Could not archive the event." : "Could not restore the event." };
  }
  revalidatePath("/dashboard/admin/events");
  revalidatePath("/events");
  revalidatePath(`/events/${data.slug}/register`);
  return { success: true };
}
