-- Failure visibility: one row per cron run, one row per email bounce or complaint.
-- Additive and idempotent. NOT applied to prod yet: apply before relying on the
-- Slack health check. Until then both writers fail soft and log only.
create table if not exists public.cron_runs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  message text
);
create index if not exists cron_runs_started_idx on public.cron_runs (started_at desc);
create index if not exists cron_runs_name_idx on public.cron_runs (name, started_at desc);
alter table public.cron_runs enable row level security;

create table if not exists public.email_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  type text not null,
  email text,
  subject text,
  reason text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists email_events_occurred_idx on public.email_events (occurred_at desc);
alter table public.email_events enable row level security;
-- No policies on purpose: only the service role reads or writes these.
