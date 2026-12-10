import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";

// Call only for an authorized, visible offering that passed date selection.
// This audit is independent of the KPI roster. It returns no identities/counts
// and never creates enrollments or makes historical attendance evaluable.
//
// The caller supplies the offering's attendance learners and every learner
// enrolled anywhere in this course (any program, any profile), both read once
// for all offerings. An enrollment anywhere for this course is not the
// missing-enrollment case. Program-stamp disagreements belong to the ownership
// review. Only the rare unmatched learners cost a profile read.
export async function hasMissingEnrollmentAttendance(
  db: ReturnType<typeof createServiceClient>, attendanceStudentIds: Iterable<string>,
  enrolledStudentIds: ReadonlySet<string>, location: string | null,
): Promise<boolean> {
  const missingIds = [...new Set(attendanceStudentIds)].filter(id => !enrolledStudentIds.has(id));
  for (let offset = 0; offset < missingIds.length; offset += 100) {
    const missing = missingIds.slice(offset, offset + 100);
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
  return false;
}
