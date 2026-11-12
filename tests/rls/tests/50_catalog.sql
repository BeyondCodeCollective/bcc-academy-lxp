-- Catalog audit: RLS state, empty policy sets, literal-true policies, SECURITY DEFINER functions.
begin;
do $$
declare rec record; baseline text[] := array['students','cohorts','track_features','sessions'];
begin
  for rec in select c.relname, c.relrowsecurity rls, c.relforcerowsecurity frc, (select count(*) from pg_policy p where p.polrelid=c.oid) np
             from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') order by 1 loop
    perform rlstest.check('rls_enabled:'||rec.relname, rec.rls,
      case when rec.relname = any(baseline) then 'INFERRED-BASELINE table: RLS state in production unknown' else 'relrowsecurity=false' end);
    if rec.rls and rec.np = 0 then
      perform rlstest.info('rls_on_zero_policies:'||rec.relname, 'deny-all to anon/authenticated (service key only)');
    end if;
  end loop;
  -- policies whose USING or WITH CHECK is literally true
  for rec in select p.polrelid::regclass::text tbl, p.polname, p.polcmd, p.polroles,
               pg_get_expr(p.polqual,p.polrelid) q, pg_get_expr(p.polwithcheck,p.polrelid) wc,
               (select string_agg(case when r=0 then 'PUBLIC' else r::regrole::text end, ',') from unnest(p.polroles) r) roles
             from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
             where n.nspname in ('public','storage') and p.polpermissive
               and (pg_get_expr(p.polqual,p.polrelid) = 'true' or pg_get_expr(p.polwithcheck,p.polrelid) = 'true'
                    or pg_get_expr(p.polqual,p.polrelid) = '(true)' ) order by 1,2 loop
    perform rlstest.check('policy_not_literal_true:'||rec.tbl||':'||rec.polname,
      false, format('cmd=%s roles=%s using=%s check=%s', rec.polcmd, rec.roles, coalesce(rec.q,'-'), coalesce(rec.wc,'-')));
  end loop;
  -- SECURITY DEFINER functions in public
  for rec in select p.oid, p.proname, p.proconfig, pg_get_function_identity_arguments(p.oid) args,
               has_function_privilege('anon', p.oid, 'execute') anon_x, has_function_privilege('authenticated', p.oid, 'execute') auth_x
             from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef order by 2 loop
    perform rlstest.check('definer_sets_search_path:'||rec.proname||'('||rec.args||')',
      exists (select 1 from unnest(coalesce(rec.proconfig,'{}')) c where c like 'search_path=%'), 'proconfig='||coalesce(rec.proconfig::text,'none'));
    perform rlstest.check('definer_not_executable_by_anon:'||rec.proname||'('||rec.args||')', not rec.anon_x, 'anon_exec='||rec.anon_x||' authenticated_exec='||rec.auth_x);
    perform rlstest.info('definer_authenticated_exec:'||rec.proname||'('||rec.args||')', rec.auth_x::text);
  end loop;
end $$;
rollback;
