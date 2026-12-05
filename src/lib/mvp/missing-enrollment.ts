import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";

// Call only for an authorized, visible offering that passed date selection.
// This audit is independent of the KPI roster. It returns no identities/counts
// and never creates enrollments or makes historical attendance evaluable.
export async function hasMissingEnrollmentAttendance(
  db: ReturnType<typeof createServiceClient>, programId: string, courseSlug: string,
  location: string | null,
): Promise<boolean> {
  let cursor: string | null = null;
  while (true) {
    let query = db.from("attendance").select("id, student_id")
      .eq("program_id", programId).eq("track", courseSlug).order("id").limit(500);
    if (cursor) query = query.gt("id", cursor);
    const page = await query;
    if (page.error || !Array.isArray(page.data)) throw new Error("Unable to check attendance enrollment gaps.");
    if (!page.data.length) return false;
    const next: string = page.data[page.data.length - 1].id;
    if (!next || (cursor !== null && next <= cursor)) throw new Error("Attendance enrollment audit pagination did not advance.");
    const ids = [...new Set(page.data.map(row => row.student_id))];
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = ids.slice(offset, offset + 100);
      const enrolled = new Set<string>();
      let enrollmentCursor: string | null = null;
      while (true) {
        // An enrollment anywhere for this course is not the missing-enrollment
        // case. Program-stamp disagreements belong to the ownership review.
        let lookup = db.from("student_tracks").select("id, student_id")
          .eq("track_slug", courseSlug).in("student_id", batch).order("id").limit(500);
        if (enrollmentCursor) lookup = lookup.gt("id", enrollmentCursor);
        const result = await lookup;
        if (result.error || !Array.isArray(result.data)) throw new Error("Unable to verify attendance enrollment links.");
        if (!result.data.length) break;
        const last: string = result.data[result.data.length - 1].id;
        if (!last || (enrollmentCursor !== null && last <= enrollmentCursor)) throw new Error("Attendance enrollment link pagination did not advance.");
        result.data.forEach(row => enrolled.add(row.student_id));
        enrollmentCursor = last;
      }
      const missing = batch.filter(id => !enrolled.has(id));
      if (!missing.length) continue;
      let profileCursor: string | null = null;
      while (true) {
        let lookup = db.from("students").select("id, role, is_staff, is_test, location")
          .in("id", missing).order("id").limit(100);
        if (profileCursor) lookup = lookup.gt("id", profileCursor);
        const profiles = await lookup;
        if (profiles.error || !Array.isArray(profiles.data)) throw new Error("Unable to verify attendance review eligibility.");
        if (!profiles.data.length) break;
        // Without historical enrollment, staff-cohort membership cannot establish
        // eligibility. Only ordinary, non-staff/non-test student profiles qualify.
        if (profiles.data.some(person => missing.includes(person.id) && person.role === "student" &&
          (person.is_staff === false || person.is_staff === null) &&
          (person.is_test === false || person.is_test === null) &&
          (!location || (typeof person.location === "string" && person.location.trim() === location)))) return true;
        const last: string = profiles.data[profiles.data.length - 1].id;
        if (!last || (profileCursor !== null && last <= profileCursor)) throw new Error("Attendance profile audit pagination did not advance.");
        profileCursor = last;
      }
    }
    cursor = next;
  }
}
