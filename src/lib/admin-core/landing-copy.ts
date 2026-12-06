// Single-field copy edits on a landing page, for the Slack agent. Admin → Landing
// saves the whole form; a chat message changes one line of copy. Same table,
// same trim-to-null rule, same program boundary and the same revalidation as
// saveLandingPageAction, just without rewriting the other columns.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { embeddedProgramSlug } from "@/lib/landing-pages";
import { assertLandingPageInActorProgram, type AdminActor } from "@/app/dashboard/admin/actions-shared";

type Svc = ReturnType<typeof createServiceClient>;
type Actor = AdminActor & { svc: Svc; userId: string };

/** The copy fields a chat message may change, mapped to their landing_pages column. */
export const LANDING_COPY_FIELDS = {
  eyebrow: { column: "eyebrow", label: "eyebrow", required: false },
  headline: { column: "headline", label: "headline", required: true },
  subhead: { column: "subhead", label: "subhead", required: false },
  formLabel: { column: "form_label", label: "form label", required: false },
  enrollCtaLabel: { column: "enroll_cta_label", label: "enroll button label", required: false },
  secondaryCtaLabel: { column: "secondary_cta_label", label: "secondary button label", required: false },
  footerText: { column: "footer_text", label: "footer text", required: false },
  metaTitle: { column: "meta_title", label: "search title", required: false },
  metaDescription: { column: "meta_description", label: "search description", required: false },
} as const;
export type LandingCopyField = keyof typeof LANDING_COPY_FIELDS;

export const LANDING_COPY_MAX = 600;

export type LandingPageRef = { slug: string; program_id: string | null; programSlug: string | null };

/** The page row plus the current value of one copy field. */
export async function readLandingCopy(
  svc: Svc,
  slug: string,
  field: LandingCopyField,
): Promise<{ page: LandingPageRef; value: string | null } | null> {
  const col = LANDING_COPY_FIELDS[field].column;
  const { data } = await svc
    .from("landing_pages")
    .select(`slug, program_id, programs(slug), ${col}`)
    .eq("slug", slug)
    .maybeSingle();
  if (!data) return null;
  const row = data as unknown as Record<string, unknown>;
  return {
    page: {
      slug: row.slug as string,
      program_id: (row.program_id as string | null) ?? null,
      programSlug: embeddedProgramSlug(row.programs),
    },
    value: (row[col] as string | null) ?? null,
  };
}

export async function updateLandingCopyCore(
  actor: Actor,
  slug: string,
  field: LandingCopyField,
  rawValue: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { svc } = actor;
  const spec = LANDING_COPY_FIELDS[field];
  const value = rawValue.trim();
  if (spec.required && !value) return { ok: false, error: `The ${spec.label} can't be empty.` };
  if (value.length > LANDING_COPY_MAX) return { ok: false, error: `Keep the ${spec.label} under ${LANDING_COPY_MAX} characters.` };
  const current = await readLandingCopy(svc, slug, field);
  if (!current) return { ok: false, error: "Landing page not found." };
  assertLandingPageInActorProgram(actor, current.page);
  const { error } = await svc
    .from("landing_pages")
    .update({ [spec.column]: value.length ? value : null })
    .eq("slug", slug);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/admin/landing");
  revalidatePath(`/bcc/${slug}`);
  if (current.page.programSlug) revalidatePath(`/${current.page.programSlug}/${slug}`);
  return { ok: true };
}
