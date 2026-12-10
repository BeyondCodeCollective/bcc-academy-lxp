"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireManager, resolveProgramForActor, allowedProgramIdsForActor } from "@/app/dashboard/admin/actions-shared";
import { getProgramId } from "@/lib/programs/server";
import { EVENT_FORMATS, EVENT_OPTIONAL_QUESTIONS, EVENT_TIMEZONES } from "@/lib/events";
import { promoteWaitlist } from "@/lib/events-waitlist";
import { getLinkOrigin } from "@/lib/link-origin";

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

function validate(input: NewEventInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: string } {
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
function zonedToUtc(date: string, time: string, timeZone: string): string {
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

export async function createEvent(input: NewEventInput): Promise<{ ok: false; error: string } | never> {
  const actor = await requireManager();
  const { svc } = actor;
  const programId = input.programSlug
    ? await resolveProgramForActor(actor, svc, input.programSlug)
    : await getProgramId();
  const v = validate(input);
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
  redirect(`/dashboard/admin/events/${data.id}`);
}

export async function updateEvent(eventId: string, input: NewEventInput): Promise<{ ok: false; error: string } | never> {
  const actor = await requireManager();
  const { svc } = actor;
  const allowedIds = allowedProgramIdsForActor(actor);
  const v = validate(input);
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
