-- Analytics lane (#1428): daily flows and the signup curve for the master-only
-- Platform Analytics page (trends vs previous period, signups by month).
-- Aggregates only: no learner ids, names or emails. Platform-wide, learners
-- attributed through students (role student, not test, not staff).
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.
-- Row level security is on with no policy: the page is master-only and reads with
-- the service role, which bypasses RLS. Anon and authenticated clients get nothing.

-- One row per UTC day the counts describe (flow_date), not the day it was written.
create table if not exists public.analytics_platform_flow_daily (
  flow_date date primary key,
  learners integer not null default 0,
  active integer not null default 0,
  lessons integer not null default 0,
  attended integer not null default 0,
  submitted integer not null default 0,
  enrollments integer not null default 0,
  certificates integer not null default 0,
  created_at timestamptz not null default now()
);

-- The newest snapshot_date holds the current curve; older dates are kept as history.
create table if not exists public.analytics_signups_monthly (
  snapshot_date date not null,
  month text not null,
  learners integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (snapshot_date, month)
);

alter table public.analytics_platform_flow_daily enable row level security;
alter table public.analytics_signups_monthly enable row level security;
