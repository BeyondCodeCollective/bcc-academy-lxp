import { cache } from "react";
import { headers } from "next/headers";
import { isSupabaseConfigured, createClient, createServiceClient } from "@/lib/supabase/server";
import { DashboardTopBar } from "@/components/dashboard-topbar";
import { getDashboardIndex } from "@/lib/dashboard-index";
import { runningLearnerCourse as runningLearnerCourseUncached } from "@/lib/auth/learner-first";
import { getProgram } from "@/lib/programs/server";
import { getJoinablePrograms, isTutorAvailable } from "@/lib/programs";
import { canAccessAdminPanel, canManageRoles, canManageStudents, canSwitchPrograms, canViewInsights } from "@/lib/roles";
import { manageGroupsFor } from "@/app/dashboard/admin/manage-menu-items";
import { getSessionContext } from "@/lib/auth/session";
import { getPreviewTrackSlug } from "@/lib/auth/preview-mode";
import { getLearnerAccess } from "@/lib/auth/active-enrollment";
import { isStaffResolved } from "@/lib/auth/staff";
import { filterProgramsForViewer } from "@/lib/programs/brand-server";
import { canSeeLibrary } from "@/lib/library/access";

// Every program a super-admin can switch into: the TS-config programs plus
// admin-created organizations (is_dynamic), which have no TS config and are
// otherwise reachable only by hand-editing the program-override cookie.
// Shared by the sidebar user menu and the top-bar account menu.
export async function allSwitchablePrograms(): Promise<
  { slug: string; name: string; domain: string; dnsReady?: boolean }[]
> {
  const programs = getJoinablePrograms().map((p) => ({
    slug: p.slug,
    name: p.name,
    domain: p.domain,
    dnsReady: p.dnsReady,
  }));
  const svcClient = createServiceClient();
  const { data: dynamicOrgs } = await svcClient
    .from("programs")
    .select("id, slug, name")
    .eq("is_dynamic", true)
    .order("name", { ascending: true });
  const orgSlugs = (dynamicOrgs ?? []).map((o) => o.slug as string);
  // Hide-aware, same as the preview menu at the nav bottom: a RETIRED org
  // (it has courses and every one is hidden) stays out of the switcher. A
  // brand-new org with no courses yet still shows, so there's a way in to
  // build its first course.
  const [{ data: orgTracks }, { data: hiddenRows }] = await Promise.all([
    svcClient
      .from("track_overrides")
      .select("program_id, track_slug")
      .in("program_id", (dynamicOrgs ?? []).map((o) => o.id as string)),
    orgSlugs.length
      ? svcClient.from("hidden_courses").select("program_slug, track_slug").in("program_slug", orgSlugs)
      : Promise.resolve({ data: [] }),
  ]);
  const hidden = new Set((hiddenRows ?? []).map((r) => `${r.program_slug}:${r.track_slug}`));
  const known = new Set(programs.map((p) => p.slug));
  for (const org of dynamicOrgs ?? []) {
    if (known.has(org.slug as string)) continue;
    const tracks = (orgTracks ?? []).filter((t) => t.program_id === org.id);
    const retired =
      tracks.length > 0 &&
      tracks.every((t) => hidden.has(`${org.slug}:${t.track_slug}`));
    if (retired) continue;
    programs.push({
      slug: org.slug as string,
      name: org.name as string,
      domain: "bccacademy.io",
      dnsReady: false,
    });
  }
  return filterProgramsForViewer(programs);
}

// The nav (Home) and the top bar (account menu) both ask; one lookup per request.
export const runningLearnerCourse = cache(runningLearnerCourseUncached);

// sidebar with its in-nav account menu, so we render nothing for them.
export async function TopBarShell({ bcc = false }: { bcc?: boolean } = {}) {
  const program = await getProgram();
  if (!isSupabaseConfigured()) return null;
  const ctx = await getSessionContext();
  if (!ctx) return null;
  const role = ctx.student?.role ?? "";
  const previewSlug = await getPreviewTrackSlug(role);
  const isPreviewing = !!previewSlug;
  // Admins now share the light shell, so they get the top bar too, it carries
  // their account menu (the dark in-sidebar UserMenu is gone on the light shell).

  const canSwitch = canSwitchPrograms(role) && !isPreviewing;
  // Staff taking a running course have Home pointed at it (NavShell), so the
  // admin panel moves into this account menu.
  // On BCC hosts every admin gets the entry: admin is a mode reached from the account menu.
  const showAdminPanel =
    canAccessAdminPanel(role) && !isPreviewing && (bcc || !!(await runningLearnerCourse(ctx.userId)));
  // Super-admins manage every program, list them all (Catalyst, Upskill
  // Bahamas, Beyond Code Centers, BGC), not just Catalyst from getAllPrograms.
  const programs = canSwitch ? await allSwitchablePrograms() : [];

  // ⌘K search index (courses, lessons, workshops, recordings), shared,
  // request-cached source also used by the breadcrumb trail.
  const { searchItems } = await getDashboardIndex();

  // Pending registrants are confined to their holding page (see the layout-body
  // gate). Mirror that in search so it doesn't surface program pages they can't
  // reach, clicking would just bounce them, so don't show them at all.
  let confined = false;
  const isLearner =
    !canAccessAdminPanel(role) && !isStaffResolved(ctx.student?.is_staff, ctx.student?.email ?? ctx.userEmail);
  if (isLearner) {
    const supabase = await createClient();
    confined = (await getLearnerAccess(supabase, ctx.userId, program)).pendingOnly;
  }

  // Camp learners (BGC) live in exactly one course, global search only
  // surfaces places they can't go, so drop it for them entirely. The
  // standalone agreement page is a focused sign-here surface (often reached
  // by a shared link), search is noise there for everyone.
  const topBarPathname = (await headers()).get("x-pathname") ?? "";
  const hideSearch =
    (isLearner && program.slug === "bgc") ||
    topBarPathname.startsWith("/dashboard/agreement");

  const askLxp = canViewInsights(role) && !isPreviewing && topBarPathname.startsWith("/dashboard/admin");
  const adminNav = bcc && canAccessAdminPanel(role) && !isPreviewing;

  return (
    <DashboardTopBar
      firstName={ctx.student?.first_name ?? ""}
      lastName={ctx.student?.last_name ?? ""}
      email={ctx.student?.email ?? ctx.userEmail}
      avatarUrl={ctx.student?.avatar_url ?? null}
      canSwitch={canSwitch}
      programs={programs}
      currentProgramSlug={program.slug}
      searchItems={
        confined
          ? []
          : // Workshop lessons are BGC-internal content, outside BGC their
            // pages 404, so they must not surface as search results either.
            program.slug === "bgc"
            ? searchItems
            : searchItems.filter((i) => !i.href.startsWith("/dashboard/workshops"))
      }
      confined={confined}
      hideSearch={hideSearch}
      showAdminPanel={showAdminPanel}
      askLxp={askLxp}
      tutorAvailable={isTutorAvailable(program)}
      workshopsAvailable={program.slug === "bgc"}
      bcc={
        bcc
          ? {
              library: await canSeeLibrary(),
              admin: adminNav
                ? {
                    isManager: canManageStudents(role),
                    showInsights: canViewInsights(role),
                    showMvp: role === "super_admin",
                    askLxp,
                    groups: manageGroupsFor({ role, isMaster: canManageRoles(ctx.userEmail) }),
                  }
                : undefined,
            }
          : undefined
      }
    />
  );
}
