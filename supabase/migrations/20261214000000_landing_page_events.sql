-- One event, one page: a landing page links to existing events instead of
-- hosting its own register form. Additive only (new table, no drops or
-- renames); landing_pages.event_slug stays in place as a read fallback.
-- Idempotent; safe to re-run. Applied to prod by Fonz, not by the PR.

create table if not exists public.landing_page_events (
  landing_page_id uuid not null references public.landing_pages(id) on delete cascade,
  event_id        uuid not null references public.events(id) on delete cascade,
  position        integer not null default 0,
  created_at      timestamptz not null default now(),
  primary key (landing_page_id, event_id)
);

create index if not exists idx_landing_page_events_event on public.landing_page_events(event_id);

-- Service role only, like the other admin-managed link tables.
alter table public.landing_page_events enable row level security;

-- Map the old single event link onto the new table (same program only).
insert into public.landing_page_events (landing_page_id, event_id)
select lp.id, e.id
from public.landing_pages lp
join public.events e on e.slug = lp.event_slug and e.program_id = lp.program_id
where lp.event_slug is not null
on conflict do nothing;
