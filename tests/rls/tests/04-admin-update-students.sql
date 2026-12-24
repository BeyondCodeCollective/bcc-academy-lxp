-- Admins update students only inside their program (20261224010000).
-- Seed: AD1 (admin) and I1 (instructor) in program A, S3 in program B.
begin;
do $$
declare
  pa uuid := 'a0000000-0000-0000-0000-00000000000a';
  pb uuid := 'b0000000-0000-0000-0000-00000000000b';
  su uuid := '11111111-0000-0000-0000-0000000000e1';
  s1 rlstest.who; s3 rlstest.who; i1 rlstest.who; ad1 rlstest.who;
  r text;
  upd text := 'update students set first_name = ''x'' where id = %L';
begin
  select * into s1 from rlstest.who where k = 'S1';
  select * into s3 from rlstest.who where k = 'S3';
  select * into i1 from rlstest.who where k = 'I1';
  select * into ad1 from rlstest.who where k = 'AD1';
  insert into auth.users (id, email) values (su, 'su@example.test');
  insert into students (id, email, role, program_id) values (su, 'su@example.test', 'super_admin', pa);

  perform rlstest.as_user(ad1.id, ad1.email);
  r := rlstest.try(format(upd, s1.id));
  perform rlstest.check('admin updates own-program student', r = 'n:1', r);
  r := rlstest.try(format(upd, s3.id));
  perform rlstest.check('admin cannot update other-program student', r = 'n:0', r);
  r := rlstest.try(format('update students set program_id = %L where id = %L', pb, s1.id));
  perform rlstest.check('admin cannot move a student to another program', r = 'e:42501', r);
  r := rlstest.try(format('update students set role = ''super_admin'' where id = %L', ad1.id));
  perform rlstest.check('admin cannot make themselves super_admin', r = 'e:42501', r);
  r := rlstest.try(format(upd, su));
  perform rlstest.check('admin cannot update a super_admin', r = 'n:0', r);
  perform rlstest.as_super();

  perform rlstest.as_user(su, 'su@example.test');
  r := rlstest.try(format(upd, s3.id));
  perform rlstest.check('super_admin updates any program', r = 'n:1', r);
  perform rlstest.as_super();

  perform rlstest.as_user(i1.id, i1.email);
  r := rlstest.try(format(upd, s1.id));
  perform rlstest.check('instructor cannot update students', r = 'n:0', r);
  perform rlstest.as_super();

  perform rlstest.as_user(s1.id, s1.email);
  r := rlstest.try(format(upd, s1.id));
  perform rlstest.check('learner cannot update students', r = 'n:0', r);
  perform rlstest.as_super();
end $$;
rollback;
