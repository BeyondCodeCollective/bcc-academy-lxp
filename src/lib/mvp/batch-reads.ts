import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import type { StampedAttendance } from "./attendance-ownership";
import type { MvpLinkedCohort } from "./cohort-queries";
import type { MvpAttendanceReview } from "./attendance-verification";

// One read per table for the whole dashboard load, grouped in memory by the
// callers. These replace per-offering loops that issued about 13 round trips
// per course. Every read keeps the existing contract: a stable id cursor that
// runs until an empty page, and a failure throws instead of looking like zero.
export type MvpDb = ReturnType<typeof createServiceClient>;

const PAGE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

async function readAll<T extends { id: string }>(build: (cursor: string | null) => Page<T>, failure: string): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  while (true) {
    const { data, error } = await build(cursor);
    if (error || !Array.isArray(data)) throw new Error(failure);
    if (!data.length) break;
    const next: string = data[data.length - 1].id;
    if (!next || (cursor !== null && next <= cursor)) throw new Error(`${failure.replace(/\.$/, "")}: pagination did not advance.`);
    rows.push(...data);
    cursor = next;
  }
  return rows;
}

export type MvpOverrideRow = {
  id: string; program_id: string; track_slug: string; name: string | null; start_date: string | null;
  total_weeks: number | null; sessions_per_week: number | null; unit_label: string | null;
  last_session_day_offset: number | null; week_summaries: unknown; self_paced: boolean | null; staff_cohort: boolean | null;
};

// Every course definition once: names/dates for the course list, schedule
// fields for each offering, and the staff-cohort flag. The table holds a few
// dozen rows. It is read in the database's own order, as the per-program reads
// were, because the course list order for builder courses follows it.
export async function loadAllTrackOverrides(db: MvpDb): Promise<MvpOverrideRow[]> {
  const { data, error } = await db.from("track_overrides")
    .select("id, program_id, track_slug, name, start_date, total_weeks, sessions_per_week, unit_label, last_session_day_offset, week_summaries, self_paced, staff_cohort")
    .range(0, PAGE - 1).returns<MvpOverrideRow[]>();
  // A full page means rows may be missing: fail rather than drop courses.
  if (error || !Array.isArray(data) || data.length >= PAGE) throw new Error("Unable to load course definitions.");
  return data;
}

export async function loadProgramIdsBySlug(db: MvpDb): Promise<Map<string, string>> {
  const { data, error } = await db.from("programs").select("id, slug");
  if (error || !data) throw new Error("Unable to resolve course schedule ownership.");
  return new Map(data.map((row) => [row.slug as string, row.id as string]));
}

export type MvpDeliveryRow = { id: string; track: string; week_number: number; status: string | null; status_2: string | null; status_3: string | null; recording_url?: string | null; recording_url_2?: string | null; recording_url_3?: string | null };

export async function loadDeliveryByTrack(db: MvpDb, slugs: string[]): Promise<Map<string, MvpDeliveryRow[]>> {
  const grouped = new Map<string, MvpDeliveryRow[]>(slugs.map((slug) => [slug, []]));
  if (!slugs.length) return grouped;
  const rows = await readAll<MvpDeliveryRow>((cursor) => {
    let query = db.from("session_content").select("id, track, week_number, status, status_2, status_3, recording_url, recording_url_2, recording_url_3")
      .in("track", slugs).order("id").limit(PAGE);
    if (cursor !== null) query = query.gt("id", cursor);
    return query.returns<MvpDeliveryRow[]>();
  }, "Unable to verify delivered course sessions.");
  for (const row of rows) grouped.get(row.track)?.push(row);
  return grouped;
}

export type MvpEnrollmentRow = {
  id: string; student_id: string; track_slug: string; program_id: string;
  students: Record<string, unknown> | Array<Record<string, unknown>> | null;
};

