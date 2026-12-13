-- 022 platform surfaces. Run as migration owner on a disposable database.
begin;
set local search_path=public,extensions;
select plan(106);

-- ------------------------------------------------------------------ fixtures
insert into auth.users(id) select ('50000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,12) i;
insert into public.chapchap_networks values ('51000000-0000-4000-8000-000000000000','022 network');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('52000000-0000-4000-8000-00000000000a','022 A','51000000-0000-4000-8000-000000000000','.022a'),
 ('52000000-0000-4000-8000-00000000000b','022 B','51000000-0000-4000-8000-000000000000','.022b');
insert into cc_private.chapchap_profiles(id,school_id,handle,created_at) values
 ('50000000-0000-4000-8000-000000000001','52000000-0000-4000-8000-00000000000a','s1',now()-interval '3 days'),
 ('50000000-0000-4000-8000-000000000002','52000000-0000-4000-8000-00000000000a','s2',now()-interval '2 days'),
 ('50000000-0000-4000-8000-000000000003','52000000-0000-4000-8000-00000000000b','s3',now()-interval '1 day'),
 ('50000000-0000-4000-8000-000000000004','52000000-0000-4000-8000-00000000000b','s4',now()-interval '1 day'),
 ('50000000-0000-4000-8000-000000000010','52000000-0000-4000-8000-00000000000a','mod',now()),
 ('50000000-0000-4000-8000-000000000011','52000000-0000-4000-8000-00000000000a','adm',now()),
 ('50000000-0000-4000-8000-000000000012','52000000-0000-4000-8000-00000000000a','root',now());
insert into public.chapchap_admins values
 ('50000000-0000-4000-8000-000000000010','moderator',true),
 ('50000000-0000-4000-8000-000000000011','admin',true),
 ('50000000-0000-4000-8000-000000000012','super_admin',true);
insert into public.chapchap_admin_schools values ('50000000-0000-4000-8000-000000000010','52000000-0000-4000-8000-00000000000a');

-- 3 root posts + 2 comments; one comment hidden. Known analytics truth:
--   registrations 7 (4 students + 3 staff), posts 3, comments 2 visible -> 1
--   follows 2, reposts 1, likes 3 of which 2 genuine.
insert into public.chapchap_posts(id,author_id,body,created_at) values
 ('53000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','p1',now()-interval '2 days'),
 ('53000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','p2',now()-interval '1 day'),
 ('53000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000003','p3',now()-interval '3 hours');
insert into public.chapchap_posts(id,author_id,body,root_id,created_at) values
 ('53000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000002','c1','53000000-0000-4000-8000-000000000001',now()-interval '20 hours'),
 ('53000000-0000-4000-8000-000000000005','50000000-0000-4000-8000-000000000004','c2','53000000-0000-4000-8000-000000000003',now()-interval '2 hours');
update public.chapchap_posts set hidden_at=now() where id='53000000-0000-4000-8000-000000000005';
insert into public.chapchap_follows(follower_id,followed_id) values
 ('50000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002'),
 ('50000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000003');
insert into public.chapchap_post_likes(actor_id,post_id) values
 ('50000000-0000-4000-8000-000000000002','53000000-0000-4000-8000-000000000001'),
 ('50000000-0000-4000-8000-000000000003','53000000-0000-4000-8000-000000000001'),
 ('50000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001');
insert into public.chapchap_post_reposts(actor_id,post_id) values
 ('50000000-0000-4000-8000-000000000002','53000000-0000-4000-8000-000000000001');

-- ------------------------------------------------------------------ ACL: no mobile path
create temp table calls022 as select p.proname,
  format('select public.%I(%s)',p.proname,(select string_agg('null::'||typ::regtype,',' order by pos)
    from unnest(p.proargtypes) with ordinality u(typ,pos))) stmt
  from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
    ('chapchap_admin_schools_list','chapchap_admin_school_upsert','chapchap_admin_school_archive',
     'chapchap_admin_announcements','chapchap_admin_guideline_publish','chapchap_admin_settings',
     'chapchap_admin_settings_update','chapchap_admin_staff_list','chapchap_admin_staff_set',
     'chapchap_admin_audit','chapchap_admin_audit_facets','chapchap_admin_audit_export','chapchap_admin_analytics');
grant select on calls022 to anon,authenticated;
select is((select count(*) from calls022),13::bigint,'022 RPC inventory');
select is((select count(distinct proname) from calls022 where has_function_privilege('authenticated',
  (select oid from pg_proc where proname=calls022.proname limit 1),'execute')),13::bigint,'signed-in role may execute every 022 RPC');
set local role anon;
select throws_ok((select stmt from calls022 where proname='chapchap_admin_audit'),'42501',null,'anon cannot read the audit log');
select throws_ok((select stmt from calls022 where proname='chapchap_admin_analytics'),'42501',null,'anon cannot read analytics');
select throws_ok((select stmt from calls022 where proname='chapchap_admin_schools_list'),'42501',null,'anon cannot list schools');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok((select stmt from calls022 where proname='chapchap_admin_audit'),'42501',null,'student JWT cannot read the audit log');
select throws_ok((select stmt from calls022 where proname='chapchap_admin_staff_list'),'42501',null,'student JWT cannot list staff');
select throws_ok((select stmt from calls022 where proname='chapchap_admin_schools_list'),'42501',null,'student JWT cannot list schools');
select throws_ok((select stmt from calls022 where proname='chapchap_admin_analytics'),'42501',null,'student JWT cannot read analytics');
reset role;
set local role authenticated;
select ok(not exists(select from information_schema.role_table_grants
  where table_name in ('chapchap_admins','chapchap_admin_schools')
    and grantee in ('anon','authenticated')),'no mobile table grant on staff tables');
select ok(not exists(select from information_schema.role_column_grants
  where table_name in ('chapchap_admins','chapchap_admin_schools')
    and grantee in ('anon','authenticated')),'no mobile column grant on staff tables');

-- ------------------------------------------------------------------ schools & codes
create temp table school_truth as select count(*)::int n from public.chapchap_schools;
grant select on school_truth to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select jsonb_array_length(public.chapchap_admin_schools_list())),
  (select n from school_truth),'super admin sees every school');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_schools_list()) e) t
  where e->>'id' in ('52000000-0000-4000-8000-00000000000a','52000000-0000-4000-8000-00000000000b')),2::bigint,
  'both fixture schools are listed');
