-- Reporting policy per course (issue #1540). Additive only: one new table, its
-- indexes, policies and one helper function. No existing table or row changes.
--
-- One row per VERSION, keyed (program_id, track_slug). States:
--   draft      saved freely with partial fields
--   submitted  complete enough to review, waiting on an approver
--   approved   the only state the MVP dashboard reads (one per course)
--   superseded a previously approved version replaced by a newer approval
-- Editing an approved policy creates a new draft row; the approved row keeps
-- feeding the dashboard until the new version is approved.

create table if not exists course_reporting_policies (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references programs(id) on delete cascade,
  track_slug text not null,
  version integer not null check (version >= 1),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'superseded')),
  -- How the values got here. AI pre-fill always lands as a draft.
  source text not null default 'manual' check (source in ('manual', 'ai_prefill')),

  course_type text check (course_type in ('cohort', 'self_paced', 'single_event')),
  schedule text,
  time_zone text,
  requirement_mode text check (requirement_mode in ('attendance_only', 'attendance_and_work')),
  -- null = requirements unconfirmed; [] = confirmed no required work.
  -- Elements: { id, label, weekNumber, dueAt } with dueAt a UTC instant.
  required_assignments jsonb check (required_assignments is null or jsonb_typeof(required_assignments) = 'array'),
  attendance_threshold numeric check (attendance_threshold is null or (attendance_threshold > 0 and attendance_threshold <= 100)),
  submission_grace_days integer check (submission_grace_days is null or submission_grace_days = 14),

  approver_name text,
  approved_by uuid references students(id) on delete set null,
  approved_at timestamptz,
  brief_url text,

  created_by uuid references students(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (program_id, track_slug, version),

  -- An approved (or later superseded) version must be complete: the database
  -- refuses it even if an application path forgets to validate.
  constraint approved_policy_is_complete check (
    status not in ('approved', 'superseded') or (
      course_type is not null
      and nullif(btrim(schedule), '') is not null
      and nullif(btrim(time_zone), '') is not null
      and nullif(btrim(approver_name), '') is not null
      and nullif(btrim(brief_url), '') is not null
      and approved_by is not null
      and approved_at is not null
      and (
        course_type = 'single_event'
        or (
          requirement_mode is not null
          and required_assignments is not null
          and attendance_threshold is not null
          and submission_grace_days is not null
        )
      )
    )
  )
);

-- At most one approved version and one open (draft or submitted) version per course.
create unique index if not exists course_reporting_policies_one_approved
  on course_reporting_policies (program_id, track_slug) where status = 'approved';
create unique index if not exists course_reporting_policies_one_open
  on course_reporting_policies (program_id, track_slug) where status in ('draft', 'submitted');
create index if not exists course_reporting_policies_program_status
  on course_reporting_policies (program_id, status);

alter table course_reporting_policies enable row level security;

-- Approvers are program admins (own program) and super admins. Instructors and
-- students have no policy at all. The app writes through the service role after
-- its own checks; these policies cover every other client.
drop policy if exists "Approvers can read reporting policies" on course_reporting_policies;
create policy "Approvers can read reporting policies"
  on course_reporting_policies for select
  using (exists (
    select 1 from students s
    where s.id = auth.uid()
      and (s.role = 'super_admin' or (s.role = 'admin' and s.program_id = course_reporting_policies.program_id))
  ));

drop policy if exists "Approvers can insert reporting policies" on course_reporting_policies;
create policy "Approvers can insert reporting policies"
  on course_reporting_policies for insert
  with check (exists (
    select 1 from students s
    where s.id = auth.uid()
      and (s.role = 'super_admin' or (s.role = 'admin' and s.program_id = course_reporting_policies.program_id))
  ));

drop policy if exists "Approvers can update reporting policies" on course_reporting_policies;
create policy "Approvers can update reporting policies"
  on course_reporting_policies for update
  using (exists (
    select 1 from students s
    where s.id = auth.uid()
      and (s.role = 'super_admin' or (s.role = 'admin' and s.program_id = course_reporting_policies.program_id))
  ))
  with check (exists (
    select 1 from students s
    where s.id = auth.uid()
      and (s.role = 'super_admin' or (s.role = 'admin' and s.program_id = course_reporting_policies.program_id))
  ));
-- No delete policy: versions are an audit trail.

-- Atomic approval: supersede the live version and approve the new one in one
-- transaction, so a course is never left with two approved rows or none.
create or replace function approve_course_reporting_policy(p_policy_id uuid, p_approved_by uuid)
returns void
language plpgsql
security invoker
as $$
declare
  target course_reporting_policies%rowtype;
begin
  select * into target from course_reporting_policies where id = p_policy_id for update;
  if not found then raise exception 'policy not found'; end if;
  if target.status not in ('draft', 'submitted') then
    raise exception 'only a draft or submitted policy can be approved';
  end if;

  update course_reporting_policies
     set status = 'superseded', updated_at = now()
   where program_id = target.program_id
     and track_slug = target.track_slug
     and status = 'approved';

  update course_reporting_policies
     set status = 'approved', approved_by = p_approved_by, approved_at = now(), updated_at = now()
   where id = p_policy_id;
end;
$$;

revoke all on function approve_course_reporting_policy(uuid, uuid) from public, anon, authenticated;
grant execute on function approve_course_reporting_policy(uuid, uuid) to service_role;
