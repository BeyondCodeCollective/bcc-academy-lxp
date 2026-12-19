-- Ask LXP: every question an admin asks the assistant, so usage and the
-- questions people actually ask are visible. Service client writes and reads;
-- no policies, so a leaked anon key cannot read what staff asked.
create table if not exists admin_assistant_log (
  id uuid default gen_random_uuid() primary key,
  student_id uuid not null references students(id) on delete cascade,
  program_id uuid references programs(id) on delete set null,
  question text not null,
  tools_used text[] not null default '{}',
  answered boolean not null default true,
  model text,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_assistant_log_student_created on admin_assistant_log(student_id, created_at desc);
create index if not exists idx_admin_assistant_log_program_created on admin_assistant_log(program_id, created_at desc);
alter table admin_assistant_log enable row level security;
