"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireManager, resolveProgramForActor, allowedProgramIdsForActor } from "@/app/dashboard/admin/actions-shared";
import { getProgramId } from "@/lib/programs/server";
import { insertEventCore, validateEventInput, type NewEventInput as CoreNewEventInput } from "@/lib/admin-core/events";
import { promoteWaitlist } from "@/lib/events-waitlist";
import { getLinkOrigin } from "@/lib/link-origin";

export type NewEventInput = CoreNewEventInput;

export async function createEvent(input: NewEventInput): Promise<{ ok: false; error: string } | never> {
  const actor = await requireManager();
  const { svc } = actor;
  const programId = input.programSlug
    ? await resolveProgramForActor(actor, svc, input.programSlug)
    : await getProgramId();
  const res = await insertEventCore(svc, programId, input);
  if (!res.ok) return res;
  redirect(`/dashboard/admin/events/${res.id}`);
}

export async function updateEvent(eventId: string, input: NewEventInput): Promise<{ ok: false; error: string } | never> {
  const actor = await requireManager();
  const { svc } = actor;
  const allowedIds = allowedProgramIdsForActor(actor);
  const v = validateEventInput(input);
  if (!v.ok) return v;

  let update = svc
    .from("events")
    .update({ ...v.row, updated_at: new Date().toISOString() })
    .eq("id", eventId);
  if (allowedIds) update = update.in("program_id", allowedIds);
  const { data, error } = await update
    .select("id")
    .maybeSingle<{ id: string }>();
  if (error || !data) {
    if (error?.code === "23505") return { ok: false, error: "An event with that slug already exists in this program." };
    console.error("[updateEvent] update failed:", error);
    return { ok: false, error: "Could not save the event." };
  }

  // Raising capacity (or turning the waitlist on) can open seats that no
  // cancel will ever free, so offer them now. promoteWaitlist is a no-op when
  // nothing is open and is safe against the hourly cron running at once.
  const origin = await getLinkOrigin();
  after(async () => {
    try {
      await promoteWaitlist(eventId, origin);
    } catch (e) {
      console.error("[updateEvent] waitlist promotion failed:", e);
    }
  });

  revalidatePath("/dashboard/admin/events");
  revalidatePath(`/dashboard/admin/events/${eventId}`);
  redirect(`/dashboard/admin/events/${eventId}`);
}
