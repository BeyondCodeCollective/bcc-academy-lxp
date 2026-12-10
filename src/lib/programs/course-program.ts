import type { createServiceClient } from "@/lib/supabase/server";

export type CourseProgram = { id: string; isDynamic: boolean };

/**
 * The program a course may be filed under, looked up by slug in the programs
 * table. The DB is the registry (built-in hubs and admin-created orgs alike),
 * so there is no hardcoded slug list. Returns null for an unknown slug.
 * Who may use the program is a separate, per-actor check made by the caller.
 */
export async function findCourseProgram(
  svc: ReturnType<typeof createServiceClient>,
  slug: string,
): Promise<CourseProgram | null> {
  if (!slug) return null;
  const { data } = await svc
    .from("programs")
    .select("id, is_dynamic")
    .eq("slug", slug)
    .maybeSingle<{ id: string; is_dynamic: boolean | null }>();
  return data ? { id: data.id, isDynamic: data.is_dynamic === true } : null;
}
