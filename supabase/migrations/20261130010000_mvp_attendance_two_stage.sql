-- Apply through the normal reviewed migration process; no automatic owner grants.
begin;
create table public.mvp_attendance_review_owners (
  program_id uuid not null references public.programs(id),
  student_id uuid not null references public.students(id),
  primary key (program_id, student_id)
);
alter table public.mvp_attendance_review_owners enable row level security;
revoke all on public.mvp_attendance_review_owners from anon, authenticated, service_role;
grant select on public.mvp_attendance_review_owners to service_role;

create table public.mvp_attendance_review_submissions (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id),
  student_id uuid not null references public.students(id),
  track_slug text not null,
  week_number integer not null check (week_number >= 0),
  session_number integer not null check (session_number between 1 and 3),
  decision jsonb not null,
  submitted_by uuid not null references public.students(id),
  submitted_at timestamptz not null default clock_timestamp(),
  finalized_review_id uuid unique references public.mvp_attendance_reviews(id)
);
create index on public.mvp_attendance_review_submissions
  (program_id, student_id, track_slug, week_number, session_number, id);
alter table public.mvp_attendance_review_submissions enable row level security;
revoke all on public.mvp_attendance_review_submissions from anon, authenticated, service_role;
grant select on public.mvp_attendance_review_submissions to service_role;

-- The original single-stage writer becomes private to the approval transaction.
revoke execute on function public.finalize_mvp_attendance_review(jsonb, uuid) from service_role;

create function public.submit_mvp_attendance_review(p_decision jsonb, p_actor uuid)
returns public.mvp_attendance_review_submissions
language plpgsql security definer set search_path = '' as $$
declare
  saved public.mvp_attendance_review_submissions;
  latest integer;
  target_program uuid := (p_decision->>'programId')::uuid;
  target_student uuid := (p_decision->>'learnerId')::uuid;
  target_track text := p_decision->>'courseSlug';
  target_week integer := (p_decision->>'weekNumber')::integer;
  target_session integer := (p_decision->>'sessionNumber')::integer;
begin
  -- Server reauthorizes scope, eligibility evidence and delivery before calling.
  if p_actor is null or coalesce((p_decision->>'expectedRevision')::integer, -1) < 0
    or length(btrim(coalesce(p_decision->>'reason',''))) not between 1 and 2000
    or p_decision->>'eligibility' not in ('eligible','not_eligible','unknown')
    or p_decision->>'outcome' not in ('present','absent','excused','unknown') then
    raise exception 'Invalid submission';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    pg_catalog.jsonb_build_array(target_program,target_student,target_track,target_week,target_session)::text,0));
  select coalesce(max(revision),0) into latest from public.mvp_attendance_reviews
    where program_id=target_program and student_id=target_student and track_slug=target_track
      and week_number=target_week and session_number=target_session;
  if latest <> (p_decision->>'expectedRevision')::integer then
    raise exception using errcode='40001', message='Review changed';
  end if;
  -- Retrying an identical request cannot create duplicate pending evidence.
  select * into saved from public.mvp_attendance_review_submissions
    where submitted_by=p_actor and decision=p_decision and finalized_review_id is null limit 1;
  if found then return saved; end if;
  insert into public.mvp_attendance_review_submissions
    (program_id,student_id,track_slug,week_number,session_number,decision,submitted_by)
    values(target_program,target_student,target_track,target_week,target_session,p_decision,p_actor)
    returning * into saved;
  return saved;
end; $$;

create function public.approve_mvp_attendance_review(p_submission uuid, p_actor uuid, p_held_at timestamptz)
returns public.mvp_attendance_reviews
language plpgsql security definer set search_path = '' as $$
declare
  submission public.mvp_attendance_review_submissions;
  saved public.mvp_attendance_reviews;
begin
  select * into submission from public.mvp_attendance_review_submissions where id=p_submission for update;
  if not found then raise exception 'Submission unavailable'; end if;
  -- Lock the assignment so revocation cannot race approval.
  perform 1 from public.mvp_attendance_review_owners
    where program_id=submission.program_id and student_id=p_actor for share;
  if not found or p_actor=submission.submitted_by then raise exception 'Independent program-owner sign-off required'; end if;
  if submission.finalized_review_id is not null then
    raise exception using errcode='40001', message='Already finalized';
  end if;
  -- Existing writer locks the session, checks the revision and positive check-ins,
  -- and appends the linked correction. Approval and submission update are atomic.
  select * into saved from public.finalize_mvp_attendance_review(
    submission.decision || pg_catalog.jsonb_build_object('heldAt',p_held_at),p_actor);
  update public.mvp_attendance_review_submissions set finalized_review_id=saved.id where id=p_submission;
  return saved;
end; $$;
revoke all on function public.submit_mvp_attendance_review(jsonb,uuid) from public,anon,authenticated;
revoke all on function public.approve_mvp_attendance_review(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.submit_mvp_attendance_review(jsonb,uuid) to service_role;
grant execute on function public.approve_mvp_attendance_review(uuid,uuid,timestamptz) to service_role;
commit;
