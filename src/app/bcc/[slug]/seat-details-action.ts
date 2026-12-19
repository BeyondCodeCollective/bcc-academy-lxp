"use server";

import { createServiceClient } from "@/lib/supabase/server";
import { resolveHomeProgramSlug } from "@/lib/programs/server";
import { captureMarketingConsent, type MarketingConsentInput } from "@/lib/marketing-consent";
import { AGE_RANGES, AGE_ANSWER_KEY } from "@/lib/age-ranges";
import { publicActionLimit } from "@/lib/rate-limit-action";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The follow-up questions only attach to a registration made in the last day. */
const WINDOW_MS = 24 * 60 * 60 * 1000;

export type SeatDetailsResult = { ok: true } | { ok: false; error: string };

/**
 * Step two of the seat form: the optional planning questions, saved onto the
 * registration that step one created. Everything is optional and only fills
 * what was answered, so a half-filled step never erases an earlier answer.
 * ZIP lands in landing_signups.zip_code, the same column the location export reads.
 */
export async function saveSeatDetails(input: {
  signupId: string;
  zipCode?: string;
  ageRange?: string;
  heardAbout?: string;
  marketing?: Omit<MarketingConsentInput, "source">;
}): Promise<SeatDetailsResult> {
  const limited = await publicActionLimit({ scope: "bcc-seat-details", max: 20, windowMs: 10 * 60_000 });
  if (limited) return { ok: false, error: limited };
  if (!UUID_RE.test(input.signupId ?? "")) return { ok: false, error: "Something went wrong. Please try again." };

  const zipRaw = (input.zipCode ?? "").trim();
  if (zipRaw && !/^\d{5}(-\d{4})?$/.test(zipRaw)) return { ok: false, error: "Please enter a 5-digit ZIP code." };
  const ageRange = (input.ageRange ?? "").trim();
  if (ageRange && !(AGE_RANGES as readonly string[]).includes(ageRange)) {
    return { ok: false, error: "Please choose your age range." };
  }
  const heardAbout = (input.heardAbout ?? "").trim().slice(0, 120);

  try {
    const svc = createServiceClient();
    const { data: row } = await svc
      .from("landing_signups")
      .select("id, slug, email, track_slug, first_name, last_name, answers, created_at")
      .eq("id", input.signupId)
      .maybeSingle<{
        id: string;
        slug: string;
        email: string;
        track_slug: string | null;
        first_name: string | null;
        last_name: string | null;
        answers: Record<string, string> | null;
        created_at: string;
      }>();
    if (!row || Date.now() - new Date(row.created_at).getTime() > WINDOW_MS) {
      return { ok: false, error: "This registration can't be updated anymore." };
    }

    const patch: Record<string, unknown> = {};
    if (zipRaw) patch.zip_code = zipRaw;
    if (heardAbout) patch.heard_about = heardAbout;
    if (ageRange) patch.answers = { ...(row.answers ?? {}), [AGE_ANSWER_KEY]: ageRange };
    if (Object.keys(patch).length > 0) {
      const { error } = await svc.from("landing_signups").update(patch).eq("id", row.id);
      if (error) throw error;
    }

    if (input.marketing?.consent && row.track_slug) {
      const programSlug = await resolveHomeProgramSlug(row.track_slug);
      if (programSlug) {
        await captureMarketingConsent({
          email: row.email,
          programSlug,
          role: "learner",
          firstName: row.first_name,
          lastName: row.last_name,
          source: { type: "signup", table: "landing_signups", ref: `${row.slug}:${row.email}` },
          marketing: { ...input.marketing, source: "landing_enroll" },
        });
      }
    }
    return { ok: true };
  } catch (err) {
    console.error("[saveSeatDetails] failed", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
