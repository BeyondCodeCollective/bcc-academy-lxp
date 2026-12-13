import type { createServiceClient } from "@/lib/supabase/server";
import { platformRollupRows } from "./platform-rollup";
import { computePlatformStocks, loadActivity, loadCounts, loadDimensions, loadLearners } from "./platform-stocks";

type Svc = ReturnType<typeof createServiceClient>;

/**
 * Nightly writer for the Platform Analytics rollup: runs the same loaders and
 * compute step the live page runs, then stores counts only. Today's rows are
 * replaced so a rerun cannot leave a stale program or course behind. Throws on a
 * failed write (the caller logs and carries on: nothing else depends on it).
 */
export async function writePlatformRollup(svc: Svc, now: number, snapshotDate: string) {
  const [{ programRows, trackRows }, learnerRows, activity, counts] = await Promise.all([
    loadDimensions(svc),
    loadLearners(svc),
    loadActivity(svc),
    loadCounts(svc),
  ]);
  const rows = platformRollupRows(
    computePlatformStocks({ now, programRows, trackRows, learnerRows, activity, counts }),
    snapshotDate,
  );
  const check = (error: { message: string } | null) => {
    if (error) throw new Error(error.message);
  };
  // Children first, then the daily row: the reader trusts a daily row to mean
  // its program and course rows are complete.
  check((await svc.from("analytics_platform_program_daily").delete().eq("snapshot_date", snapshotDate)).error);
  check((await svc.from("analytics_platform_course_daily").delete().eq("snapshot_date", snapshotDate)).error);
  if (rows.programs.length > 0) check((await svc.from("analytics_platform_program_daily").insert(rows.programs)).error);
  if (rows.courses.length > 0) check((await svc.from("analytics_platform_course_daily").insert(rows.courses)).error);
  check((await svc.from("analytics_platform_daily").upsert(rows.daily, { onConflict: "snapshot_date" })).error);
}
