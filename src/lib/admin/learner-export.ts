import type { createServiceClient } from "@/lib/supabase/server";

export type LearnerExportExtras = {
  zip: string | null;
  state: string | null;
  date_of_birth: string | null;
  age: number | null;
};

// Most learners one export can ask for. Same cap as the attendance export.
export const LEARNER_EXPORT_MAX = 1000;

/** Whole-years age from a YYYY-MM-DD birth date, or null. */
export function ageFromDob(dob: string | null, now = new Date()): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split("-").map(Number);
  let age = now.getFullYear() - y;
  const beforeBirthday =
    now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d);
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

/**
 * Zip, state, date of birth and age for the Analytics CSV, loaded only when an
 * admin clicks Export so the page never ships them. A learner is returned only
 * when they sit in one of the actor's programs (`programIds`, null = every
 * program) or are enrolled in a course the actor may see (`trackSlugs`, null =
 * every course); ids outside both are dropped even if the caller posted them.
 */
export async function loadLearnerExportExtras(
  svc: ReturnType<typeof createServiceClient>,
  studentIds: string[],
  programIds: string[] | null,
  trackSlugs: string[] | null,
): Promise<Record<string, LearnerExportExtras>> {
  const ids = Array.from(new Set(studentIds)).slice(0, LEARNER_EXPORT_MAX);
  if (ids.length === 0) return {};
  if (programIds && programIds.length === 0 && trackSlugs && trackSlugs.length === 0) return {};

  const allowed = new Set<string>();
  if (!programIds) {
    ids.forEach((id) => allowed.add(id));
  } else if (programIds.length > 0) {
    const { data, error } = await svc.from("students").select("id").in("id", ids).in("program_id", programIds);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { id: string }[]) allowed.add(r.id);
  }
  // Learners homed in another program but enrolled in a course the actor sees.
  const rest = ids.filter((id) => !allowed.has(id));
  if (rest.length > 0 && (!trackSlugs || trackSlugs.length > 0)) {
    let q = svc.from("student_tracks").select("student_id").in("student_id", rest);
    if (trackSlugs) q = q.in("track_slug", trackSlugs);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { student_id: string }[]) allowed.add(r.student_id);
  }
  if (allowed.size === 0) return {};

  const { data, error } = await svc
    .from("students")
    .select("id, zip, state, date_of_birth")
    .in("id", Array.from(allowed));
  if (error) throw new Error(error.message);
  const out: Record<string, LearnerExportExtras> = {};
  for (const r of (data ?? []) as { id: string; zip: string | null; state: string | null; date_of_birth: string | null }[]) {
    out[r.id] = {
      zip: r.zip ?? null,
      state: r.state ?? null,
      date_of_birth: r.date_of_birth ?? null,
      age: ageFromDob(r.date_of_birth),
    };
  }
  return out;
}
