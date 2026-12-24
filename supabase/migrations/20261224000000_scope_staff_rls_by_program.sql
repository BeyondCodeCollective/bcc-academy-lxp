-- Scope staff RLS policies by program, and remove the learner insert on attendance.
-- Replaces policies (not purely additive). Rollback SQL is in the PR description.
--
-- The app reads and writes these tables with the service key (which skips RLS), so these
-- policies only govern direct PostgREST calls made with a user's own login.

-- True when the caller holds one of p_roles in p_program: super_admin anywhere, their home
-- program at their home role, or a staff_program_access grant. A grant limited to one course
-- counts only when p_track is that course.
create or replace function public.current_user_staffs_program(
  p_program uuid,
  p_roles text[],
  p_track text default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.students s
    where s.id = auth.uid()
      and (
        s.role = 'super_admin'
        or (s.role = any (p_roles) and s.program_id = p_program)
        or exists (
          select 1 from public.staff_program_access g
          where g.student_id = s.id
            and g.program_id = p_program
            and g.role = any (p_roles)
            and (g.track_slug is null or g.track_slug = p_track)
        )
      )
  );
$$;

revoke all on function public.current_user_staffs_program(uuid, text[], text) from public, anon;
grant execute on function public.current_user_staffs_program(uuid, text[], text) to authenticated, service_role;

-- students: own row, or staff of that person's program.
drop policy if exists "Read own row or staff" on public.students;
create policy "Read own row or staff" on public.students
  for select to authenticated
  using (
    id = (select auth.uid())
    or public.current_user_staffs_program(program_id, array['instructor', 'admin'])
  );

-- attendance: learners keep read of their own rows and can no longer insert.
drop policy if exists "Students can check in" on public.attendance;
drop policy if exists "Students check in own program" on public.attendance;
drop policy if exists "Admins full access" on public.attendance;
drop policy if exists "Privileged roles full access" on public.attendance;
create policy "Privileged roles full access" on public.attendance
  for all to authenticated
  using (public.current_user_staffs_program(program_id, array['instructor', 'admin'], track))
  with check (public.current_user_staffs_program(program_id, array['instructor', 'admin'], track));

drop policy if exists "Admins manage instructor tracks" on public.instructor_tracks;
create policy "Admins manage instructor tracks" on public.instructor_tracks
  for all to authenticated
  using (public.current_user_staffs_program(program_id, array['admin'], track_slug))
  with check (public.current_user_staffs_program(program_id, array['admin'], track_slug));

drop policy if exists "Admins can manage completions" on public.track_completions;
create policy "Admins can manage completions" on public.track_completions
  for all to authenticated
  using (public.current_user_staffs_program(program_id, array['admin'], track_slug))
  with check (public.current_user_staffs_program(program_id, array['admin'], track_slug));

drop policy if exists "Admins and instructors can manage announcements" on public.announcements;
create policy "Admins and instructors can manage announcements" on public.announcements
  for all to authenticated
  using (public.current_user_staffs_program(program_id, array['instructor', 'admin'], track_slug))
  with check (public.current_user_staffs_program(program_id, array['instructor', 'admin'], track_slug));

drop policy if exists "alumni_enrollments_admin_read" on public.alumni_enrollments;
create policy "alumni_enrollments_admin_read" on public.alumni_enrollments
  for select to authenticated
  using (public.current_user_staffs_program(program_id, array['instructor', 'admin'], track_slug));

-- code_along_submissions has no program column, so only super_admin keeps direct access.
drop policy if exists "code_along_submissions admin select" on public.code_along_submissions;
create policy "code_along_submissions admin select" on public.code_along_submissions
  for select to authenticated
  using (exists (select 1 from public.students s where s.id = (select auth.uid()) and s.role = 'super_admin'));

drop policy if exists "code_along_submissions admin update" on public.code_along_submissions;
create policy "code_along_submissions admin update" on public.code_along_submissions
  for update to authenticated
  using (exists (select 1 from public.students s where s.id = (select auth.uid()) and s.role = 'super_admin'))
  with check (exists (select 1 from public.students s where s.id = (select auth.uid()) and s.role = 'super_admin'));
