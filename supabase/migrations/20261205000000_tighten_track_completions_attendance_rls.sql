-- #1450 (part of #1415): close two blanket-read RLS exposures the RLS suite flags.
-- Applied to prod by Fonz, not by CI. All app reads of both tables use the service client
-- (RLS-exempt) except the staff attendance routes, which the staff policy below still covers.

-- 1) track_completions: "Anyone can view certificates by ID" was USING (true), so anyone could
--    list every completion. Drop it, give learners their own rows back, and serve public
--    certificate links through a lookup by certificate ID.
drop policy if exists "Anyone can view certificates by ID" on public.track_completions;

drop policy if exists "Students can view own completions" on public.track_completions;
create policy "Students can view own completions" on public.track_completions
  for select to authenticated
  using (student_id = (select auth.uid()));

create or replace function public.get_certificate_by_id(p_certificate_id uuid)
returns table (
  certificate_id uuid,
  track_slug text,
  program_id uuid,
  completed_at timestamptz,
  first_name text,
  last_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select tc.certificate_id, tc.track_slug, tc.program_id, tc.completed_at, s.first_name, s.last_name
  from public.track_completions tc
  join public.students s on s.id = tc.student_id
  where tc.certificate_id = p_certificate_id
$$;

revoke all on function public.get_certificate_by_id(uuid) from public;
grant execute on function public.get_certificate_by_id(uuid) to anon, authenticated, service_role;

-- 2) attendance: no learner feature reads program-wide attendance through the user client
--    (dashboard reads use the service client scoped to the learner). Limit learners to their own
--    rows. Staff keep access through "Privileged roles full access"; check-in insert is unchanged.
drop policy if exists "Students read own program attendance" on public.attendance;
drop policy if exists "Students read own attendance" on public.attendance;
create policy "Students read own attendance" on public.attendance
  for select to authenticated
  using (student_id = (select auth.uid()));
