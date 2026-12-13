# Analytics lane audit: reports read only from nightly rollups

Goal #1428. Reports, admin dashboards and funder or board reports should read the nightly rollups (`analytics_daily_snapshots` at program grain, `analytics_course_daily` at course grain, design in `docs/analytics-rollups.md`), so the analytics lane can split out of the product database later. Written 2026-12-12 against `main` at #1577.

State when audited: the rollup tables, the nightly filler (`/api/cron/daily-snapshot`) and a tested reader (`src/lib/analytics/rollup-read.ts`) exist, but no surface read them. Every report below read live tables.

## Verdicts

- **Rollup**: an aggregate report. Must read rollups.
- **Live, by design**: person-level, per-session, or "now" data (a learner's own progress, a roster, an operational lookup). Stays live and is marked so, per the task rule.
- **Writer**: the job that builds the rollups. Reads source tables on purpose.
- Status: **done** (this PR series), **todo** (needs rollup columns first), **n/a** (stays live).

## Surfaces

| Surface | File | Reads | Verdict and fix | Status |
|---|---|---|---|---|
| Admin Analytics, Overview strip (students, alumni, by phase, per track) | `src/app/dashboard/admin/overview-panel.tsx` | was 12 live reads via `fetchAllInsightsData` (students, student_tracks, alumni_enrollments, attendance, submissions, reflections, week_progress) to show 4 numbers | Rollup. Reads the latest program row plus that day's course rows. New additive columns `alumni_total`, `enrolled_by_phase` (migration `20261212010000_rollup_overview_columns.sql`, unapplied). Falls back to live until the migration is applied and the cron has run once. Parity test pins live and rollup to the same numbers | done (PR #1 of this series) |
| Platform analytics (master only): totals, per program, per course, trends, signups by month | `src/lib/analytics/platform.ts`, `platform-analytics/page.tsx` | 14 tables, full scans (`fetchAll` up to 250k rows each): students, student_tracks, week_progress, attendance, submissions, reflections, track_completions, survey_responses, tutor_messages, activity_events, plus counts | Rollup, in two PRs. PR 1 (this one): totals, per-program and per-course tables read the nightly platform tables (`analytics_platform_daily`, `_program_daily`, `_course_daily`, migration `20261213010000_rollup_platform_totals.sql`, unapplied), filled by the same loaders and compute step the live page uses (`platform-stocks.ts`), so parity is by construction and tested. They stay separate from `analytics_daily_snapshots` because the page attributes by the learner's own program (`students.program_id`), not by enrollment. Reads live when there is no snapshot or it is over 3 days old. PR 2: period trends read `analytics_platform_flow_daily` (14 days rewritten nightly) and signups read `analytics_signups_monthly` (migration `20261213020000_rollup_platform_flows.sql`, unapplied); active learners is approximate from the rollup, labeled "about" | done in two PRs |
| Admin home course list: enrolled, active, full attendance, certificates, sessions held per course | `src/lib/course-engagement.ts` `getCourseRosterStats`, called from `admin/page.tsx` | student_tracks, students, week_progress, submissions, tutor_messages, activity_events, attendance, track_completions on every home load | Rollup for `total` and `certificates` (already in `analytics_course_daily`). `active` here is a 7-day multi-signal definition (watched, submitted, tutor, browsed), not `last_activity_at`, so it needs a new `active_7d_signals` column first or the number shifts. `fullAttendance` and `sessionsHeld` need two more columns | done (PR 2): reads `analytics_course_daily` via `readCourseListStats`; new columns `active_7d_signals`, `full_attendance`, `sessions_held` (migration `20261212020000_rollup_course_list_columns.sql`, unapplied). Falls back to live. Parity test runs the real live function and the rollup on one fixture | done |
| Engagement trends (compare to previous period): active, lessons, attended, submitted | `actions-analytics.ts` `getEngagementTrends`, `trends.ts` | student_tracks, students, week_progress, attendance, submissions, activity_events over two windows | Rollup via the daily flow rows. Decision (Fonz): UTC-day windows ending yesterday (the live path uses them too, so the two agree), and active learners shown as approximate ("about"). New nullable columns `videos_prev_day`, `active_flow_prev_day` on `analytics_daily_snapshots` (migration `20261213000000_rollup_trend_columns.sql`, unapplied). Active is the sum of each day's distinct active learners capped at enrolled learners: exact for one day, never below the true count. Reads live until every day of both windows has a row with the new columns (7d needs 14 nights of history, 90d about six months, year to date until the year has data) | done (PR 3 of this series) |
| Insights page and Analytics tab data: activation funnel, engagement table, last-7-day activity | `actions-analytics.ts` `getEngagementAnalytics`, `src/lib/insights-data.ts`, `src/lib/analytics/activity.ts`, `progress.ts` | per-learner rows (names, ids) from students, student_tracks, week_progress, attendance, submissions, reflections, survey_responses | Live, by design: lists individual learners for staff to act on, so it cannot be a count rollup. The funnel counts inside it could move later | n/a (funnel counts: todo, low value) |
| Survey Insights, CSV and PDF export | `src/lib/analytics/insights-data.ts`, `api/insights/csv`, `api/insights/pdf`, `analytics/outcomes.ts` | survey_responses, public_survey_responses, assessment_results (raw answers) | Live, by design for raw responses and exports. Pre/post outcome pairs (`outcomes.ts`) are a candidate for a survey rollup, deferred in `analytics-rollups.md` until audit fixes F1, F2 land | n/a (outcomes: todo, blocked) |
| Course tab Overview: engagement snapshot, heatmap, per-learner attendance badge | `course-engagement.ts` `getCourseEngagement`, `admin/track-view.tsx` | week_progress, attendance, submissions, tutor_messages, activity_events for one course | Live, by design: one course, per-learner and per-day detail the rollup does not hold. A course-level count strip could use `analytics_course_daily` later | n/a |
| Attendance tab and program attendance | `attendance-tab.tsx`, `program-attendance.tsx`, `api/admin/submissions/csv` | attendance, session_content, submissions per learner and session | Live, by design: roster and per-session grids, plus the submissions export | n/a |
| Locations (learner counts by ZIP, state, city) | `src/lib/admin/locations-data.ts`, `analytics-tab.tsx` | students (ZIP) | Rollup candidate (counts by place), needs a location rollup. Learner location export skill reads live too | done (state counts; migration `20261212030000_rollup_locations.sql`). City and the export skill stay live |
| Sentinel nightly brief and platform health | `src/lib/sentinel/*`, `/api/cron/sentinel`, `admin/health` | attendance, student_tracks, students, track_completions, track_overrides, session_content | Live, by design: data invariants must check the source of truth, not a copy of it | n/a |
| TA digest | `/api/cron/ta-digest` | ta_changes, students, instructor_tracks | Live, by design: an operational change log, not a metric | n/a |
| Slack agent reads (enrollments, allowlist, next session, not started, event summary and attendees, session attended or missed, learner lookup, health) | `src/lib/slack-agent/reads.ts` | student_tracks, students, week_progress, attendance, events, event_attendees, track_completions | Live, by design: person-level and "right now" lookups with names. `course_enrollments` and `event_summary` return counts only and could read rollups, but staff ask them mid-day and expect today's number | n/a |
| Learner own progress (dashboard, week page) | `src/app/dashboard/**` (non-admin) | week_progress, attendance, submissions, track_completions for one learner | Live, by design: a learner's own state | n/a |
| Nightly rollup filler | `src/app/api/cron/daily-snapshot/route.ts`, `analytics/rollup.ts` | student_tracks, students, week_progress, attendance (prev day), submissions (prev day), track_completions, alumni_enrollments | Writer. Reads sources on purpose | writer |
| Public events feed, landing signups, funder PDFs | `docs/public-events-feed.md`, `src/app/bcc/**` | events, landing_signups | Not analytics reports (content and intake). Out of scope | n/a |

Not traced to the last line: the MVP review pages (`admin/mvp/**`) and the exam admin pages. Both are person-level review queues, so they are live by design, but they were not opened for this audit.

## Order of work

1. Overview strip (done). Smallest report, but it ran the whole 12-read insights fetch on every Analytics load.
2. Admin home course list. Highest traffic (every admin home load). Add `active_7d_signals`, `full_attendance`, `sessions_held` to `analytics_course_daily` first, then read `getCourseRosterStats` from it with a parity test against the live function.
3. Engagement trends, then platform analytics. Both need cumulative and flow columns.
4. Locations, then survey outcomes once F1 and F2 land.

## Rules for each step

- Rollup changes ship as additive, idempotent, UNAPPLIED migrations named in the PR. Fonz applies them.
- The nightly filler writes the new columns, and keeps working if the migration is not yet applied (it retries without them), so the history never has a gap.
- Each reader falls back to the live query when the rollup has no row or lacks the new column, so a surface never renders empty.
- A parity test builds the live result and the rollup result from one fixture and asserts they are equal.
- Known gaps between rollup and live definitions are written in the PR, not hidden.

## Known definition notes

- The rollup counts a learner per course (staff cohorts follow `isLearnerOnCourse`). The old Overview counted an enrollment if the person was a learner on any of their courses. The two differ only for a person who is staff on one course and a learner on another, which the live data does not currently contain.
- The Overview now says when it was last computed ("Updated <date> (nightly)"). Flows are UTC days; see `analytics-rollups.md`.
