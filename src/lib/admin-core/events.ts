// Creating an event and changing its status. Shared by Admin → Events and the
// Slack agent. Lives outside the "use server" action file so the Slack path (no
// cookie session, the actor comes from the Slack user) runs the same validation
// and the same insert. Callers prove the actor's capability first; this enforces
// the program boundary.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { allowedProgramIdsForActor, resolveProgramForActor, type AdminActor } from "@/app/dashboard/admin/actions-shared";
import { EVENT_FORMATS, EVENT_OPTIONAL_QUESTIONS, EVENT_TIMEZONES } from "@/lib/events";

type Svc = ReturnType<typeof createServiceClient>;
type Actor = AdminActor & { svc: Svc; userId: string };

export type NewEventInput = {
  title: string;
  slug: string;
  description: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM or ""
  timezone: string;
  location: string;
  joinUrl: string;
  capacity: string; // "" = unlimited
  maxAttendees: string;
  waitlistEnabled: boolean;
  showRemainingSeats: boolean;
  hiddenQuestions: string[];
  status: "draft" | "open" | "closed";
  // Directory fields (public listing and feed).
  coverImageUrl: string;
  organizerName: string;
  format: "" | "virtual" | "in_person" | "hybrid";
  categories: string; // comma separated
  ageMin: string; // "" = none
  ageMax: string;
  // Create only: the owning program. Empty = the program being browsed.
  programSlug?: string;
};

export function validateEventInput(input: NewEventInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: string } {
  const title = input.title.trim();
  const slug = input.slug.trim().toLowerCase();
  if (!title) return { ok: false, error: "Enter a title." };
  if (!/^[a-z0-9-]{3,64}$/.test(slug)) return { ok: false, error: "Slug: lowercase letters, numbers, and dashes only." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.startTime)) {
    return { ok: false, error: "Enter a date and start time." };
  }
  if (input.endTime && !/^\d{2}:\d{2}$/.test(input.endTime)) return { ok: false, error: "End time looks wrong." };
  if (!(EVENT_TIMEZONES as readonly string[]).includes(input.timezone)) return { ok: false, error: "Pick a timezone." };
  const capacity = input.capacity.trim() === "" ? null : Number(input.capacity);
  if (capacity != null && (!Number.isInteger(capacity) || capacity < 1)) return { ok: false, error: "Capacity must be a whole number." };
  const maxAttendees = Number(input.maxAttendees);
  if (!Number.isInteger(maxAttendees) || maxAttendees < 1 || maxAttendees > 10) {
    return { ok: false, error: "Attendees per registration must be between 1 and 10." };
  }
  if (!["draft", "open", "closed"].includes(input.status)) return { ok: false, error: "Pick a status." };
  const coverImageUrl = (input.coverImageUrl ?? "").trim();
  if (coverImageUrl && !/^https:\/\/[^\s]+$/i.test(coverImageUrl)) return { ok: false, error: "Cover image must be an https link." };
  const format = input.format ?? "";
  if (format && !EVENT_FORMATS.some((f) => f.value === format)) return { ok: false, error: "Pick a format." };
  const ageOf = (raw: string) => (raw.trim() === "" ? null : Number(raw));
  const ageMin = ageOf(input.ageMin ?? "");
  const ageMax = ageOf(input.ageMax ?? "");
  for (const a of [ageMin, ageMax]) {
    if (a != null && (!Number.isInteger(a) || a < 0 || a > 120)) return { ok: false, error: "Ages must be whole numbers." };
  }
  if (ageMin != null && ageMax != null && ageMax < ageMin) return { ok: false, error: "Max age must be at least the min age." };
  const categories = [
    ...new Set((input.categories ?? "").split(",").map((c) => c.trim().slice(0, 60)).filter(Boolean)),
  ].slice(0, 12);
  const startsAt = zonedToUtc(input.date, input.startTime, input.timezone);
  const endsAt = input.endTime ? zonedToUtc(input.date, input.endTime, input.timezone) : null;
  if (endsAt && endsAt <= startsAt) return { ok: false, error: "End time must be after the start time." };
  return {
    ok: true,
    row: {
      slug,
      title,
      description: input.description.trim() || null,
      starts_at: startsAt,
      ends_at: endsAt,
      timezone: input.timezone,
      location: input.location.trim() || null,
      join_url: input.joinUrl.trim() || null,
      capacity,
      max_attendees_per_registration: maxAttendees,
      waitlist_enabled: input.waitlistEnabled,
      show_remaining_seats: input.showRemainingSeats,
      hidden_questions: input.hiddenQuestions.filter((k) => EVENT_OPTIONAL_QUESTIONS.some((q) => q.key === k)),
      status: input.status,
      cover_image_url: coverImageUrl || null,
      organizer_name: (input.organizerName ?? "").trim() || null,
      format: format || null,
      categories,
      age_min: ageMin,
      age_max: ageMax,
    },
  };
}

/** Local wall clock in an IANA zone → UTC ISO. Two-pass offset estimate handles DST. */
export function zonedToUtc(date: string, time: string, timeZone: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date(ms));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - ms;
  };
  let utc = asUtc - offsetAt(asUtc);
  utc = asUtc - offsetAt(utc);
  return new Date(utc).toISOString();
}

/** Insert a new event. `programId` is already resolved and authorized by the caller. */
export async function insertEventCore(
  svc: Svc,
  programId: string,
  input: NewEventInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const v = validateEventInput(input);
  if (!v.ok) return v;
  const { data, error } = await svc
    .from("events")
    .insert({ program_id: programId, ...v.row })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) {
    if (error?.code === "23505") return { ok: false, error: "An event with that slug already exists in this program." };
    console.error("[createEvent] insert failed:", error);
    return { ok: false, error: "Could not create the event." };
  }
  revalidatePath("/dashboard/admin/events");
  return { ok: true, id: data.id };
}

/** Create an event in the named program (the Slack path; the admin form calls insertEventCore directly). */
export async function createEventCore(actor: Actor, programSlug: string, input: NewEventInput) {
  const programId = await resolveProgramForActor(actor, actor.svc, programSlug);
  return insertEventCore(actor.svc, programId, input);
}

export type EventStatus = "draft" | "open" | "closed";

/** Move an event between draft, open and closed. Same table and the same program
 *  boundary as updateEvent. Waitlist offers for newly opened seats go out on the
 *  hourly waitlist run, not from here. */
export async function setEventStatusCore(actor: Actor, eventId: string, status: EventStatus): Promise<{ ok: boolean; error?: string }> {
  const allowedIds = allowedProgramIdsForActor(actor);
  let q = actor.svc.from("events").update({ status, updated_at: new Date().toISOString() }).eq("id", eventId);
  if (allowedIds) q = q.in("program_id", allowedIds);
  const { data, error } = await q.select("id").maybeSingle<{ id: string }>();
  if (error || !data) return { ok: false, error: "Could not change the event." };
  revalidatePath("/dashboard/admin/events");
  revalidatePath(`/dashboard/admin/events/${eventId}`);
  return { ok: true };
}
