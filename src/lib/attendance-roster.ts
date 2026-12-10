// Names for the Attendance grid, one capped page at a time.
//
// The page ships learner ids only (the grid's counts need them). Names and
// emails load here for the rows on screen, searchable, so the program roster
// never reaches the browser. Enrollments filter by track slug, not program_id.

import type { SupabaseClient } from "@supabase/supabase-js";
import { searchTokens } from "@/lib/people-search";

export const ATTENDANCE_ROSTER_PAGE = 50;

export type AttendanceRosterRow = { id: string; first_name: string; last_name: string; email: string };
export type AttendanceRosterPage = { rows: AttendanceRosterRow[]; total: number };

export async function loadAttendanceRoster(
  svc: SupabaseClient,
  opts: { track: string; staffCohort: boolean; q?: string; offset?: number },
): Promise<AttendanceRosterPage> {
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  // Inner-join embed: only students holding an enrollment in this course.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let b: any = svc
    .from("students")
    .select("id, first_name, last_name, email, student_tracks!inner(student_id)", { count: "exact" })
    .eq("student_tracks.track_slug", opts.track)
    .eq("is_test", false);
  // On a staff cohort the staff are the learners; elsewhere only real learners.
  if (!opts.staffCohort) b = b.eq("role", "student").eq("is_staff", false);
  for (const token of searchTokens(opts.q ?? "")) {
    b = b.or(`first_name.ilike.%${token}%,last_name.ilike.%${token}%,email.ilike.%${token}%`);
  }
  const { data, error, count } = await b
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + ATTENDANCE_ROSTER_PAGE - 1);
  if (error) {
    console.error("loadAttendanceRoster error:", error.message);
    return { rows: [], total: 0 };
  }
  const rows = ((data ?? []) as (AttendanceRosterRow & { student_tracks?: unknown })[]).map((r) => ({
    id: r.id,
    first_name: r.first_name,
    last_name: r.last_name,
    email: r.email,
  }));
  return { rows, total: count ?? rows.length };
}