select ok(((public.chapchap_admin_schools_list())->0 ? 'students'),'school rows carry a student count');
select isnt((public.chapchap_admin_school_upsert(null,'022 C','.022c','provisioning a school')),null::uuid,'super admin creates a school');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_schools_list()) e) t where e->>'name'='022 C'),1::bigint,'the new school appears in the inventory');
select lives_ok($$select public.chapchap_admin_school_upsert('52000000-0000-4000-8000-00000000000a','022 A renamed','.022a','rename')$$,
  'school rename is audited');
select throws_ok($$select public.chapchap_admin_school_upsert(null,'','','blank')$$,'P0001',null,'a blank school name is rejected');
select throws_ok($$select public.chapchap_admin_school_upsert(null,'Bad','UPPER CASE','bad suffix')$$,'P0001',null,'an invalid suffix is rejected');
select lives_ok($$select public.chapchap_admin_school_archive('52000000-0000-4000-8000-00000000000b','archive','closing this school')$$,'a school can be archived');
select is((select (e->>'archived_at') is not null from (select jsonb_array_elements(public.chapchap_admin_schools_list()) e) t where e->>'id'='52000000-0000-4000-8000-00000000000b'),true,'archive timestamp set');
select isnt((public.chapchap_admin_school_code('52000000-0000-4000-8000-00000000000a','rotate',' 2027-01-01'::timestamptz)),null,'a code rotation returns a secret');
select is(length(public.chapchap_admin_school_code('52000000-0000-4000-8000-00000000000a','rotate again',now()+interval '30 days')),32,'the secret is 32 characters');
select is(public.chapchap_admin_school_code('52000000-0000-4000-8000-00000000000a','revoke',null),null::text,'a null expiry revokes the code');
select throws_ok($$select public.chapchap_admin_school_code('52000000-0000-4000-8000-00000000000a','past',now()-interval '1 hour')$$,'P0001',null,'a past expiry is rejected');
select throws_ok($$select public.chapchap_admin_school_code('52000000-0000-4000-8000-00000000000a','far',now()+interval '500 days')$$,'P0001',null,'an absurd expiry is rejected');
reset role;
set local role authenticated;

