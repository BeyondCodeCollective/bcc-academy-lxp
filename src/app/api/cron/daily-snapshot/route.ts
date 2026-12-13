import { cronRoute } from "@/lib/cron-run";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getEveryProgramConfig } from "@/lib/programs";
import { getProgramWithOverrides } from "@/lib/programs/server";
import { buildLocationRollup } from "@/lib/analytics/locations-rollup";
import { buildRollups, previousUtcDay, type RollupInput } from "@/lib/analytics/rollup";

// Daily cron (Vercel) that records one learner snapshot per program into
// `analytics_daily_snapshots`: learners, active (behavior) in 1d/7d, videos
// watched. The platform only stores each learner's LAST activity, so daily
// history could never be reconstructed after the fact — this accumulates it
// from today forward with the same definitions the dashboards use.
// Idempotent per day: re-runs upsert the same (snapshot_date, program_id) row.
// Also writes `analytics_course_daily` (one row per course); design in docs/analytics-rollups.md.
//
// Auth mirrors /api/warm: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`
// when the env var is set; with no secret we accept all (preview/local).

export const dynamic = "force-dynamic";
export const preferredRegion = ["iad1"];

function withoutOverviewColumns<T extends { alumni_total?: number; enrolled_by_phase?: unknown }>(row: T) {
  const rest = { ...row };
  delete rest.alumni_total;
  delete rest.enrolled_by_phase;
  return rest;
}

function alumniByProgram(rows: { program_id: string; email: string | null }[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const list = out.get(r.program_id) ?? [];
    list.push(r.email ?? "");
    out.set(r.program_id, list);
  }
  return out;
}

