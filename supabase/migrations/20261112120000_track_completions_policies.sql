-- track_completions: replace the blanket read policy with an own-row one.
--
-- Every app read of this table (certificate page, PDF route, dashboards,
-- analytics) goes through the service client, which is RLS-exempt, so no app
-- path depends on the policy being dropped. The own-row policy restores the
-- one removed in rls_consolidate_permissive_policies.sql, which had relied on
-- the blanket policy covering it.

drop policy if exists "Anyone can view certificates by ID" on public.track_completions;

drop policy if exists "Students can view own completions" on public.track_completions;
create policy "Students can view own completions"
  on public.track_completions for select
  to authenticated
  using (student_id = (select auth.uid()));