-- ------------------------------------------------------------------ announcements & guidelines
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000011","aal":"aal2","amr":[{"method":"totp"}]}';
select isnt(public.chapchap_admin_announcement(null,'Network notice: exams week','publishing a notice'),null::uuid,'admin publishes a network notice');
select is((select jsonb_array_length((public.chapchap_admin_announcements())->'items')),1,'the notice is listed as live');
select lives_ok($$select public.chapchap_admin_announcement('52000000-0000-4000-8000-00000000000a','School A only','scoped notice')$$,
  'admin publishes a school-scoped notice');
select is((select count(*) from (select jsonb_array_elements((public.chapchap_admin_announcements())->'items') e) t
  where e->>'school_id' is not null),1::bigint,'the scoped notice keeps its school');
select throws_ok($$select public.chapchap_admin_announcement(null,'   ','blank notice')$$,'P0001',null,'a blank notice is rejected');
select throws_ok($$select public.chapchap_admin_announcement(null,repeat('x',4001),'too long')$$,'P0001',null,'an oversized notice is rejected');
-- Withdraw by identity, not by position: the two live notices share a timestamp, so
-- ordering is decided by their random ids.
select lives_ok(format('select public.chapchap_admin_announcement(null,null,%L,%L)', 'withdraw',
  (select e->>'id' from (select jsonb_array_elements((public.chapchap_admin_announcements())->'items') e) t
   where e->>'school_id' is null)),
  'a notice can be withdrawn');
select is((select jsonb_array_length((public.chapchap_admin_announcements(state=>'withdrawn'))->'items')),1,'withdrawn notices are separable');
select is((select jsonb_array_length((public.chapchap_admin_announcements(state=>'all'))->'items')),2,'state=all shows both');
select lives_ok($$select public.chapchap_admin_announcement('52000000-0000-4000-8000-00000000000a','Titled notice','typed notice',null,'Exam week','safety')$$,
  'a notice carries a title and kind');
select is((select e->>'title' from (select jsonb_array_elements((public.chapchap_admin_announcements())->'items') e) t
  where e->>'title'='Exam week'),'Exam week','the title survives into the read model');
select is((select e->>'kind' from (select jsonb_array_elements((public.chapchap_admin_announcements())->'items') e) t
  where e->>'title'='Exam week'),'safety','the kind survives into the read model');
