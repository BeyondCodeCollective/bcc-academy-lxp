import { redirect, notFound } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { linkedEventIds, listEventOptions } from "@/lib/events-server";
import { getSessionContext } from "@/lib/auth/session";
import { canManageStudents } from "@/lib/roles";
import { PageHeader } from "@/components/page-header";
import { LandingForm } from "../landing-form";
import type { LandingFormInitial } from "../landing-form";
import { embeddedProgramSlug } from "@/lib/landing-pages";
import type { ScheduleDay, LandingPartner, LandingSession, LandingSection, LandingInstructor } from "@/lib/landing-pages";
import { DeleteLandingButton } from "../delete-landing-button";
import { ManageMenu } from "../../manage-menu";
import { requireManager, allowedProgramIdsForActor } from "../../actions-shared";

export const dynamic = "force-dynamic";

/** Programs for the landing form's owner picker: every one for a super-admin,
 *  the actor's own for a program admin. The picker decides the page's URL
 *  brand segment, so it reads the live table — a program created in the admin
 *  panel gets its own campaign URLs with no deploy. */
async function listPrograms(allowedIds: string[] | null): Promise<{ slug: string; name: string; org: "bcc" | "bgc" }[]> {
  const svc = createServiceClient();
  let query = svc.from("programs").select("slug, name, org").order("name");
  if (allowedIds !== null) query = query.in("id", allowedIds);
  const { data } = await query;
  return ((data ?? []) as { slug: string; name: string; org?: string | null }[]).map((r) => ({ slug: r.slug, name: r.name, org: r.org === "bgc" ? ("bgc" as const) : ("bcc" as const) }));
}


export default async function EditLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  if (!canManageStudents(ctx.student?.role ?? "")) redirect("/dashboard/admin?notice=no-access");

  const actor = await requireManager();
  const allowedIds = allowedProgramIdsForActor(actor);
  const { slug } = await params;
  const svc = createServiceClient();
  // Fetch directly (not getLandingPage) so unpublished drafts are editable too.
  const [{ data }, programs] = await Promise.all([
    svc.from("landing_pages").select("*, programs(slug)").eq("slug", slug).maybeSingle(),
    listPrograms(allowedIds),
  ]);
  if (!data) notFound();
  // Another program's page (or a platform page) is a 404 to a program admin,
  // not a form they can't save.
  if (allowedIds !== null) {
    const pid = data.program_id as string | null;
    if (!pid || !allowedIds.includes(pid)) notFound();
  }

  const initial: LandingFormInitial = {
    slug: data.slug as string,
    programSlug: embeddedProgramSlug(data.programs) ?? "",
    published: (data.published as boolean) ?? false,
    headerLabel: (data.header_label as string | null) ?? "BCC Academy",
    eyebrow: (data.eyebrow as string | null) ?? "",
    headline: (data.headline as string | null) ?? "",
    subhead: (data.subhead as string | null) ?? "",
    accent: (data.accent as string | null) ?? "#1a1a1a",
    formLabel: (data.form_label as string | null) ?? "",
    trackSlug: (data.track_slug as string | null) ?? "",
    eventbriteEventId: (data.eventbrite_event_id as string | null) ?? "",
    embedHeight: (data.embed_height as number | null) ?? null,
    schedule: (data.schedule as ScheduleDay[] | null) ?? [],
    secondaryCtaLabel: (data.secondary_cta_label as string | null) ?? "",
    secondaryCtaUrl: (data.secondary_cta_url as string | null) ?? "",
    partners: (data.partners as LandingPartner[] | null) ?? [],
    heroImageUrl: (data.hero_image_url as string | null) ?? "",
    logoUrl: (data.logo_url as string | null) ?? "",
    pageTheme: (data.page_theme as string | null) ?? "",
    footerText: (data.footer_text as string | null) ?? "",
    metaTitle: (data.meta_title as string | null) ?? "",
    metaDescription: (data.meta_description as string | null) ?? "",
    nativeEnroll: (data.native_enroll as boolean | null) ?? false,
    eventIds: await linkedEventIds(svc, { id: data.id as string, eventSlug: (data.event_slug as string | null) ?? null, programSlug: embeddedProgramSlug(data.programs) }),
    comingSoon: (data.coming_soon as boolean | null) ?? false,
    hideAgeZip: (data.hide_age_zip as boolean | null) ?? false,
    enrollOnSignup: (data.enroll_on_signup as boolean | null) ?? false,
    sessions: ((data.sessions as LandingSession[] | null) ?? []).map((x) => ({ id: x.id, label: x.label, trackSlug: x.trackSlug ?? null })),
    enrollCtaLabel: (data.enroll_cta_label as string | null) ?? "",
    bodySections: (data.body_sections as LandingSection[] | null) ?? [],
    instructor: (() => {
      const i = data.instructor as LandingInstructor | null;
      return { name: i?.name ?? "", role: i?.role ?? "", bio: i?.bio ?? "", photoUrl: i?.photoUrl ?? "" };
    })(),
  };

  const events = await listEventOptions(allowedIds);
  return (
    <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-8 space-y-6">
      <div>
        <PageHeader
          title="Edit landing page"
          subtitle={`/${initial.programSlug || "bcc"}/${initial.slug}`}
          actions={
            <div className="flex items-center gap-2">
              <DeleteLandingButton slug={initial.slug} />
              <ManageMenu />
            </div>
          }
        />
      </div>
      <LandingForm initial={initial} originalSlug={initial.slug} programs={programs} events={events} allowPlatform={allowedIds === null} />
    </div>
  );
}