// Enrollments for every course, with the embedded profile fields the roster
// filters need. Roles and staff/test flags are filtered by the caller because
// staff cohorts use different rules per course.
export function loadEnrollmentsByTrack(db: MvpDb, slugs: string[], profileColumns: string): Promise<MvpEnrollmentRow[]> {
  if (!slugs.length) return Promise.resolve([]);
  return readAll<MvpEnrollmentRow>((cursor) => {
    let query = db.from("student_tracks")
      .select(`id, student_id, track_slug, program_id, students!inner(id, role, is_staff, is_test, location${profileColumns})`)
      .in("track_slug", slugs).order("id").limit(PAGE);
    if (cursor !== null) query = query.gt("id", cursor);
    return query.returns<MvpEnrollmentRow[]>();
  }, "Unable to load the complete learner roster.");
}

// Attendance for every course. Rosters are applied in memory.
export function loadAttendanceByTrack(db: MvpDb, slugs: string[]): Promise<StampedAttendance[]> {
  if (!slugs.length) return Promise.resolve([]);
  return readAll<StampedAttendance & { id: string }>((cursor) => {
    let query = db.from("attendance")
      .select("id, program_id, student_id, track, week_number, session_number, checked_in_at")
      .in("track", slugs).order("id").limit(PAGE);
    if (cursor !== null) query = query.gt("id", cursor);
    return query.returns<Array<StampedAttendance & { id: string }>>();
  }, "Unable to load complete attendance records.");
}

// Enrollment links for the attendance audit: any program, any profile.
export function loadEnrollmentLinks(db: MvpDb, slugs: string[]): Promise<Array<{ id: string; student_id: string; track_slug: string }>> {
  if (!slugs.length) return Promise.resolve([]);
  return readAll((cursor) => {
    let query = db.from("student_tracks").select("id, student_id, track_slug").in("track_slug", slugs).order("id").limit(PAGE);
    if (cursor !== null) query = query.gt("id", cursor);
    return query.returns<Array<{ id: string; student_id: string; track_slug: string }>>();
  }, "Unable to verify attendance enrollment links.");
}

export function loadReviewsByCourse(db: MvpDb, programIds: string[], slugs: string[]): Promise<MvpAttendanceReview[]> {
  if (!programIds.length || !slugs.length) return Promise.resolve([]);
  return readAll<MvpAttendanceReview & { id: string }>((cursor) => {
    let query = db.from("mvp_attendance_reviews")
      .select("id, revision, program_id, student_id, track_slug, week_number, session_number, session_held_at, eligibility, eligibility_basis, outcome, recorded_by, recorded_at")
      .in("program_id", programIds).in("track_slug", slugs).order("id").limit(PAGE);
    if (cursor !== null) query = query.gt("id", cursor);
    return query.returns<Array<MvpAttendanceReview & { id: string }>>();
  }, "Unable to load complete attendance review evidence.");
}

// Cohort metadata for every offering, keyed `${programId}:${courseSlug}`. Null
// or unrelated track links are never inferred.
export async function loadLinkedCohortsByCourse(db: MvpDb, programIds: string[], slugs: string[]): Promise<Map<string, MvpLinkedCohort[]>> {
  const byCourse = new Map<string, MvpLinkedCohort[]>();
  if (!programIds.length || !slugs.length) return byCourse;
  type Row = { id: string; program_id: string; track_slug: string; name: string; display_name: string | null; start_date: string | null; end_date: string | null };
  const rows = await readAll<Row>((cursor) => {
    let query = db.from("cohorts").select("id, program_id, track_slug, name, display_name, start_date, end_date")
      .in("program_id", programIds).in("track_slug", slugs).order("id", { ascending: true }).limit(PAGE);
    if (cursor !== null) query = query.gt("id", cursor);
    return query.returns<Row[]>();
  }, "Unable to load linked cohorts.");
  for (const cohort of rows) {
    const key = `${cohort.program_id}:${cohort.track_slug}`;
    const list = byCourse.get(key) ?? [];
    list.push({ id: cohort.id, name: cohort.display_name?.trim() || cohort.name, startDate: cohort.start_date, endDate: cohort.end_date });
    byCourse.set(key, list);
  }
  return byCourse;
}
