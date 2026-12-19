-- Contact sync queue v2 (#1422, design section 3 of docs/design/contacts-hub.md).
-- Additive: new columns, one new status value, one partial index. Nothing is
-- dropped, so the legacy one-row-per-contact rows and their upsert keep working.
-- Event rows are the ones with contact_id set. They carry an id and an event type,
-- never a copy of the contact: the worker loads the current contact at delivery.
-- Requires 20261206000000_contact_sync_outbox.sql. Service role only (RLS already on).

alter table contact_sync_outbox
  add column if not exists contact_id uuid references contacts(id) on delete cascade,
  add column if not exists event_type text
    check (event_type in ('contact.upserted', 'contact.unsubscribed', 'contact.deleted')),
  add column if not exists idempotency_key text,
  add column if not exists dead_at timestamptz,
  add column if not exists delivered_at timestamptz;

-- A newer unsubscribe supersedes a pending upsert for the same contact.
alter table contact_sync_outbox drop constraint if exists contact_sync_outbox_status_check;
alter table contact_sync_outbox
  add constraint contact_sync_outbox_status_check
  check (status in ('pending', 'done', 'dead', 'cancelled'));

-- Same event twice is a no-op. Event rows use contact_key = idempotency_key, so the
-- existing unique (destination, contact_key) cannot collide with a legacy row.
create unique index if not exists contact_sync_outbox_idem_idx
  on contact_sync_outbox (destination, idempotency_key) where idempotency_key is not null;

create index if not exists contact_sync_outbox_contact_idx
  on contact_sync_outbox (contact_id) where contact_id is not null;
