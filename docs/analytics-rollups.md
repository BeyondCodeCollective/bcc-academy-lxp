# Analytics rollups: schema design

Issue #1430, goal #1428. Dashboards (#1431) and board reports will read these tables instead of scanning enrollments, attendance and submissions on every page load. This change adds the schema and the nightly filler only. No dashboard moves onto it here.

## Decisions taken

Read access is scoped per program (see Access). Flows count a UTC calendar day (see Measures). Backfill stays deferred (see Backfill plan).

## Access

RLS lets `authenticated` users select rollup rows through `current_user_can_read_rollup(program_id, track_slug)`, a SECURITY DEFINER helper in the migration that follows the app's tiers (`docs/access-control.md`). There is no write policy, so only the service role writes.

| Who | Reads |
|---|---|
| `super_admin` (master is an email-gated super_admin) | every program |
| `admin` | their home program (`students.program_id`), plus any whole-program `staff_program_access` grant |
| `instructor` | programs where they hold `instructor_tracks`; course rows only for their own tracks |
| `staff_program_access` grant | whole-program grant: the program and all its courses; track grant: that course only |

Dashboards use the service client and scope in code, so the policy only matters for direct browser-key reads.

## Tables

| Table | Grain | Key | Status |
|---|---|---|---|
| `analytics_daily_snapshots` | day x program | `(snapshot_date, program_id)` | exists; three columns added |
| `analytics_course_daily` | day x program x course | `(snapshot_date, program_id, track_slug)` | new |

Both tables carry the same measures. Program rows also keep `total_accounts` (distinct enrolled learners) and `video_views_total`; course rows call the first one `enrolled`.

| Measure | Kind | Meaning |
|---|---|---|
| `total_accounts` / `enrolled` | stock | learners enrolled now (students only, no staff or test; staff cohorts follow `isLearnerOnCourse`) |
| `active_1d`, `active_7d` | stock | enrolled learners with `last_activity_at` in the window (behavior, never login) |
| `video_views_total` | stock | week_progress rows with `video_watched_at` set, learners only (program rows only) |
| `checkins_prev_day` | flow | attendance rows checked in during the previous UTC calendar day |
| `submissions_prev_day` | flow | submissions submitted during the previous UTC calendar day |
| `videos_prev_day` | flow | lessons watched (`week_progress.video_watched_at`) during the previous UTC calendar day; null before the trend columns existed |
| `active_flow_prev_day` | flow | distinct learners with a lesson, check-in or submission during the previous UTC calendar day; null before the trend columns existed |
| `completions_total` | stock | certificates issued to date (completion = certificate) |

**Flow day.** Programs have no timezone column, so flows use UTC. The cron runs at 06:00 UTC and a row's `snapshot_date` is the run date, so `*_prev_day` covers `[snapshot_date - 1 day, snapshot_date)` in UTC: a complete day, never a partial one. Stocks are as of the run. Reporting in ET would need a per-program timezone first.

A program row's flows are the sum of its course rows. Its learner counts are distinct people, so they do not equal the sum of course `enrolled` for anyone on two courses.

**No learner PII.** No ids, names or emails are stored. `program_id` and `track_slug` are the only dimensions. A course with 3 learners is still a count of people, so reports that leave BCC should apply their own minimum-cell rule.

## How it is filled

`/api/cron/daily-snapshot` (06:00 UTC) fetches enrollments, students, week_progress, attendance and submissions from the previous UTC day, and all track_completions with the service client. `src/lib/analytics/rollup.ts` turns those rows into course and program rows, and the route upserts both tables, so a re-run on the same day overwrites instead of duplicating. The definitions are the ones the snapshot already used after the 2026-08-18 audit fix.

Load is six reads once a night, trivial at 243 students. Past roughly 50k enrollments, move the aggregation into a SQL function and keep the same tables.

## Backfill plan

Stocks (`enrolled`, `active_*`) cannot be rebuilt: the platform keeps only each learner's last activity, which is why the snapshot table exists. They accumulate from the first run.

Flows can be rebuilt from source: `checkins_prev_day` from `attendance.checked_in_at`, `submissions_prev_day` from `submissions.submitted_at`, `completions_total` from `track_completions.completed_at` (cumulative to each date). A one-off `scripts/backfill-analytics-rollups.mjs`, run with `node --env-file=.env.local` like `audit-data.mjs`, would write those rows with stock columns at 0 (marked by `enrolled = 0`). Backfill stays deferred: no script is written or run in this change. Decide the scope when a report needs history.

## Questions it answers

Is a program growing (enrolled over time)? How many learners were active this week in each course? Which days drive check-ins and submissions? How many certificates exist per course and how fast are they issued? What did last month look like for the board report, without recomputing it?

It does not answer who is at risk (person-level, stays in live queries), survey outcomes (n-guarded pairs in `outcomes.ts`), or attendance as a share of sessions held (needs held-session counts, deferred below).

## Stays in Supabase, and what could split out (#1432)

All of it stays in Supabase Postgres: a few thousand rows a year, and RLS already gives staff access. The candidate for a split is the raw event log, `activity_events` (10k rows and growing), where an analytics store would take the high-volume reads. The rollups would then be built from that store instead of Postgres, and the table shapes here would not change, which is why the grain is fixed now.

## Deferred on purpose

A per-session attendance rollup and a survey rollup. Both need audit fixes first: the Zoom N-1 attendance bug and course length from `track_overrides` (audit F1, F2). Rolling up wrong inputs would freeze them into history.

## Verify after applying

Apply the migration, trigger the cron once, then check that `analytics_course_daily` has one row per course and that each program's `total_accounts` matches the value the old snapshot would have written.
