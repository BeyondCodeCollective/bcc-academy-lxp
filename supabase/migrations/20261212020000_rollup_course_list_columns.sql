-- Rollup columns for the admin home course list (goal #1428, analytics lane).
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.
-- Until applied and the nightly cron has run once, the course list reads live.
alter table public.analytics_course_daily
  add column if not exists active_7d_signals integer not null default 0,
  add column if not exists full_attendance integer,
  add column if not exists sessions_held integer not null default 0;
