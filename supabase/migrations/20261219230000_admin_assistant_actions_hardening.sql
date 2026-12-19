-- Ask LXP actions hardening. Additive only.
-- first_confirmed_at: server-side first click of a two-step confirm.
-- partial_failures: per-id failures from a bulk run, shown on the card.
-- after_hash: state right after a change, so Undo can refuse if it moved since.
alter table admin_assistant_actions
  add column if not exists first_confirmed_at timestamptz,
  add column if not exists partial_failures jsonb,
  add column if not exists after_hash text;
