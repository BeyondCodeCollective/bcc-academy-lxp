import "server-only";
import { requireCapability } from "@/app/dashboard/admin/actions-shared";
import { allowedProgramIds, allowedTrackSlugs } from "@/lib/auth/program-access";
import { resolveScopeTrackSlugs } from "@/lib/programs/scope";

// Authorized enrollment choices for the instructor entry point. Program/course
// restrictions are applied before learner names are loaded or returned.
export async function loadAttendanceReviewOptions() {
  const actor = await requireCapability("facilitate_cohort");
  if (!["instructor", "admin", "super_admin"].includes(actor.role)) throw new Error("Review access is required.");
  const ids = actor.role === "super_admin" ? null : allowedProgramIds(actor.programId, actor.grants);
  if (ids?.length === 0) return [];
  let programQuery = actor.svc.from("programs").select("id, slug, name");
  if (ids) programQuery = programQuery.in("id", ids);
  const programs = await programQuery;
  if (programs.error || !Array.isArray(programs.data)) throw new Error("Unable to load review programs.");
  const choices: { programId: string; courseSlug: string; learnerId: string; label: string }[] = [];
  for (const program of programs.data) {
    const courses = await resolveScopeTrackSlugs({ ids: [program.id], slugs: [program.slug] });
    const narrowed = actor.role === "super_admin" ? null : allowedTrackSlugs(actor.programId, actor.grants, program.id);
    const permitted = courses.filter(slug => !narrowed || narrowed.includes(slug));
    if (!permitted.length) continue;
    let cursor: string | null = null;
    while (true) {
      let query = actor.svc.from("student_tracks").select("id, student_id, track_slug")
        .eq("program_id", program.id).in("track_slug", permitted).order("id").limit(500);
      if (cursor) query = query.gt("id", cursor);
      const page = await query;
      if (page.error || !Array.isArray(page.data)) throw new Error("Unable to load review enrollments.");
      if (!page.data.length) break;
      const next: string = page.data[page.data.length - 1].id;
      if (!next || (cursor !== null && next <= cursor)) throw new Error("Enrollment pagination did not advance.");
      const learners = await actor.svc.from("students").select("id, first_name, last_name")
        .in("id", [...new Set(page.data.map(row => row.student_id))]);
      if (learners.error || !Array.isArray(learners.data)) throw new Error("Unable to load review learners.");
      const names = new Map(learners.data.map(row => [row.id, [row.first_name, row.last_name].filter(Boolean).join(" ")]));
      choices.push(...page.data.map(row => ({ programId: program.id, courseSlug: row.track_slug,
        learnerId: row.student_id, label: `${names.get(row.student_id) || "Unnamed learner"} · ${row.track_slug} · ${program.name || program.slug}` })));
      cursor = next;
    }
  }
  return [...new Map(choices.map(row => [JSON.stringify([row.programId, row.courseSlug, row.learnerId]), row])).values()];
}
