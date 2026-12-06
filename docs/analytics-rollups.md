# Analytics rollups: schema design

Issue #1430, goal #1428. Dashboards (#1431) and board reports will read these tables instead of scanning enrollments, attendance and submissions on every page load. This change adds the schema and the nightly filler only. No dashboard moves onto it here.

## Decisions for Fonz

1. **Who can read.** The migration lets anyone `current_user_is_staff()` selects (instructor, admin, super_admin) read every program's rollup rows through PostgREST. Rows are counts only, but an instructor or a one-program admin could read another program's totals with the browser key. Dashboards use the service client and scope in code, so nothing depends on this policy. Recommended: keep as is. Alternative: restrict to admin and super_admin.
2. **Window definition.** The `*_1d` flow columns cover the 24 hours before the 06:00 UTC run, the same window as `active_1d`, not a calendar day. Simple and consistent, but "check-ins on Tuesday" means Monday 06:00 UTC to Tuesday 06:00 UTC. Recommended: keep. Alternative: calendar days in ET, which needs a timezone rule per program.
3. **Backfill scope.** Only flows can be rebuilt (see Backfill). Stocks start on the first run. Recommended: backfill flows for the current and last cohort only. Say if you want all history.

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
| `checkins_1d` | flow | attendance rows checked in during the last 24h |
| `submissions_1d` | flow | submissions submitted during the last 24h |
| `completions_total` | stock | certificates issued to date (completion = certificate) |

A program row's flows are the sum of its course rows. Its learner counts are distinct people, so they do not equal the sum of course `enrolled` for anyone on two courses.

**No learner PII.** No ids, names or emails are stored. `program_id` and `track_slug` are the only dimensions. A course with 3 learners is still a count of people, so reports that leave BCC should apply their own minimum-cell rule.

## How it is filled

`/api/cron/daily-snapshot` (06:00 UTC) fetches enrollments, students, week_progress, last-24h attendance and submissions, and all track_completions with the service client. `src/lib/analytics/rollup.ts` turns those rows into course and program rows, and the route upserts both tables, so a re-run on the same day overwrites instead of duplicating. The definitions are the ones the snapshot already used after the 2026-08-18 audit fix.

Load is six reads once a night, trivial at 243 students. Past roughly 50k enrollments, move the aggregation into a SQL function and keep the same tables.

## Backfill plan

Stocks (`enrolled`, `active_*`) cannot be rebuilt: the platform keeps only each learner's last activity, which is why the snapshot table exists. They accumulate from the first run.

Flows can be rebuilt from source: `checkins_1d` from `attendance.checked_in_at`, `submissions_1d` from `submissions.submitted_at`, `completions_total` from `track_completions.completed_at` (cumulative to each date). A one-off `scripts/backfill-analytics-rollups.mjs`, run with `node --env-file=.env.local` like `audit-data.mjs`, would write those rows with stock columns at 0 (marked by `enrolled = 0`). It is not written here: it is only worth doing once decision 3 is made.

## Questions it answers

Is a program growing (enrolled over time)? How many learners were active this week in each course? Which days drive check-ins and submissions? How many certificates exist per course and how fast are they issued? What did last month look like for the board report, without recomputing it?

It does not answer who is at risk (person-level, stays in live queries), survey outcomes (n-guarded pairs in `outcomes.ts`), or attendance as a share of sessions held (needs held-session counts, deferred below).

## Stays in Supabase, and what could split out (#1432)

All of it stays in Supabase Postgres: a few thousand rows a year, and RLS already gives staff access. The candidate for a split is the raw event log, `activity_events` (10k rows and growing), where an analytics store would take the high-volume reads. The rollups would then be built from that store instead of Postgres, and the table shapes here would not change, which is why the grain is fixed now.

## Deferred on purpose

A per-session attendance rollup and a survey rollup. Both need audit fixes first: the Zoom N-1 attendance bug and course length from `track_overrides` (audit F1, F2). Rolling up wrong inputs would freeze them into history.

## Verify after applying

Apply the migration, trigger the cron once, then check that `analytics_course_daily` has one row per course and that each program's `total_accounts` matches the value the old snapshot would have written.