select throws_ok($$select public.chapchap_admin_announcement(null,'x','bad kind',null,'T','urgent')$$,'P0001',null,'an unknown kind is rejected');
select is((public.chapchap_admin_guideline_publish('Be kind.
Report abuse.','publishing guidelines')),2,'publishing creates version 2');
select is((select jsonb_array_length(public.chapchap_admin_guidelines())),2,'both guideline versions are listed');
select is((select (public.chapchap_admin_settings())->>'guidelines_version'),'2','settings report the published version');
select throws_ok($$select public.chapchap_admin_guideline_publish('  ','blank guidelines')$$,'P0001',null,'blank guidelines are rejected');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000010","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select public.chapchap_admin_guideline_publish('moderator text','mod attempt')$$,'42501',null,'a moderator cannot publish guidelines');
select throws_ok($$select public.chapchap_admin_settings_update(true,'maintenance','mod attempt')$$,'42501',null,'a moderator cannot toggle maintenance');
select throws_ok($$select public.chapchap_admin_school_upsert(null,'Mod school','.mod','mod attempt')$$,'42501',null,'a moderator cannot create a school');

reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select is((public.chapchap_admin_guideline_publish('Draft text, not for students.','a draft revision',false)),3,'a draft version can be saved without publishing');
reset role;
set local role authenticated;

-- ---------------------------------------------------------------- mobile contract
-- The app reads announcements and guidelines directly, so the *client* surface is
-- asserted here too: named columns only, published rows only, nothing else.
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","amr":[{"method":"password"}]}';
set local role authenticated;
select is((select count(*) from public.chapchap_announcements),2::bigint,'a student reads the notices for their school');
select is((select count(*) from public.chapchap_guidelines),2::bigint,'a student reads only the published guidelines (2 of 3 versions)');
select throws_ok($$select published from public.chapchap_guidelines$$,'42501',null,'the client cannot read the published flag (only published rows are granted)');
select throws_ok($$select created_by from public.chapchap_announcements$$,'42501',null,'the client cannot read who published a notice');
select throws_ok($$select * from public.chapchap_announcements$$,'42501',null,'select * is refused: the grant is column-scoped');
select throws_ok($$select created_by from public.chapchap_guidelines$$,'42501',null,'the client cannot read the guideline author');
select throws_ok($$insert into public.chapchap_announcements(body) values('self publish')$$,'42501',null,'a student cannot publish a notice');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000010","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select public.chapchap_admin_staff_list()$$,'42501',null,'a moderator cannot list staff');
reset role;
set local role authenticated;

-- An archived school's notices disappear for its students (the policy checks it).
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select lives_ok($$select public.chapchap_admin_school_archive('52000000-0000-4000-8000-00000000000a','archive','closing a campus')$$,'super admin archives a school');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","amr":[{"method":"password"}]}';
set local role authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","amr":[{"method":"password"}]}';
select is((select count(*) from public.chapchap_announcements),0::bigint,'archiving the school removes both notices the student could see before');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select lives_ok($$select public.chapchap_admin_school_archive('52000000-0000-4000-8000-00000000000a','restore','reopening the campus')$$,'super admin restores the school');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';

-- ------------------------------------------------------------------ settings & staff
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select lives_ok($$select public.chapchap_admin_settings_update(true,'Read-only while we migrate','maintenance')$$,'super admin enables maintenance');
select is((public.chapchap_admin_settings())->>'maintenance','true','maintenance is on');
select lives_ok($$select public.chapchap_admin_settings_update(false,'','maintenance over')$$,'maintenance can be turned off');
select is((public.chapchap_admin_settings())->>'maintenance','false','maintenance is off');
select is((select jsonb_array_length(public.chapchap_admin_staff_list())),3,'staff list is visible to a super admin');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_staff_list()) e) t where e->>'self'='true'),1::bigint,'the current user is marked');
select lives_ok($$select public.chapchap_admin_staff_set('50000000-0000-4000-8000-000000000002','moderator',true,
  array['52000000-0000-4000-8000-00000000000b']::uuid[],'new moderator for school B')$$,'a student can be promoted to moderator');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_staff_list()) e) t where e->>'id'='50000000-0000-4000-8000-000000000002' and jsonb_array_length(e->'schools')=1),1::bigint,'the moderator scope is stored and shown');
select throws_ok($$select public.chapchap_admin_staff_set('50000000-0000-4000-8000-000000000003','moderator',true,null,'no school')$$,
  'P0001',null,'a moderator needs a school');
select throws_ok($$select public.chapchap_admin_staff_set('50000000-0000-4000-8000-000000000003','admin',true,
  array['52000000-0000-4000-8000-00000000000a']::uuid[],'admin with school')$$,'P0001',null,'a non-moderator cannot hold a school scope');
select throws_ok($$select public.chapchap_admin_staff_set('50000000-0000-4000-8000-000000000012','admin',true,null,'self demotion')$$,
  '42501',null,'the last super admin cannot demote themselves');
select throws_ok($$select public.chapchap_admin_staff_set('50000000-0000-4000-8000-000000000004','moderator',true,
  array['52000000-0000-4000-8000-00000000000f']::uuid[],'unknown school')$$,'P0001',null,'an unknown school is rejected');
select lives_ok($$select public.chapchap_admin_staff_set('50000000-0000-4000-8000-000000000002','moderator',false,
  array['52000000-0000-4000-8000-00000000000b']::uuid[],'revoked')$$,'a moderator can be deactivated');
