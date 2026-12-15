"use server";

import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { currentProgramIdOrNull, getEventBySlug } from "@/lib/events-server";
import { effectiveHiddenQuestions, type AttendeeInput } from "@/lib/events";
import { allowedAttendeeFields, parseAnswers, REGISTRATION_QUESTIONS } from "@/lib/events-register";

// Step two of the BCC form: "Help us get to know you". It updates the registration made
// in step one (quick-actions.ts). It never creates one, so a second submit can never take
// a second seat.
//
// Who may write. There is no session yet, so each person carries the secret ticket token
// step one returned to this browser. A token that matches nothing (a stranger typing
// someone else's email, whose registration existed already) is a quiet no-op that answers
// exactly like success, so the form cannot be used to probe who is registered.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveDetailsResult = { ok: true } | { ok: false; error: string };

export async function saveRegistrationDetails(input: {
  eventSlug: string;
  /** Registration-level answers, asked once of the registrant. */
  registration?: { phone?: string; cityState?: string; zip?: string };
  /** One entry per person, in registration order, keyed by the token from step one. */
  people: { token: string; answers: Partial<AttendeeInput> }[];
}): Promise<SaveDetailsResult> {
  const people = Array.isArray(input.people) ? input.people : [];
  if (people.length < 1 || people.length > 20 || people.some((p) => !UUID_RE.test(String(p?.token ?? "")))) {
    return { ok: false, error: "We could not save your details. Please try again." };
  }

  const hdrs = await headers();
  const ip = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || hdrs.get("x-real-ip") || "unknown";
  if (!rateLimit({ key: ip, scope: "event-quick-details", max: 30, windowMs: 10 * 60_000 }).ok) {
    return { ok: false, error: "Too many attempts from this network. Try again in a few minutes." };
  }

  const event = await getEventBySlug(input.eventSlug, await currentProgramIdOrNull());
  if (!event) return { ok: false, error: "This event could not be found." };

  // Only the questions the admin left on can be written, whatever the browser sends.
  const hidden = effectiveHiddenQuestions(event.hidden_questions, false);
  const allowed = allowedAttendeeFields(hidden);
  const cleaned: { token: string; answers: Partial<AttendeeInput> }[] = [];
  for (const p of people) {
    const parsed = parseAnswers(p.answers, allowed);
    if (!parsed.ok) return parsed;
    cleaned.push({ token: p.token, answers: parsed.answers });
  }

  const svc = createServiceClient();
  const { data: found } = await svc
    .from("event_attendees")
    .select("id, registration_id, cancel_token")
    .eq("event_id", event.id)
    .in("cancel_token", cleaned.map((p) => p.token))
    .neq("status", "cancelled")
    .returns<{ id: string; registration_id: string; cancel_token: string }[]>();
  const rows = found ?? [];
  if (rows.length === 0) return { ok: true };
  const registrationId = rows[0].registration_id;
  if (rows.some((r) => r.registration_id !== registrationId)) {
    return { ok: false, error: "We could not save your details. Please try again." };
  }

  const reg = input.registration ?? {};
  const regUpdate: Record<string, string> = {};
  const setReg = (column: string, key: (typeof REGISTRATION_QUESTIONS)[number], value: unknown, max: number) => {
    const v = String(value ?? "").trim().slice(0, max);
    if (v && !hidden.includes(key)) regUpdate[column] = v;
  };
  setReg("parent_phone", "phone", reg.phone, 40);
  setReg("city_state", "city_state", reg.cityState, 120);
  setReg("zip", "zip", reg.zip, 20);
  if (Object.keys(regUpdate).length > 0) {
    const { error } = await svc.from("event_registrations").update(regUpdate).eq("id", registrationId);
    if (error) {
      console.error("[quickDetails] registration update failed:", error);
      return { ok: false, error: "We could not save your details. Please try again." };
    }
  }

  for (const p of cleaned) {
    const row = rows.find((r) => r.cancel_token === p.token);
    if (!row || Object.keys(p.answers).length === 0) continue;
    const { error } = await svc.from("event_attendees").update(p.answers).eq("id", row.id);
    if (error) {
      console.error("[quickDetails] attendee update failed:", error);
      return { ok: false, error: "We could not save your details. Please try again." };
    }
  }
  return { ok: true };
}
