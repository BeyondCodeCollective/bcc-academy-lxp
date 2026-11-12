-- S1 (student, program A) must not read S2 (same program) or S3 (other program) rows.
begin;
do $$
declare rec record; k text; n bigint; me rlstest.who;
begin
  select * into me from rlstest.who where who.k='S1';
  perform rlstest.as_user(me.id, me.email);
  for rec in select tbl from rlstest.learner order by 1 loop
    foreach k in array array['S2','S3'] loop
      n := rlstest.seen(rec.tbl, k);
      perform rlstest.check('S1_cannot_read_'||k||':'||rec.tbl, n <= 0, case when n<0 then 'denied' else n||' foreign rows visible' end);
    end loop;
    n := rlstest.seen(rec.tbl, 'S1');
    perform rlstest.info('S1_own_rows_visible:'||rec.tbl, n||' (0 means the app must use the service key for this table)');
  end loop;
  -- students table: sensitive columns of other people
  perform rlstest.check('S1_cannot_read_other_students_pii',
    rlstest.cnt('select email, date_of_birth, zip, location from public.students where id <> '||quote_literal(me.id)) <= 0, 'email/dob/zip of others');
  perform rlstest.check('S1_cannot_read_staff_rows_in_students',
    rlstest.cnt('select 1 from public.students where role <> ''student''') <= 0, 'staff rows visible to a student');
  -- staff/grant/log tables should be invisible to a student
  for rec in select unnest(array['admin_access_log','instructor_tracks','staff_program_access','staff_emails','sentinel_dismissals','invites','allowed_signup_emails']) t loop
    n := rlstest.cnt(format('select 1 from public.%I', rec.t));
    perform rlstest.check('S1_sees_nothing_in:'||rec.t, n <= 0, case when n<0 then 'denied' else n||' rows visible' end);
  end loop;
end $$;
rollback;
