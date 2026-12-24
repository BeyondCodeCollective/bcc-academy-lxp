-- "Admins can update students" was created by hand in production: any admin could update any
-- student, in any program, with no WITH CHECK. Recreate it scoped by program.
-- Replaces a policy (not purely additive). Rollback SQL is in the PR description.
--
-- current_user_staffs_program(null, '{}') is true only for super_admin. The role condition stops a
-- program admin from making anyone super_admin, or editing someone who already is.
drop policy if exists "Admins can update students" on public.students;
create policy "Admins can update students" on public.students
  for update to authenticated
  using (
    public.current_user_staffs_program(program_id, array['admin'])
    and (role is distinct from 'super_admin' or public.current_user_staffs_program(null, array[]::text[]))
  )
  with check (
    public.current_user_staffs_program(program_id, array['admin'])
    and (role is distinct from 'super_admin' or public.current_user_staffs_program(null, array[]::text[]))
  );
