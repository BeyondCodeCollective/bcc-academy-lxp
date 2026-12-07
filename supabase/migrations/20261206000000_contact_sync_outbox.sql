-- Contact sync outbox (#1423). Signups, admin adds, surveys and applications
-- enqueue a row here; /api/cron/contact-sync delivers it to each destination
-- (Mailchimp today, a CRM later) with retries and a dead-letter status.
-- Safe to apply before the code ships: nothing reads or writes it until then,
-- and the code falls back to direct delivery while the table is missing.
create table if not exists contact_sync_outbox (
  id uuid primary key default gen_random_uuid(),
  destination text not null,
  contact_key text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'dead')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One row per contact and destination: enqueueing again updates it.
  unique (destination, contact_key)
);

create index if not exists contact_sync_outbox_due_idx
  on contact_sync_outbox (next_attempt_at)
  where status = 'pending';

-- Service role only: RLS on with no policies denies anon and authenticated.
alter table contact_sync_outbox enable row level security;
