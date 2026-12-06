import type { createServiceClient } from "@/lib/supabase/server";

export type ExportExtras = { zip: string | null; state: string | null; date_of_birth: string | null };

// Most learners one export can ask for. The People roster of the biggest
// program is about 200; this leaves room without letting a posted list grow
// without bound.
export const EXPORT_EXTRAS_MAX = 1000;

/**
 * Zip, state and date of birth for the attendance CSV, loaded only when an
 * admin clicks Export so the page itself never ships them. `programIds` is the
 * actor's allowed programs, or null for super_admin/master; rows outside it
 * are dropped even if the caller posted their ids.
 */
export async function loadAttendanceExportExtras(
  svc: ReturnType<typeof createServiceClient>,
  studentIds: string[],
  programIds: string[] | null,
): Promise<Record<string, ExportExtras>> {
  const ids = Array.from(new Set(studentIds)).slice(0, EXPORT_EXTRAS_MAX);
  if (ids.length === 0 || (programIds && programIds.length === 0)) return {};
  let q = svc.from("students").select("id, zip, state, date_of_birth").in("id", ids);
  if (programIds) q = q.in("program_id", programIds);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const out: Record<string, ExportExtras> = {};
  for (const r of (data ?? []) as (ExportExtras & { id: string })[]) {
    out[r.id] = { zip: r.zip ?? null, state: r.state ?? null, date_of_birth: r.date_of_birth ?? null };
  }
  return out;
}
