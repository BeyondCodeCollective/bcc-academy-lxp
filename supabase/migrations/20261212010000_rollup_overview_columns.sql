-- Rollup columns for the admin Analytics Overview strip (goal #1428, analytics lane).
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.
-- Until applied and the nightly cron has run once, the Overview reads live.
alter table public.analytics_daily_snapshots
  add column if not exists alumni_total integer not null default 0,
  add column if not exists enrolled_by_phase jsonb not null default '{}'::jsonb;
