-- Staff policies are scoped by program, and learners cannot write attendance (20261224000000).
-- Seed: I1 (instructor) and AD1 (admin) in program A, S3 and AD2 in program B.
begin;
do $$
declare
  pa uuid := 'a0000000-0000-0000-0000-00000000000a';
  pb uuid := 'b0000000-0000-0000-0000-00000000000b';
  s1 rlstest.who; s3 rlstest.who; i1 rlstest.who; ad1 rlstest.who;
  r text; ins text; t record;
begin
  select * into s1 from rlstest.who where k = 'S1';
  select * into s3 from rlstest.who where k = 'S3';
  select * into i1 from rlstest.who where k = 'I1';
  select * into ad1 from rlstest.who where k = 'AD1';
  ins := 'insert into attendance (student_id, track, week_number, program_id) values (%L, %L, 9, %L)';

  insert into announcements (program_id, instructor_id, message, expires_at) values (pb, s3.id, 'b', now() - interval '1 day');

  perform rlstest.as_user(s1.id, s1.email);
  r := rlstest.try(format(ins, s1.id, 't', pa));
  perform rlstest.check('learner cannot insert own attendance', r = 'e:42501', r);
  perform rlstest.check('learner still reads own attendance', rlstest.seen('attendance', 'S1') = 2);
  perform rlstest.as_super();

  for t in select * from rlstest.who where k in ('I1', 'AD1') loop
    perform rlstest.as_user(t.id, t.email);
    perform rlstest.check(t.k || ' reads own-program student', rlstest.seen('students', 'S1') = 1);
    perform rlstest.check(t.k || ' cannot read other-program student', rlstest.seen('students', 'S3') = 0);
    perform rlstest.check(t.k || ' reads own-program attendance', rlstest.seen('attendance', 'S1') = 2);
    perform rlstest.check(t.k || ' cannot read other-program attendance', rlstest.seen('attendance', 'S3') = 0);
    r := rlstest.try(format(ins, s1.id, 't', pa));
    perform rlstest.check(t.k || ' can mark own-program attendance', rlstest.wrote(r), r);
    r := rlstest.try(format(ins, s3.id, 't', pb));
    perform rlstest.check(t.k || ' cannot mark other-program attendance', r = 'e:42501', r);
    r := rlstest.try(format('delete from attendance where student_id = %L', s3.id));
    perform rlstest.check(t.k || ' cannot delete other-program attendance', r = 'n:0', r);
    r := rlstest.try(format('update attendance set week_number = 8 where student_id = %L', s3.id));
    perform rlstest.check(t.k || ' cannot edit other-program attendance', r = 'n:0', r);
    perform rlstest.check(t.k || ' cannot see other-program expired announcements',
      rlstest.cnt(format('select 1 from announcements where program_id = %L and expires_at < now()', pb)) = 0);
    r := rlstest.try(format('insert into announcements (program_id, instructor_id, message, expires_at) values (%L, %L, %L, now())', pb, t.id, 'x'));
    perform rlstest.check(t.k || ' cannot post to another program', r = 'e:42501', r);
    perform rlstest.as_super();
  end loop;

  perform rlstest.as_user(ad1.id, ad1.email);
  r := rlstest.try(format('insert into instructor_tracks (student_id, track_slug, program_id) values (%L, %L, %L)', ad1.id, 'track-b', pb));
  perform rlstest.check('admin cannot assign themselves in another program', r = 'e:42501', r);
  r := rlstest.try(format('insert into track_completions (student_id, track_slug, program_id) values (%L, %L, %L)', s3.id, 'track-b', pb));
  perform rlstest.check('admin cannot issue another program''s certificate', r = 'e:42501', r);
  r := rlstest.try(format('insert into track_completions (student_id, track_slug, program_id) values (%L, %L, %L)', s1.id, 'track-new', pa));
  perform rlstest.check('admin can issue own-program certificate', rlstest.wrote(r), r);
  perform rlstest.as_super();

  -- a course-limited grant opens that course in the other program, nothing wider
  insert into staff_program_access (student_id, program_id, role, track_slug) values (i1.id, pb, 'instructor', 't');
  perform rlstest.as_user(i1.id, i1.email);
  perform rlstest.check('grant reads attendance for the granted course', rlstest.seen('attendance', 'S3') = 2);
  r := rlstest.try(format(ins, s3.id, 'other', pb));
  perform rlstest.check('grant cannot mark another course', r = 'e:42501', r);
  perform rlstest.check('course-limited grant does not open the roster', rlstest.seen('students', 'S3') = 0);
  perform rlstest.as_super();

  perform rlstest.as_anon();
  r := rlstest.try('select count(*) from announcements');
  perform rlstest.check('anon can still query announcements', r like 'n:%', r);
  perform rlstest.as_super();
end $$;
rollback;
