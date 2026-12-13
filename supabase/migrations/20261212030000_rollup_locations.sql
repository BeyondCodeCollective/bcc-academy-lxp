-- Analytics lane (#1428): participant locations rollup for the admin Locations map.
-- One row per (day, program, state); state '' holds participants with no usable ZIP,
-- so totals still reconcile. Aggregates only: no ZIPs, ids, names or emails.
-- Additive and idempotent. NOT applied by the author: Fonz applies prod migrations.

create table if not exists public.analytics_location_daily (
  snapshot_date date not null,
  program_id uuid not null references public.programs(id),
  state text not null default '',
  learners integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (snapshot_date, program_id, state)
);

alter table public.analytics_location_daily enable row level security;

drop policy if exists "Staff read location rollups" on public.analytics_location_daily;
create policy "Staff read location rollups"
  on public.analytics_location_daily
  for select
  to authenticated
  using (public.current_user_can_read_rollup(program_id, null));
