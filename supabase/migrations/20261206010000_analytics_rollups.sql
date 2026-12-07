-- Analytics rollups (issue #1430, goal #1428). Aggregates only: no learner ids,
-- names or emails. See docs/analytics-rollups.md for grain, keys and fill rules.
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.

-- Program grain: extend the existing nightly snapshot table.
alter table public.analytics_daily_snapshots
  add column if not exists checkins_prev_day integer not null default 0,
  add column if not exists submissions_prev_day integer not null default 0,
  add column if not exists completions_total integer not null default 0;

-- Course grain: one row per (day, program, course).
create table if not exists public.analytics_course_daily (
  snapshot_date date not null,
  program_id uuid not null references public.programs(id),
  track_slug text not null,
  enrolled integer not null default 0,
  active_1d integer not null default 0,
  active_7d integer not null default 0,
  checkins_prev_day integer not null default 0,
  submissions_prev_day integer not null default 0,
  completions_total integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (snapshot_date, program_id, track_slug)
);

create index if not exists analytics_course_daily_course_date_idx
  on public.analytics_course_daily (program_id, track_slug, snapshot_date);

-- Who may read a rollup row (program-wide when p_track is null, else one course).
-- Same tiers as the app (docs/access-control.md); master is an email-gated
-- super_admin, so it is covered by the super_admin clause.
--  - super_admin: every program
--  - admin: their home program (students.program_id) or a whole-program grant
--  - instructor: a program where they hold instructor_tracks (that course for
--    course rows)
--  - staff_program_access grants: whole-program grants read the program and all
--    its courses; a track grant reads only that course
-- SECURITY DEFINER so the lookups are not themselves filtered by RLS (same
-- pattern as current_user_is_staff()).
create or replace function public.current_user_can_read_rollup(p_program uuid, p_track text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.students s
    where s.id = auth.uid()
      and (
        s.role = 'super_admin'
        or (s.role = 'admin' and s.program_id = p_program)
        or (s.role = 'instructor' and exists (
          select 1 from public.instructor_tracks it
          where it.student_id = s.id
            and it.program_id = p_program
            and (p_track is null or it.track_slug = p_track)
        ))
        or exists (
          select 1 from public.staff_program_access g
          where g.student_id = s.id
            and g.program_id = p_program
            and (g.track_slug is null or g.track_slug = p_track)
        )
      )
  );
$$;

revoke all on function public.current_user_can_read_rollup(uuid, text) from public;
grant execute on function public.current_user_can_read_rollup(uuid, text) to authenticated;

-- Staff read (scoped above), service write. The service role bypasses RLS, so
-- no write policy exists: anon and authenticated clients cannot change rows.
alter table public.analytics_course_daily enable row level security;

drop policy if exists "Staff read course rollups" on public.analytics_course_daily;
create policy "Staff read course rollups"
  on public.analytics_course_daily
  for select
  to authenticated
  using (public.current_user_can_read_rollup(program_id, track_slug));

drop policy if exists "Staff read program rollups" on public.analytics_daily_snapshots;
create policy "Staff read program rollups"
  on public.analytics_daily_snapshots
  for select
  to authenticated
  using (public.current_user_can_read_rollup(program_id, null));
