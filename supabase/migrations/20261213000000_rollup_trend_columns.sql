-- Rollup columns for the admin engagement trends strip (goal #1428, analytics lane).
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.
-- Nullable on purpose: a null marks a day written before these columns existed, so
-- the reader can tell a missing day from a day with zero activity and read live.
-- Until applied and the nightly cron has filled every day of both windows, trends read live.
alter table public.analytics_daily_snapshots
  add column if not exists videos_prev_day integer,
  add column if not exists active_flow_prev_day integer;
