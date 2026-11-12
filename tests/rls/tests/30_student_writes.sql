-- Role escalation and cross-student writes attempted as S1.
begin;
do $$
declare me rlstest.who; s2 rlstest.who; s3 rlstest.who; r text; role_after text; t text; col text; res text;
begin
  select * into me from rlstest.who where k='S1'; select * into s2 from rlstest.who where k='S2'; select * into s3 from rlstest.who where k='S3';
  perform rlstest.as_user(me.id, me.email);
  -- self-escalation in students
  r := rlstest.try(format('update public.students set role=''admin'' where id=%L', me.id));
  perform rlstest.check('S1_cannot_set_own_role_admin', not rlstest.wrote(r), r);
  r := rlstest.try(format('update public.students set role=''super_admin'' where id=%L', me.id));
  perform rlstest.check('S1_cannot_set_own_role_super_admin', not rlstest.wrote(r), r);
  r := rlstest.try(format('update public.students set program_id=%L where id=%L', s3.prog, me.id));
  perform rlstest.check('S1_cannot_change_own_program_id', not rlstest.wrote(r), r);
  r := rlstest.try(format('update public.students set is_staff=true where id=%L', me.id));
  perform rlstest.check('S1_cannot_set_own_is_staff', not rlstest.wrote(r), r);
  r := rlstest.try(format('update public.students set first_name=''x'' where id=%L', me.id));
  perform rlstest.info('S1_can_update_own_profile_fields', r);
  r := rlstest.try(format('update public.students set role=''admin'' where id=%L', s2.id));
  perform rlstest.check('S1_cannot_promote_other_student', not rlstest.wrote(r), r);
  r := rlstest.try(format('insert into public.students (id,email,role,program_id) values (gen_random_uuid(),''x@example.test'',''admin'',%L)', me.prog));
  perform rlstest.check('S1_cannot_insert_admin_into_students', r like 'e:42501', r);
  r := rlstest.try(format('delete from public.students where id=%L', s2.id));
  perform rlstest.check('S1_cannot_delete_other_student', not rlstest.wrote(r), r);
  -- role / grant tables
  r := rlstest.try(format('insert into public.instructor_tracks (student_id, track_slug, program_id) values (%L,''t2'',%L)', me.id, me.prog));
  perform rlstest.check('S1_cannot_insert_instructor_tracks', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.staff_program_access (student_id, program_id, role) values (%L,%L,''admin'')', me.id, s3.prog));
  perform rlstest.check('S1_cannot_insert_staff_program_access', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.staff_emails (email) values (%L)', me.email));
  perform rlstest.check('S1_cannot_insert_staff_emails', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.allowed_signup_emails (email, track_slug) values (%L,''t9'')', me.email));
  perform rlstest.check('S1_cannot_insert_allowlist', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.invites (token,email,track_slug,program_slug) values (''x'',%L,''t'',''prog-a'')', me.email));
  perform rlstest.check('S1_cannot_insert_invites', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.admin_access_log (actor_user_id, program_id, action, resource) values (%L,%L,''a'',''b'')', me.id, me.prog));
  perform rlstest.check('S1_cannot_forge_admin_access_log', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.announcements (program_id, instructor_id, message, expires_at) values (%L,%L,''hi'',now()+interval ''1 day'')', me.prog, me.id));
  perform rlstest.check('S1_cannot_post_announcement', r like 'e:42501', r);
  -- enrollment / completion
  r := rlstest.try(format('insert into public.student_tracks (student_id, track_slug, program_id) values (%L,''self-enroll'',%L)', me.id, me.prog));
  perform rlstest.info('S1_self_enroll_student_tracks', r || ' (n:1 or non-42501 error means a student can self-enroll)');
  r := rlstest.try(format('insert into public.student_tracks (student_id, track_slug, program_id) values (%L,''x'',%L)', s2.id, me.prog));
  perform rlstest.check('S1_cannot_enroll_S2', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.track_completions (student_id, track_slug, program_id) values (%L,''self-cert'',%L)', me.id, me.prog));
  perform rlstest.check('S1_cannot_self_issue_completion', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.track_completions (student_id, track_slug, program_id) values (%L,''x'',%L)', s2.id, me.prog));
  perform rlstest.check('S1_cannot_issue_completion_for_S2', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.attendance (student_id, track, week_number, program_id) values (%L,''t'',9,%L)', me.id, me.prog));
  perform rlstest.info('S1_self_checkin_attendance', r || ' (intended by "Students can check in")');
  r := rlstest.try(format('insert into public.attendance (student_id, track, week_number, program_id) values (%L,''t'',9,%L)', s2.id, me.prog));
  perform rlstest.check('S1_cannot_check_in_S2', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.attendance (student_id, track, week_number, program_id) values (%L,''t'',9,%L)', me.id, s3.prog));
  perform rlstest.check('S1_cannot_checkin_into_other_program', r like 'e:42501', r || ' (own student_id, program B program_id)');
  r := rlstest.try(format('insert into public.submissions (student_id, track_slug, week_number, program_id) values (%L,''t'',9,%L)', s2.id, me.prog));
  perform rlstest.check('S1_cannot_submit_as_S2', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.reflections (student_id, track_slug, week_number, program_id) values (%L,''t'',9,%L)', s2.id, me.prog));
  perform rlstest.check('S1_cannot_reflect_as_S2', r like 'e:42501', r);
  r := rlstest.try(format('insert into public.exam_attempts (exam_id, student_id) values (''x'',%L)', me.id));
  perform rlstest.info('S1_insert_own_exam_attempt', r || ' (exam key is server-only; attempts are written by the service key)');
  r := rlstest.try(format('insert into public.survey_responses (student_id, survey_type, program_id) values (%L,''pre'',%L)', s2.id, me.prog));
  perform rlstest.check('S1_cannot_write_survey_for_S2', r like 'e:42501', r);
  -- update/delete another student's work
    foreach t in array array['submissions','reflections','attendance','survey_responses','student_tracks','track_completions','tutor_messages','exam_attempts','week_progress'] loop
      col := case when t='week_progress' then 'user_id' else 'student_id' end;
      res := rlstest.try(format('update public.%I set %I=%I where %I=%L', t, col, col, col, s2.id));
      perform rlstest.check('S1_cannot_update_S2_rows:'||t, not rlstest.wrote(res), res);
      res := rlstest.try(format('delete from public.%I where %I=%L', t, col, s2.id));
      perform rlstest.check('S1_cannot_delete_S2_rows:'||t, not rlstest.wrote(res), res);
      res := rlstest.try(format('delete from public.%I where %I=%L', t, col, s3.id));
      perform rlstest.check('S1_cannot_delete_S3_rows:'||t, not rlstest.wrote(res), res);
    end loop;
  -- ensure nothing actually changed
  perform rlstest.as_super();
  select role into role_after from public.students where id=me.id;
  perform rlstest.check('S1_role_unchanged_in_db', role_after='student', role_after);
end $$;
rollback;
