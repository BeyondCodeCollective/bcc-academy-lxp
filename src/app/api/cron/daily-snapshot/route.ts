import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getEveryProgramConfig } from "@/lib/programs";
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

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  }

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

  const [enrollR, studentsR, progressR, checkinsR, subsR, compR] = await Promise.all([
    svc.from("student_tracks").select("student_id, track_slug"),
    svc.from("students").select("id, role, is_test, is_staff, last_activity_at"),
    svc.from("week_progress").select("user_id, track_slug").not("video_watched_at", "is", null),
    svc.from("attendance").select("student_id, track, program_id, checked_in_at").gte("checked_in_at", flowDay.start).lt("checked_in_at", flowDay.end),
    svc.from("submissions").select("student_id, track_slug, program_id, submitted_at").gte("submitted_at", flowDay.start).lt("submitted_at", flowDay.end),
    svc.from("track_completions").select("student_id, track_slug, program_id"),
  ]);
  const fetchErr = [enrollR, studentsR, progressR, checkinsR, subsR, compR].find((r) => r.error)?.error;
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
    now,
    flowDay,
  });

  const rows = programRollups.map((r) => ({ snapshot_date: snapshotDate, ...r }));
  const courseRows = courses.map((r) => ({ snapshot_date: snapshotDate, ...r }));

  if (rows.length > 0) {
    const { error: upErr } = await svc
      .from("analytics_daily_snapshots")
      .upsert(rows, { onConflict: "snapshot_date,program_id" });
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

  return NextResponse.json({ ok: true, snapshotDate, programs: rows.length, courses: courseRows.length });
}