// PostgREST caps a response at 1000 rows, so page through every student.
async function pageStudentZips(svc: ReturnType<typeof createServiceClient>) {
  const PAGE = 1000;
  const out: Parameters<typeof buildLocationRollup>[0] = [];
  for (let from = 0; from < 250_000; from += PAGE) {
    const { data } = await svc
      .from("students")
      .select("zip, program_id, is_test, is_staff")
      .order("id")
      .range(from, from + PAGE - 1);
    const page = (data ?? []) as typeof out;
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

export const GET = cronRoute("daily-snapshot", async () => {

  const svc = createServiceClient();
  const now = Date.now();
  const snapshotDate = new Date(now).toISOString().slice(0, 10); // UTC YYYY-MM-DD
  const flowDay = previousUtcDay(now); // flows = the full UTC day before this run

  // Canonical numbers, or the history is worthless. Before: total_accounts
  // counted admins/staff/tests, active_* was login recency, video_views_total
  // counted every week_progress row including unwatched. And membership was
  // students.program_id, which apex signups stamp as Catalyst. Nothing read
  // the table; now it can be trusted (analytics audit 2026-08-18, F10).
  //  - membership: enrolled in one of the program's track slugs, learners only
  //  - active_1d/7d: last_activity_at (behavior), not last_seen_at (login)
  //  - video_views_total: rows with video_watched_at set
  const [{ data: programs, error: prErr }, { data: overrides, error: ovErr }] = await Promise.all([
    svc.from("programs").select("id, slug"),
    svc.from("track_overrides").select("program_id, track_slug, staff_cohort"),
  ]);
  if (prErr || ovErr) {
    console.error("[cron/daily-snapshot] program load failed", prErr ?? ovErr);
    return NextResponse.json({ ok: false, error: (prErr ?? ovErr)?.message }, { status: 500 });
  }
  // program_id → its track slugs (TS-config tracks + builder courses).
  const slugsByProgram = new Map<string, Set<string>>();
  for (const p of getEveryProgramConfig()) {
    const row = (programs ?? []).find((r) => r.slug === p.slug);
    if (!row) continue;
    slugsByProgram.set(row.id as string, new Set(p.tracks.map((t) => t.slug)));
  }
  for (const o of overrides ?? []) {
    if (!o.program_id) continue;
    let set = slugsByProgram.get(o.program_id as string);
    if (!set) { set = new Set(); slugsByProgram.set(o.program_id as string, set); }
    set.add(o.track_slug as string);
  }

  // Phase per course, merged with track_overrides exactly as the admin Overview
  // read it live (getProgramWithOverrides), so the rollup matches what it replaces.
  const phasesByProgram = new Map<string, Map<string, string>>();
  await Promise.all(
    (programs ?? []).map(async (p) => {
      if (!slugsByProgram.has(p.id as string)) return;
      try {
        const cfg = await getProgramWithOverrides(p.slug as string);
        phasesByProgram.set(p.id as string, new Map(cfg.tracks.map((t) => [t.slug, t.phase ?? "other"])));
      } catch (e) {
        console.error("[cron/daily-snapshot] phase load failed", p.slug, e);
      }
    }),
  );

  const [enrollR, studentsR, progressR, checkinsR, subsR, compR, alumniR] = await Promise.all([
    svc.from("student_tracks").select("student_id, track_slug"),
    svc.from("students").select("id, role, is_test, is_staff, last_activity_at"),
    svc.from("week_progress").select("user_id, track_slug").not("video_watched_at", "is", null),
    svc.from("attendance").select("student_id, track, program_id, checked_in_at").gte("checked_in_at", flowDay.start).lt("checked_in_at", flowDay.end),
    svc.from("submissions").select("student_id, track_slug, program_id, submitted_at").gte("submitted_at", flowDay.start).lt("submitted_at", flowDay.end),
    svc.from("track_completions").select("student_id, track_slug, program_id"),
    svc.from("alumni_enrollments").select("program_id, email"),
  ]);
  const fetchErr = [enrollR, studentsR, progressR, checkinsR, subsR, compR, alumniR].find((r) => r.error)?.error;
  if (fetchErr) {
    console.error("[cron/daily-snapshot] fetch failed", fetchErr);
    return NextResponse.json({ ok: false, error: fetchErr.message }, { status: 500 });
  }
  // Learner-ness is per course (a staff cohort's learners are staff); the
  // aggregation lives in lib/analytics/rollup.ts and emits counts only.
  const { courses, programs: programRollups } = buildRollups({
    slugsByProgram,
    staffCohortSlugs: new Set((overrides ?? []).filter((o) => o.staff_cohort).map((o) => o.track_slug as string)),
    people: (studentsR.data ?? []) as RollupInput["people"],
    enrollments: (enrollR.data ?? []) as RollupInput["enrollments"],
    videos: (progressR.data ?? []) as RollupInput["videos"],
    checkins: (checkinsR.data ?? []) as RollupInput["checkins"],
    submissions: (subsR.data ?? []) as RollupInput["submissions"],
    completions: (compR.data ?? []) as RollupInput["completions"],
    phasesByProgram,
    alumniByProgram: alumniByProgram(alumniR.data ?? []),
    now,
    flowDay,
  });

  const rows = programRollups.map((r) => ({ snapshot_date: snapshotDate, ...r }));
  const courseRows = courses.map((r) => ({ snapshot_date: snapshotDate, ...r }));

  if (rows.length > 0) {
    let { error: upErr } = await svc
      .from("analytics_daily_snapshots")
      .upsert(rows, { onConflict: "snapshot_date,program_id" });
    // Before the overview-columns migration is applied the new columns do not
    // exist; keep the nightly history flowing without them rather than fail.
    if (upErr && /alumni_total|enrolled_by_phase/.test(upErr.message)) {
      console.warn("[cron/daily-snapshot] overview columns missing, writing without them");
      ({ error: upErr } = await svc
        .from("analytics_daily_snapshots")
        .upsert(rows.map((r) => withoutOverviewColumns(r)), { onConflict: "snapshot_date,program_id" }));
    }
    if (upErr) {
      console.error("[cron/daily-snapshot] upsert failed", upErr);
      return NextResponse.json({ ok: false, error: upErr.message }, { status: 500 });
    }
  }

  if (courseRows.length > 0) {
    const { error: cErr } = await svc
      .from("analytics_course_daily")
      .upsert(courseRows, { onConflict: "snapshot_date,program_id,track_slug" });
    if (cErr) {
      console.error("[cron/daily-snapshot] course upsert failed", cErr);
      return NextResponse.json({ ok: false, error: cErr.message }, { status: 500 });
    }
  }

  // Participant locations (admin Locations map). New table: if its migration is
  // not applied yet, log and carry on; nothing else depends on it.
  const locationRows = buildLocationRollup(
    await pageStudentZips(svc),
  ).map((r) => ({ snapshot_date: snapshotDate, ...r }));
  if (locationRows.length > 0) {
    const programIds = Array.from(new Set(locationRows.map((r) => r.program_id)));
    // Replace today's rows so a rerun cannot leave a stale state behind.
    const { error: dErr } = await svc
      .from("analytics_location_daily")
      .delete()
      .eq("snapshot_date", snapshotDate)
      .in("program_id", programIds);
    const { error: lErr } = dErr
      ? { error: dErr }
      : await svc.from("analytics_location_daily").insert(locationRows);
    if (lErr) console.warn("[cron/daily-snapshot] location rollup skipped", lErr.message);
  }

  return NextResponse.json({ ok: true, snapshotDate, programs: rows.length, courses: courseRows.length });
});