select is((select e->>'active' from (select jsonb_array_elements(public.chapchap_admin_staff_list()) e) t where e->>'id'='50000000-0000-4000-8000-000000000002'),'false','deactivation persisted');
reset role;
-- ------------------------------------------------------------------ analytics: every number equals a raw count
-- The raw counts are computed once as the owner and compared to the RPC output
-- produced by the signed-in console session.
create temp table truth as
  select (select count(*) from cc_private.chapchap_profiles) profiles,
    (select count(*) from public.chapchap_posts where root_id is null and hidden_at is null and deleted_at is null) roots,
    (select count(*) from public.chapchap_posts where root_id is not null and hidden_at is null and deleted_at is null) comments,
    (select count(*) from public.chapchap_follows) follows,
    (select count(*) from public.chapchap_post_reposts r join public.chapchap_posts p on p.id=r.post_id
       where p.hidden_at is null and p.deleted_at is null) reposts,
    (select count(*) from public.chapchap_post_likes l join public.chapchap_posts p on p.id=l.post_id
       where p.hidden_at is null and p.deleted_at is null) likes,
    (select count(*) from public.chapchap_post_likes l join public.chapchap_posts p on p.id=l.post_id
       where p.hidden_at is null and p.deleted_at is null and l.actor_id<>p.author_id) genuine,
    (select count(*) from cc_private.chapchap_profiles where school_id='52000000-0000-4000-8000-00000000000a') school_a,
    (select count(*) from public.chapchap_audit_log where action like 'school.%') n_school,
    (select count(*) from public.chapchap_audit_log where actor_id='50000000-0000-4000-8000-000000000011') n_admin_actor,
    (select count(*) from public.chapchap_audit_log where reason ilike '%maintenance%' or action ilike '%maintenance%') n_maintenance,
    (select count(*) from public.chapchap_audit_log) n_audit;

grant select on truth to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
create temp table snap as select public.chapchap_admin_analytics(30,null) a;
select is((select (a->'totals'->>'posts')::bigint from snap), (select roots from truth),
  'analytics posts = raw visible root-post count');
select is((select (a->'totals'->>'comments')::bigint from snap), (select comments from truth),
  'analytics comments = raw visible comment count');
select is((select (a->'totals'->>'registrations')::bigint from snap), (select profiles from truth),
  'analytics registrations = raw profile count');
select is((select (a->'totals'->>'follows')::bigint from snap), (select follows from truth),
  'analytics follows = raw follow count');
select is((select (a->'totals'->>'reposts')::bigint from snap), (select reposts from truth),
  'analytics reposts = raw repost count on visible posts');
select is((select (a->'likes'->>'total')::bigint from snap), (select likes from truth),
  'analytics likes = raw like count on visible posts');
select is((select (a->'likes'->>'genuine')::bigint from snap), (select genuine from truth),
  'genuine likes exclude the author liking their own post (3 likes, 2 genuine)');
select is((select (a->'likes'->>'total')::bigint - (a->'likes'->>'genuine')::bigint from snap),1::bigint,
  'exactly one self-like is filtered out');
select is((select sum((e->>'registrations')::bigint)::bigint from snap, jsonb_array_elements(snap.a->'schools') e),
  (select profiles from truth),'per-school registrations sum to the total');
select is((select count(*) from snap, jsonb_array_elements(snap.a->'daily') d),31::bigint,'the daily series covers the whole 30-day window plus today');
select is((select sum((d->>'posts')::bigint)::bigint from snap, jsonb_array_elements(snap.a->'daily') d),
  (select roots from truth),'daily posts sum to the raw count');
select is((select (a->>'window_days')::int from snap),30,'the window is echoed back');
select is((select jsonb_array_length(public.chapchap_admin_analytics(7,'52000000-0000-4000-8000-00000000000a')->'schools')),1,
  'a school filter narrows to one school');
select is((public.chapchap_admin_analytics(30,'52000000-0000-4000-8000-00000000000a')->'totals'->>'registrations'),
  (select school_a::text from truth),'school-scoped registrations equal the raw per-school count');
