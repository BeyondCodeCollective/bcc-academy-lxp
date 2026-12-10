import { createServiceClient } from "@/lib/supabase/server";
import { fetchResourcesForProgram, type Resource } from "@/lib/resources";

export type CourseAnnouncement = {
  id: string;
  message: string;
  track_slug: string | null;
  created_at: string;
  expires_at: string;
};

export type CourseContent = {
  announcements: CourseAnnouncement[];
  /** Program-wide rows plus this course's own rows; empty hides the section. */
  resources: (Resource & { track_slug: string | null })[];
};

/** Resources that apply to a course: its own rows and the program-wide ones. */
export function resourcesForCourse(all: Resource[], trackSlug: string): Resource[] {
  return all.filter((r) => r.track_slug === null || r.track_slug === trackSlug);
}

/** Announcements and resources shown on a course page (active rows only). */
export async function getCourseContent(programSlug: string, trackSlug: string): Promise<CourseContent> {
  const svc = createServiceClient();
  const { data: programRow } = await svc.from("programs").select("id").eq("slug", programSlug).maybeSingle();
  const programId = programRow?.id as string | undefined;
  const [{ data: ann }, resources] = await Promise.all([
    programId
      ? svc
          .from("announcements")
          .select("id, message, track_slug, created_at, expires_at")
          .eq("program_id", programId)
          .or(`track_slug.is.null,track_slug.eq.${trackSlug}`)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    fetchResourcesForProgram(programSlug),
  ]);
  return {
    announcements: (ann ?? []) as CourseAnnouncement[],
    resources: resourcesForCourse(resources, trackSlug),
  };
}
