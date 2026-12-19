-- Ask LXP actions: every change the assistant proposes. The model only ever
-- creates a row here (status "proposed"). Nothing runs until staff click
-- Confirm on the card, and the confirm call carries only this row's id, so the
-- payload cannot be altered between the card and the click. Rows also hold the
-- audit trail (who, when, before, after) and the recipe for Undo.
-- Service client only: RLS on with no policies, so a leaked anon key reads nothing.
create table if not exists admin_assistant_actions (
  id uuid default gen_random_uuid() primary key,
  actor_id uuid not null references students(id) on delete cascade,
  program_id uuid references programs(id) on delete set null,
  kind text not null,
  status text not null default 'proposed'
    check (status in ('proposed', 'running', 'executed', 'failed', 'undone', 'cancelled', 'expired')),
  title text not null,
  target jsonb not null default '{}'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  card jsonb not null default '[]'::jsonb,
  row_count integer not null default 0,
  needs_second_confirm boolean not null default false,
  before_hash text,
  before jsonb,
  after jsonb,
  undo jsonb,
  summary text,
  error text,
  undo_of uuid references admin_assistant_actions(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  executed_at timestamptz,
  undone_at timestamptz
);
create index if not exists idx_admin_assistant_actions_actor_created on admin_assistant_actions(actor_id, created_at desc);
create index if not exists idx_admin_assistant_actions_program_created on admin_assistant_actions(program_id, created_at desc);
alter table admin_assistant_actions enable row level security;