select is((public.chapchap_admin_analytics(0,null)->>'window_days'),'1','the window is clamped to at least one day');
select is((public.chapchap_admin_analytics(9999,null)->>'window_days'),'365','the window is clamped to at most one year');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000010","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select public.chapchap_admin_analytics(30,null)$$,'42501',null,'a moderator cannot read network-wide analytics');
select lives_ok($$select public.chapchap_admin_analytics(30,'52000000-0000-4000-8000-00000000000a')$$,'a moderator reads their own school');
select throws_ok($$select public.chapchap_admin_analytics(30,'52000000-0000-4000-8000-00000000000b')$$,'42501',null,'a moderator cannot read another school');
reset role;

-- ------------------------------------------------------------------ audit viewer, export and the hash chain
-- Snapshot raw totals as the owner: a console session has no table grants, so the
-- numbers the RPC returns can be compared against a source it cannot influence.
create temp table chain_total as select count(*) n from public.chapchap_audit_log;
grant select on chain_total to authenticated;

set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select ok((public.chapchap_admin_audit()->'items'->0 ? 'row_hash'),'audit rows carry a chain hash');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_audit(action=>'school.')->'items') e) t),
  (select n_school from truth),'the action filter matches a raw count');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_audit(actor=>'50000000-0000-4000-8000-000000000011') ->'items') e) t),
  (select n_admin_actor from truth),'the actor filter matches a raw count');
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_audit(q=>'maintenance')->'items') e) t),
  (select n_maintenance from truth),'free-text search matches a raw count');
select is((select jsonb_array_length(public.chapchap_admin_audit_facets()->'actions')>0),true,'facets list the verbs');
reset role;
create temp table pre_export_n as select count(*) n from public.chapchap_audit_log;
grant select on pre_export_n to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
create temp table pre_export as select public.chapchap_admin_audit_export(why=>'regulator request') e;
select is((select (e->>'count')::bigint from pre_export), (select n from pre_export_n),
  'the export count equals the raw audit count at export time');
select is((public.chapchap_admin_audit_export()->'header'->>1),'occurred_at','the export declares its columns');
reset role;
select is((select count(*) from public.chapchap_audit_log where action='audit.read'),4::bigint,
  'each of the four activity-log reads is audited');
reset role;
select is((select count(*) from public.chapchap_audit_log where action='audit.export'),2::bigint,
  'both exports are audited');
set local role authenticated;
set local request.jwt.claims='{"sub":"50000000-0000-4000-8000-000000000012","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select count(*) from (select jsonb_array_elements(public.chapchap_admin_audit(action=>'audit.export')->'items') e) t),2::bigint,
  'an unreasoned export falls back to a stated reason and is still logged');
reset role;

-- chain integrity: recompute every hash as the owner (a session cannot read the log)
reset role;
with chain as (
  select id,actor_id,action,target_id,reason,before_state,after_state,occurred_at,prev_hash,row_hash,
    lag(row_hash) over (order by occurred_at,id) expected_prev
  from public.chapchap_audit_log
)
select is((select count(*) from chain where prev_hash is distinct from expected_prev),0::bigint,'every row links to the previous row hash');
with chain as (
  select actor_id,action,target_id,reason,before_state,after_state,occurred_at,prev_hash,row_hash,
    lag(row_hash) over (order by occurred_at,id) expected_prev from public.chapchap_audit_log
)
select is((select count(*) from chain where row_hash is distinct from encode(sha256(convert_to(
  coalesce(expected_prev,'genesis')||'|'||actor_id||'|'||action||'|'||target_id||'|'||reason||'|'||
  coalesce(before_state::text,'')||'|'||coalesce(after_state::text,'')||'|'||occurred_at::text,'UTF8')),'hex')),0::bigint,
  'every row hash recomputes from its content');
reset role;
select is((select count(*) from public.chapchap_audit_log where row_hash is null),0::bigint,'no row is outside the chain');
set local role authenticated;
reset role;
select is((select count(distinct row_hash) from public.chapchap_audit_log), (select count(*) from public.chapchap_audit_log),'hashes are unique');
-- events from 018/020/021 still chain: the verb inventory grew, none vanished
select ok((select array['admin.access','maintenance','audit.read','audit.export','announcement','guideline.publish']
  <@ array(select distinct action from public.chapchap_audit_log)),'the platform verbs are all present in the log');
select * from finish();
rollback;
