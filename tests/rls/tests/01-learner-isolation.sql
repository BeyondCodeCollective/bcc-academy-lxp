-- Learner data isolation. Runs as anon and as seeded learner S1 (program A).
-- Rules asserted: anon reads no learner rows; a learner never sees another learner's rows,
-- in the same program (S2) or another program (S3). Own-row visibility is reported as INFO only,
-- because some tables are legitimately staff-written and empty for the seed.
--
-- Any exposure fails.
begin;
do $$
declare r record; who text; n bigint;
begin
  -- anonymous visitors
  perform rlstest.as_anon();
  for r in select tbl from rlstest.learner order by tbl loop
    foreach who in array array['S1','S2','S3'] loop
      n := rlstest.seen(r.tbl, who);
      perform rlstest.check('anon sees no ' || who || ' rows in ' || r.tbl, n <= 0, 'visible=' || n);
    end loop;
  end loop;
  perform rlstest.as_super();

  -- learner S1 against S2 (same program) and S3 (other program)
  perform rlstest.as_user('11111111-0000-0000-0000-000000000001', 's1@example.test');
  for r in select tbl from rlstest.learner order by tbl loop
    foreach who in array array['S2','S3'] loop
      n := rlstest.seen(r.tbl, who);
      perform rlstest.check('S1 cannot see ' || who || ' rows in ' || r.tbl, n <= 0, 'visible=' || n);
    end loop;
    perform rlstest.info('S1 own rows in ' || r.tbl, 'visible=' || rlstest.seen(r.tbl, 'S1'));
  end loop;
  perform rlstest.as_super();
end $$;
-- public certificate links keep working through the lookup function, one certificate at a time
do $$
declare cid uuid; n bigint;
begin
  select certificate_id into cid from track_completions limit 1;
  perform rlstest.as_anon();
  select count(*) into n from public.get_certificate_by_id(cid);
  perform rlstest.check('anon can look up one certificate by ID', n = 1, 'rows=' || n);
  perform rlstest.as_super();
end $$;
rollback;
