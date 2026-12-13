-- Analytics lane (#1428): platform analytics totals, per-program and per-course rows
-- for the master-only Platform Analytics page. Aggregates only: no learner ids,
-- names or emails. Attribution is the learner's own program (students.program_id),
-- the rule that page has always used, so these rows are not the enrollment-based
-- analytics_daily_snapshots rows.
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.
-- Row level security is on with no policy: the page is master-only and reads with
-- the service role, which bypasses RLS. Anon and authenticated clients get nothing.

create table if not exists public.analytics_platform_daily (
  snapshot_date date primary key,
  programs integer not null default 0,
  courses integer not null default 0,
  learners integer not null default 0,
  enrollments integer not null default 0,
  engaged_learners integer not null default 0,
  certificates integer not null default 0,
  lessons_watched integer not null default 0,
  sessions_attended integer not null default 0,
  submissions integer not null default 0,
  reflections integer not null default 0,
  surveys_completed integer not null default 0,
  tutor_messages integer not null default 0,
  activity_events integer not null default 0,
  invited_emails integer not null default 0,
  landing_signups integer not null default 0,
  staff_accounts integer not null default 0,
  admin_accounts integer not null default 0,
  active_last_7 integer not null default 0,
  active_last_30 integer not null default 0,
  new_learners_30 integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.analytics_platform_program_daily (
  snapshot_date date not null,
  program_id uuid not null references public.programs(id),
  courses integer not null default 0,
  learners integer not null default 0,
  enrollments integer not null default 0,
  engaged integer not null default 0,
  active_30 integer not null default 0,
  lessons integer not null default 0,
  attended integer not null default 0,
  submitted integer not null default 0,
  certificates integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (snapshot_date, program_id)
);

create table if not exists public.analytics_platform_course_daily (
  snapshot_date date not null,
  track_slug text not null,
  enrollments integer not null default 0,
  engaged integer not null default 0,
  certificates integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (snapshot_date, track_slug)
);

alter table public.analytics_platform_daily enable row level security;
alter table public.analytics_platform_program_daily enable row level security;
alter table public.analytics_platform_course_daily enable row level security;
