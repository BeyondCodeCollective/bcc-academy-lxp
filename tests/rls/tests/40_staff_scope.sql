-- Staff (instructor I1, admin AD1 in program A; admin AD2 in program B) going through RLS (the anon/authenticated key),
-- not the service key. Staff cross-program reads/writes are findings.
begin;
do $$
declare obs rlstest.who; oth text; rec record; n bigint; r text; k text;
begin
  for obs in select * from rlstest.who where who.k in ('I1','AD1','AD2') loop
    perform rlstest.as_user(obs.id, obs.email);
    -- learner tables: rows of the other program's learners
    foreach k in array case when obs.prog = 'a0000000-0000-0000-0000-00000000000a' then array['S3'] else array['S1','S2'] end loop
      for rec in select tbl from rlstest.learner order by 1 loop
        n := rlstest.seen(rec.tbl, k);
        perform rlstest.check(obs.k||'_cannot_read_'||k||'_rows:'||rec.tbl, n <= 0, case when n<0 then 'denied' else n||' cross-program rows visible' end);
      end loop;
    end loop;
    -- every table with a program_id column
    for rec in select table_name t from information_schema.columns where table_schema='public' and column_name='program_id' order by 1 loop
      n := rlstest.cnt(format('select 1 from public.%I where program_id <> %L', rec.t, obs.prog));
      perform rlstest.check(obs.k||'_cannot_read_other_program_rows:'||rec.t, n <= 0, case when n<0 then 'denied' else n||' other-program rows visible' end);
    end loop;
    -- own-program visibility, informational
    perform rlstest.info(obs.k||'_sees_own_program_students', rlstest.cnt(format('select 1 from public.students where program_id=%L', obs.prog))::text);
    perform rlstest.info(obs.k||'_sees_own_program_attendance', rlstest.cnt(format('select 1 from public.attendance where program_id=%L', obs.prog))::text);
    perform rlstest.as_super();
  end loop;

  -- writes across programs
  select * into obs from rlstest.who where who.k='AD1'; perform rlstest.as_user(obs.id, obs.email);
  r := rlstest.try(format('update public.students set role=''admin'' where id=%L', '11111111-0000-0000-0000-000000000003'));
  perform rlstest.check('AD1_cannot_promote_other_program_student', not rlstest.wrote(r), r);
  r := rlstest.try(format('update public.students set role=''admin'' where id=%L', '11111111-0000-0000-0000-000000000001'));
  perform rlstest.info('AD1_can_promote_own_program_student_via_RLS', r || ' (n:0 means role changes need the service key)');
  r := rlstest.try(format('delete from public.attendance where program_id=%L', 'b0000000-0000-0000-0000-00000000000b'));
  perform rlstest.check('AD1_cannot_delete_other_program_attendance', not rlstest.wrote(r), r);
  r := rlstest.try(format('insert into public.attendance (student_id, track, week_number, program_id) values (%L,''t'',8,%L)', '11111111-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-00000000000b'));
  perform rlstest.check('AD1_cannot_insert_attendance_for_other_program', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.instructor_tracks (student_id, track_slug, program_id) values (%L,''x'',%L)', '11111111-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a'));
  perform rlstest.info('AD1_insert_instructor_tracks_via_RLS', r);
  r := rlstest.try(format('insert into public.instructor_tracks (student_id, track_slug, program_id) values (%L,''x'',%L)', '11111111-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-00000000000b'));
  perform rlstest.check('AD1_cannot_insert_instructor_tracks_in_other_program', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.staff_program_access (student_id, program_id, role) values (%L,%L,''admin'')', '11111111-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b'));
  perform rlstest.check('AD1_cannot_grant_cross_program_access', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.track_completions (student_id, track_slug, program_id) values (%L,''x'',%L)', '11111111-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-00000000000b'));
  perform rlstest.check('AD1_cannot_issue_completion_in_other_program', r like 'e:42501', r);
  select * into obs from rlstest.who where who.k='I1'; perform rlstest.as_user(obs.id, obs.email);
  r := rlstest.try(format('update public.students set role=''admin'' where id=%L', obs.id));
  perform rlstest.check('I1_cannot_self_promote', not rlstest.wrote(r), r);
  r := rlstest.try(format('insert into public.announcements (program_id, instructor_id, message, expires_at) values (%L,%L,''x'',now()+interval ''1 day'')', 'b0000000-0000-0000-0000-00000000000b', obs.id));
  perform rlstest.check('I1_cannot_announce_in_other_program', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.announcements (program_id, instructor_id, message, expires_at) values (%L,%L,''x'',now()+interval ''1 day'')', obs.prog, obs.id));
  perform rlstest.info('I1_can_announce_own_program', r);
  perform rlstest.as_super();
end $$;
rollback;
