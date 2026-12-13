// Creating a course, and hiding or showing one. Shared by Admin → Manage Courses
// and the Slack agent. Lives outside the "use server" action files so the Slack
// path (no cookie session, the actor comes from the Slack user) runs the exact
// same code. Callers prove the actor's capability first; this enforces the
// program boundary, does the writes and revalidates.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { assertTrackInActorProgram, resolveProgramForActor, type AdminActor } from "@/app/dashboard/admin/actions-shared";
import { getProgramBySlug } from "@/lib/programs";
import { toSlug } from "@/lib/programs/slug";
import { ensureLandingForCourse } from "@/lib/landing-pages";

type Svc = ReturnType<typeof createServiceClient>;
type Actor = AdminActor & { svc: Svc; userId: string };

/** Bust every cached surface that lists or renders course metadata, or the
 *  route-cached admin home keeps serving the old state. */
export function revalidateCourseSurfaces(trackSlug?: string) {
  revalidatePath("/dashboard", "page");
  revalidatePath("/dashboard/admin", "page");
  if (trackSlug) {
    revalidatePath(`/dashboard/track/${trackSlug}`, "page");
    revalidatePath(`/dashboard/track/${trackSlug}/[week]`, "page");
  }
}

export type CreateCourseResult =
  | {
      success: true;
      slug: string;
      joinUrl: string;
      /** Landing page paired with the course; null only if creating it failed. */
      landingSlug: string | null;
      /** False when a page already existed at that slug or for that course. */
      landingCreated: boolean;
    }
  | { success: false; error: string };

export async function createCourseCore(
  actor: Actor,
  formData: {
    name: string;
    instructor: string;
    totalWeeks: number;
    sessionsPerWeek: number;
    phase?: string;
    /** Program the course is filed under. Defaults to Catalyst (the umbrella). */
    programSlug?: string;
  },
): Promise<CreateCourseResult> {
  const { svc } = actor;

  const { name, instructor, totalWeeks, sessionsPerWeek, phase } = formData;
  const programSlug = formData.programSlug ?? "catalyst";
  // Binds the new course to a program the actor may act in (throws otherwise).
  await resolveProgramForActor(actor, svc, programSlug);

  if (!name.trim()) return { success: false, error: "Course name is required." };
  if (!instructor.trim()) return { success: false, error: "Instructor name is required." };
  if (!Number.isFinite(totalWeeks) || !Number.isInteger(totalWeeks) || totalWeeks < 1 || totalWeeks > 52) return { success: false, error: "Weeks must be between 1 and 52." };
  if (!Number.isFinite(sessionsPerWeek) || !Number.isInteger(sessionsPerWeek) || sessionsPerWeek < 1 || sessionsPerWeek > 7) return { success: false, error: "Sessions per week must be between 1 and 7." };
  const slug = toSlug(name);
  if (!slug) return { success: false, error: "Could not derive a valid slug from the course name." };

  const { data: programRow } = await svc
    .from("programs")
    .select("id, is_dynamic")
    .eq("slug", programSlug)
    .single<{ id: string; is_dynamic: boolean | null }>();
  if (!programRow) {
    return { success: false, error: `Could not find the ${programSlug} program. Please contact an engineer.` };
  }

  // Admin-created organizations (is_dynamic) have no TS config. The program
  // row itself is the authorization (resolveProgramForActor scoped the actor).
  const isDynamicOrg = programRow.is_dynamic === true;

  // Uniqueness check: TS config tracks in the chosen program. Skipped for
  // dynamic orgs, because getProgramBySlug() falls back to Catalyst for any
  // slug it doesn't know and would reject valid course names.
  if (!isDynamicOrg) {
    const programTracks = getProgramBySlug(programSlug).tracks;
    if (programTracks.some((t) => t.slug === slug)) {
      return { success: false, error: `A course with this name already exists (slug: ${slug}).` };
    }
  }

  // Uniqueness check: existing track_overrides rows under the chosen program
  const { data: existing } = await svc
    .from("track_overrides")
    .select("track_slug")
    .eq("program_id", programRow.id)
    .eq("track_slug", slug)
    .maybeSingle();
  if (existing) {
    return { success: false, error: `A course with this name already exists (slug: ${slug}).` };
  }

  const { error: trackError } = await svc
    .from("track_overrides")
    .insert({
      program_id: programRow.id,
      track_slug: slug,
      name: name.trim(),
      instructor: instructor.trim(),
      total_weeks: totalWeeks,
      sessions_per_week: sessionsPerWeek,
      // Not scheduled until an admin sets a schedule (Edit Course): a
      // creation-day default silently made every new course live immediately.
      start_date: null,
      phase: phase ?? "core",
    });

  if (trackError) {
    console.error("[createCourseAction] track_overrides insert failed:", trackError);
    return { success: false, error: "Failed to create course. Please try again." };
  }

  // The pair is the unit: a cohort with no landing page has no way for anyone
  // to sign up for it, and saving a landing page has created its course since
  // #1029. This closes the other direction so the two can't be made apart.
  const landing = await ensureLandingForCourse(svc, slug, name.trim(), programSlug);

  revalidateCourseSurfaces(slug);
  if (landing.created) revalidatePath("/dashboard/admin/landing");
  return {
    success: true,
    slug,
    joinUrl: `https://bccacademy.io/join/${programSlug}?track=${slug}`,
    landingSlug: landing.slug,
    landingCreated: landing.created,
  };
}

/** Hide a course. Reversible, never deletes. Keyed by (program_slug, track_slug)
 *  so it works for TS-config and DB courses alike. */
export async function hideCourseCore(actor: Actor, programSlug: string, trackSlug: string): Promise<{ success: boolean; error?: string }> {
  const { svc } = actor;
  await assertTrackInActorProgram(actor, svc, trackSlug);
  const { error } = await svc.from("hidden_courses").upsert(
    { program_slug: programSlug, track_slug: trackSlug, hidden_at: new Date().toISOString(), hidden_by: actor.userId ?? null },
    { onConflict: "program_slug,track_slug" },
  );
  if (error) {
    console.error("[hideCourseAction] failed:", error);
    return { success: false, error: "Failed to hide course." };
  }
  revalidateCourseSurfaces(trackSlug);
  return { success: true };
}

export async function showCourseCore(actor: Actor, trackSlug: string): Promise<{ success: boolean; error?: string }> {
  const { svc } = actor;
  await assertTrackInActorProgram(actor, svc, trackSlug);
  // Un-hide everywhere: clear any hidden row for this course regardless of
  // which program it was hidden under.
  const { error } = await svc.from("hidden_courses").delete().eq("track_slug", trackSlug);
  if (error) {
    console.error("[showCourseAction] failed:", error);
    return { success: false, error: "Failed to show course." };
  }
  revalidateCourseSurfaces(trackSlug);
  return { success: true };
}
