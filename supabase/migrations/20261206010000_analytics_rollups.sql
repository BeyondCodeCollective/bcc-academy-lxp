-- Analytics rollups (issue #1430, goal #1428). Aggregates only: no learner ids,
-- names or emails. See docs/analytics-rollups.md for grain, keys and fill rules.
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.

-- Program grain: extend the existing nightly snapshot table.
alter table public.analytics_daily_snapshots
  add column if not exists checkins_1d integer not null default 0,
  add column if not exists submissions_1d integer not null default 0,
  add column if not exists completions_total integer not null default 0;

-- Course grain: one row per (day, program, course).
create table if not exists public.analytics_course_daily (
  snapshot_date date not null,
  program_id uuid not null references public.programs(id),
  track_slug text not null,
  enrolled integer not null default 0,
  active_1d integer not null default 0,
  active_7d integer not null default 0,
  checkins_1d integer not null default 0,
  submissions_1d integer not null default 0,
  completions_total integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (snapshot_date, program_id, track_slug)
);

create index if not exists analytics_course_daily_course_date_idx
  on public.analytics_course_daily (program_id, track_slug, snapshot_date);

-- Staff read, service write. The service role bypasses RLS, so no write policy
-- exists: anon and authenticated clients cannot insert, update or delete.
alter table public.analytics_course_daily enable row level security;

drop policy if exists "Staff read course rollups" on public.analytics_course_daily;
create policy "Staff read course rollups"
  on public.analytics_course_daily
  for select
  to authenticated
  using (public.current_user_is_staff());

drop policy if exists "Staff read program rollups" on public.analytics_daily_snapshots;
create policy "Staff read program rollups"
  on public.analytics_daily_snapshots
  for select
  to authenticated
  using (public.current_user_is_staff());
