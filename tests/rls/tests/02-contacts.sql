-- Contacts hub (#1422). Service role only: anon and authenticated read and write nothing, and cannot
-- call upsert_contact. Then the function itself: dedupe per brand, minors sticky, suppression holds.
begin;
do $$
declare r text; t text; n bigint; a uuid; b uuid; c uuid; st text; mn boolean;
begin
  perform rlstest.as_anon();
  foreach t in array array['contacts','contact_sources','contact_suppressions'] loop
    perform rlstest.check('anon sees no rows in ' || t, rlstest.cnt('select 1 from public.' || t) <= 0);
    r := rlstest.try('insert into public.' || t || ' default values');
    perform rlstest.check('anon cannot insert into ' || t, not rlstest.wrote(r), r);
  end loop;
  r := rlstest.try($q$select * from public.upsert_contact('bcc','x@example.test',null,null,null,null,null,'learner',null,false,false,'signup','t','anon1',null,null)$q$);
  perform rlstest.check('anon cannot call upsert_contact', r like 'e:%', r);

  perform rlstest.as_user('11111111-0000-0000-0000-000000000001', 's1@example.test');
  foreach t in array array['contacts','contact_sources','contact_suppressions'] loop
    perform rlstest.check('authenticated sees no rows in ' || t, rlstest.cnt('select 1 from public.' || t) <= 0);
  end loop;
  r := rlstest.try($q$select * from public.upsert_contact('bcc','x@example.test',null,null,null,null,null,'learner',null,false,false,'signup','t','auth1',null,null)$q$);
  perform rlstest.check('authenticated cannot call upsert_contact', r like 'e:%', r);
  perform rlstest.as_super();

  -- dedupe per brand: same email, case and spacing differ
  select out_id into a from upsert_contact('bcc',' Dup@Example.test ','Ada',null,null,null,null,'learner',null,false,false,'signup','students','u1',null,null);
  select out_id into b from upsert_contact('bcc','dup@example.test','Other','Lovelace',null,null,null,'registrant',null,false,false,'event_registration','event_registrations','r1',null,null);
  perform rlstest.check('same brand, same email is one contact', a = b);
  select out_id into c from upsert_contact('bgc','dup@example.test',null,null,null,null,null,'registrant',null,false,false,'event_registration','event_registrations','r2',null,null);
  perform rlstest.check('other brand, same email is a separate contact', c <> a);
  select count(*) into n from contacts where email_norm = 'dup@example.test';
  perform rlstest.check('exactly two contacts across brands', n = 2, 'n=' || n);
  perform rlstest.check('names fill only when empty', (select first_name || '/' || last_name from contacts where id = a) = 'Ada/Lovelace');
  perform rlstest.check('roles are unioned', (select roles from contacts where id = a) = array['learner','registrant']);
  select count(*) into n from contact_sources where contact_id = a;
  perform rlstest.check('each source recorded once', n = 2, 'n=' || n);
  perform upsert_contact('bcc','dup@example.test',null,null,null,null,null,'registrant',null,false,false,'event_registration','event_registrations','r1',null,null);
  select count(*) into n from contact_sources where contact_id = a;
  perform rlstest.check('re-running a source is idempotent', n = 2, 'n=' || n);
  perform rlstest.check('no consent is inferred', (select marketing_status from contacts where id = a) = 'unknown');

  -- minors: flag turns on and never off
  select out_id into a from upsert_contact('bgc','kid@example.test',null,null,null,null,null,'learner',null,true,false,'signup','students','k1',null,null);
  select out_is_minor into mn from upsert_contact('bgc','kid@example.test',null,null,null,null,null,'learner',null,false,false,'signup','students','k2',null,null);
  perform rlstest.check('is_minor never turns off through upsert', mn);

  -- suppression: a suppressed hash starts suppressed
  insert into contact_suppressions (brand, email_hash, reason)
    values ('bcc', encode(sha256(convert_to('gone@example.test','UTF8')),'hex'), 'deletion_request');
  select out_status into st from upsert_contact('bcc','Gone@example.test',null,null,null,null,null,'learner',null,false,false,'csv_import','t','g1',null,null);
  perform rlstest.check('suppressed email re-added stays suppressed', st = 'suppressed', st);
end $$;
rollback;
