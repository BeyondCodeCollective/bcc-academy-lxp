import { redirect } from "next/navigation";
import Link from "next/link";
import { getSessionContext } from "@/lib/auth/session";
import { canSwitchPrograms, canManageStudents, canManageRoles } from "@/lib/roles";
import { requireManager, allowedProgramSlugsForActor } from "../actions-shared";
import { getJoinablePrograms, getHomeProgramForTrack } from "@/lib/programs";
import { getProgramWithOverrides, fetchDynamicProgram } from "@/lib/programs/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getHiddenTrackSlugs } from "@/lib/programs/hidden";
import { CoursesList } from "./courses-list";
import { OrgTagEditor } from "./org-tag-editor";
import { isOrg } from "@/lib/programs/org";
import type { CourseRow, ProgramGroup } from "./courses-list";
import { PageHeader } from "@/components/page-header";
import { ManageMenu } from "../manage-menu";
import { buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ProgramsListPage() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/");
  const role = ctx.student?.role ?? "";
  if (!canManageStudents(role)) redirect("/dashboard/admin");
  const isSuper = canSwitchPrograms(role);
  // Program admins see their own program(s) only; super-admins see everything.
  const actor = await requireManager();
  const allowedSlugs = await allowedProgramSlugsForActor(actor, actor.svc);
  const mayList = (slug: string) => allowedSlugs === null || allowedSlugs.includes(slug);

  const hidden = await getHiddenTrackSlugs();
  const programs = getJoinablePrograms().filter((p) => mayList(p.slug));

  // DB-overridden track data per program (names reflect track_overrides, and
  // builder-created courses are appended).
  const withOverrides = await Promise.all(
    programs.map((p) => getProgramWithOverrides(p.slug)),
  );

  // Admin-created organizations (is_dynamic) have no TS config, so they're
  // absent from getJoinablePrograms() — resolve each through
  // fetchDynamicProgram so their courses list here too.
  const { data: dynamicRows } = await createServiceClient()
    .from("programs")
    .select("slug")
    .eq("is_dynamic", true)
    .order("name", { ascending: true });
  const dynamicPrograms = (
    await Promise.all(
      (dynamicRows ?? []).map((r) => fetchDynamicProgram(r.slug as string)),
    )
  ).filter((p): p is NonNullable<typeof p> => p !== null && mayList(p.slug));
  withOverrides.push(...dynamicPrograms);
  const dynamicSlugs = new Set(dynamicPrograms.map((p) => p.slug));

  const groups: ProgramGroup[] = withOverrides
    .map((prog) => {
      const rows: CourseRow[] = prog.tracks
        // Catalyst aggregates other programs' tracks. List each track under its
        // HOME program only, so it appears once. Builder courses (no TS home)
        // stay under the program whose overrides created them.
        .filter((t) => {
          const home = getHomeProgramForTrack(t.slug)?.slug;
          return !home || home === prog.slug;
        })
        .map((t) => ({
          slug: t.slug,
          programSlug: prog.slug,
          name: t.name,
          joinUrl: `https://bccacademy.io/join/${prog.slug}?track=${t.slug}`,
          hidden: hidden.has(t.slug),
          // Every course is editable now — saving upserts a track_overrides row
          // even for hardcoded courses (DB-driven, no deploy needed).
          isEditable: true,
        }));

      const byName = (a: CourseRow, b: CourseRow) => a.name.localeCompare(b.name);
      return {
        programSlug: prog.slug,
        programName: prog.name,
        active: rows.filter((r) => !r.hidden).sort(byName),
        hidden: rows.filter((r) => r.hidden).sort(byName),
      };
    })
    // A RETIRED organization (every course hidden) drops out entirely, the same
    // rule the program switcher uses; built-in programs keep their Hidden list.
    .filter(
      (g) =>
        g.active.length > 0 || (g.hidden.length > 0 && !dynamicSlugs.has(g.programSlug)),
    );

  // Org tag per program (bcc or bgc). Everyone who manages a program sees it;
  // only master can change it (enforced again in updateProgramOrgAction).
  const { data: orgRows } = await createServiceClient()
    .from("programs")
    .select("slug, name, org")
    .order("name", { ascending: true });
  const orgTags = (orgRows ?? [])
    .filter((r) => mayList(r.slug as string))
    .map((r) => ({
      slug: r.slug as string,
      name: (r.name as string | null) ?? (r.slug as string),
      org: isOrg(r.org) ? r.org : ("bcc" as const),
    }));

  return (
    <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-8 space-y-6">
      <div>
        <PageHeader
          title="Courses"
          subtitle={`Every course ${isSuper ? "across all programs" : "in your program"}. Click a course to manage it, copy its join link, or hide it from the admin and catalog (reversible — nothing is deleted).`}
          noWrap
          actions={
            <div className="flex items-center gap-2">
              <Link
                href="/dashboard/admin/programs/new"
                className={`${buttonClass("primary", "md")} shrink-0`}
              >
                New Course
              </Link>
              <ManageMenu isMaster={canManageRoles(ctx.userEmail)} isSuper={isSuper} />
            </div>
          }
        />
      </div>

      <CoursesList groups={groups} />

      <OrgTagEditor programs={orgTags} canEdit={canManageRoles(ctx.userEmail)} />
    </div>
  );
}
