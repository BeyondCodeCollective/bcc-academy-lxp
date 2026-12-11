-- Waitlist-only events (e.g. Field Ready, start date to be confirmed).
-- The existing model already waitlists everyone when capacity = 0 and
-- waitlist_enabled = true; the only gap is that starts_at is NOT NULL. This
-- adds a flag so such an event can carry a placeholder starts_at and be shown
-- as "Date to be announced". Additive and idempotent; NOT applied to prod yet.
alter table events add column if not exists date_tbc boolean not null default false;
