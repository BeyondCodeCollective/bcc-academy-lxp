"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { canAccessAdminPanel } from "@/lib/roles";
import { PREVIEW_COOKIE, LUNCH_LEARN_PREVIEW_SLUG } from "@/lib/auth/preview-mode";
import { resolveHomeProgramSlug } from "@/lib/programs/server";
import { getPreviewScope } from "@/lib/auth/preview-scope";

/**
 * May this staffer preview this slug? Super-admins may preview anything
 * (including the Lunch & Learns sentinel). Program admins are confined to
 * courses homed in their program(s); instructors to the courses they're
 * assigned to teach — so an admin can walk their own program's student view
 * but not another program's, and an instructor not another cohort's.
 */
async function previewAllowed(
  studentId: string,
  role: string,
  slug: string,
): Promise<boolean> {
  const scope = await getPreviewScope(studentId, role);
  if (scope === null) return true;
  // The L&L sentinel is a super-admin-only convenience.
  if (slug === LUNCH_LEARN_PREVIEW_SLUG) return false;
  if ("tracks" in scope) return scope.tracks.has(slug);
  const home = await resolveHomeProgramSlug(slug);
  return !!home && scope.programs.has(home);
}

/**
 * Set the preview cookie to a specific track slug, or clear it. Only
 * super-admins can change preview state — other roles get a silent no-op.
 *
 * Exiting lands on the admin panel, not /dashboard: a staffer enrolled in a
 * running course (Field Ready staff cohort) is sent from /dashboard straight
 * back into that course, so Exit preview looked like it did nothing.
 *
 * Preview is a transient overlay: the program skin for the previewed course
 * is derived from this cookie at resolution time (resolveBaseProgram), so we
 * deliberately do NOT touch the sticky program-override here. Clearing the
 * cookie reverts the admin to their real program context automatically.
 */
export async function setPreviewTrackSlug(slug: string | null) {
  const ctx = await getSessionContext();
  const role = ctx?.student?.role ?? "";
  if (!canAccessAdminPanel(role)) return;

  const cookieStore = await cookies();
  if (!slug) {
    cookieStore.delete(PREVIEW_COOKIE);
  } else {
    // A non-super-admin may only preview a course in their scope.
    if (!ctx || !(await previewAllowed(ctx.userId, role, slug))) return;
    cookieStore.set(PREVIEW_COOKIE, slug, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 8, // 8 hours
    });
  }
  redirect(slug ? "/dashboard" : "/dashboard/admin");
}

/**
 * Clear the preview cookie without navigating. Called on sign-out: the cookie
 * is httpOnly, so the browser can't drop it, and a stale one survived into the
 * next sign-in, which then opened in student view.
 */
export async function clearPreviewCookie() {
  (await cookies()).delete(PREVIEW_COOKIE);
}
