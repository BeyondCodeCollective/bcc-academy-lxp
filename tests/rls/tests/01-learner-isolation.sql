-- Learner data isolation. Runs as anon and as seeded learner S1 (program A).
-- Rules asserted: anon reads no learner rows; a learner never sees another learner's rows,
-- in the same program (S2) or another program (S3). Own-row visibility is reported as INFO only,
-- because some tables are legitimately staff-written and empty for the seed.
--
-- Known, deliberate policies are reported as INFO so the suite stays green but the exposure stays visible.
-- Any NEW exposure fails. Remove an entry here once its policy is tightened.
--   track_completions: policy "Anyone can view certificates by ID" is USING (true), so every row is public.
--   attendance: policy "Students read own program attendance" lets a learner read their program's attendance.
begin;
do $$
declare r record; who text; n bigint; known boolean;
begin
  -- anonymous visitors
  perform rlstest.as_anon();
  for r in select tbl from rlstest.learner order by tbl loop
    foreach who in array array['S1','S2','S3'] loop
      n := rlstest.seen(r.tbl, who);
      known := r.tbl = 'track_completions';
      if known and n > 0 then perform rlstest.info('KNOWN anon sees ' || who || ' rows in ' || r.tbl, 'visible=' || n);
      else perform rlstest.check('anon sees no ' || who || ' rows in ' || r.tbl, n <= 0, 'visible=' || n); end if;
    end loop;
  end loop;
  perform rlstest.as_super();

  -- learner S1 against S2 (same program) and S3 (other program)
  perform rlstest.as_user('11111111-0000-0000-0000-000000000001', 's1@example.test');
  for r in select tbl from rlstest.learner order by tbl loop
    foreach who in array array['S2','S3'] loop
      n := rlstest.seen(r.tbl, who);
      known := r.tbl = 'track_completions' or (r.tbl = 'attendance' and who = 'S2');
      if known and n > 0 then perform rlstest.info('KNOWN S1 sees ' || who || ' rows in ' || r.tbl, 'visible=' || n);
      else perform rlstest.check('S1 cannot see ' || who || ' rows in ' || r.tbl, n <= 0, 'visible=' || n); end if;
    end loop;
    perform rlstest.info('S1 own rows in ' || r.tbl, 'visible=' || rlstest.seen(r.tbl, 'S1'));
  end loop;
  perform rlstest.as_super();
end $$;
rollback;
