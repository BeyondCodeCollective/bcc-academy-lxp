-- anon (no JWT) must see nothing and write nothing in any public table.
begin;
do $$
declare t text; n bigint; r text; rec record;
begin
  perform rlstest.as_anon();
  for rec in select c.relname from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') order by 1 loop
    t := rec.relname;
    n := rlstest.cnt(format('select 1 from public.%I', t));
    perform rlstest.check('anon_select:'||t, n <= 0, case when n<0 then 'denied' else n||' rows visible' end);
    r := rlstest.try(format('insert into public.%I default values', t));
    perform rlstest.check('anon_insert:'||t, r like 'e:42501' , 'result '||r||' (e:42501 = denied by RLS/privilege; anything else means RLS let the row through to constraint checks or it was inserted)'||case when t = any(array['cohorts','track_features','sessions']) then '  [INFERRED-BASELINE table, RLS state in prod unknown]' else '' end);
  end loop;
  -- seeded rows exist, so a zero above is RLS, not an empty table
  perform rlstest.as_super();
  perform rlstest.check('seed_present', (select count(*) from public.students) = 6, (select count(*) from public.students)||' students');
end $$;
rollback;
