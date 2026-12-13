-- Run as the migration owner on a disposable database with pgTAP installed.
begin;
set local search_path=public,extensions;
select plan(92);
-- The gateway intentionally lacks general access to the extensions schema. Test-only pgTAP access.
do $$ begin if to_regnamespace('extensions') is not null then grant usage on schema extensions to authenticated, anon; end if; end $$;
insert into auth.users(id) select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,7) i;
insert into public.chapchap_networks values ('20000000-0000-4000-8000-000000000000','Test network 018');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('20000000-0000-4000-8000-000000000001','018 A','20000000-0000-4000-8000-000000000000','.018a'),
 ('20000000-0000-4000-8000-000000000002','018 B','20000000-0000-4000-8000-000000000000','.018b');
insert into public.chapchap_profiles(id,school_id,handle) values
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','a.018a'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','b.018b'),
 ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','c.018a');
insert into public.chapchap_admins values
 ('10000000-0000-4000-8000-000000000004','super_admin',true),
 ('10000000-0000-4000-8000-000000000005','admin',true),
 ('10000000-0000-4000-8000-000000000006','moderator',true);
insert into public.chapchap_admin_schools values ('10000000-0000-4000-8000-000000000006','20000000-0000-4000-8000-000000000001');
insert into public.chapchap_posts(id,author_id,body,record) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','A','{"ref":{"$link":"bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','B',null),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','C',null);
insert into public.chapchap_blobs(owner_id,content_type,size,path,bytes) values
 ('10000000-0000-4000-8000-000000000001','image/png',0,'10000000-0000-4000-8000-000000000001/'||repeat('0',64)||'.png','');
insert into public.chapchap_reports(id,reporter_id,post_id,reason) values
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002','test');
insert into public.chapchap_chat_convos(id,school_id,member_a,member_b) values
 ('50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003');
insert into public.chapchap_chat_members(convo_id,user_id) select id,unnest(array[member_a,member_b]) from public.chapchap_chat_convos where id='50000000-0000-4000-8000-000000000001';
insert into public.chapchap_chat_messages(convo_id,sender_id,rev,text) values
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',1,'private fixture');

-- Invoke every overload as both exposed API roles, not just a sample ACL check.
create temp table calls as select proname,format('select public.%I(%s)',proname,
  (select string_agg('null::'||typ::regtype,',' order by pos) from unnest(proargtypes) with ordinality u(typ,pos))) stmt
  from pg_proc where pronamespace='public'::regnamespace and proname in ('chapchap_admin_access',
    'chapchap_admin_announcement','chapchap_admin_case','chapchap_admin_dm','chapchap_admin_maintenance',
    'chapchap_admin_post','chapchap_admin_profile','chapchap_admin_school_code')
  and proname||'('||oid::regprocedure::text||')' in (
    'chapchap_admin_access(chapchap_admin_access(uuid,text,boolean,uuid[],text))',
    -- 022 replaces this signature with a 6-argument version (title/kind).
    'chapchap_admin_announcement(chapchap_admin_announcement(uuid,text,text,uuid,text,text))',
    'chapchap_admin_case(chapchap_admin_case(uuid,text,text,text,text))',
    'chapchap_admin_dm(chapchap_admin_dm(uuid,text,bigint))',
    'chapchap_admin_maintenance(chapchap_admin_maintenance(boolean,text,text))',
    'chapchap_admin_post(chapchap_admin_post(uuid,text,text))',
    'chapchap_admin_profile(chapchap_admin_profile(uuid,text,text,timestamp with time zone))',
    'chapchap_admin_school_code(chapchap_admin_school_code(uuid,text,timestamp with time zone))');
grant select on calls to anon,authenticated;
select is((select count(*) from calls),8::bigint,'admin RPC inventory');
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select throws_ok(stmt,'42501',null,'anon denied: '||proname) from calls order by proname;
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok(stmt,'42501',null,'student JWT denied: '||proname) from calls order by proname;
select lives_ok('select * from public.chapchap_profiles','mobile wildcard remains readable');
select is((select count(*) from public.chapchap_posts),3::bigint,'network reads before moderation');
select is((select count(*) from public.chapchap_blobs),1::bigint,'media initially visible');
select lives_ok($$update public.chapchap_profiles set display_name='Alice' where id=auth.uid()$$,'permitted mobile profile update');
select throws_ok('update public.chapchap_posts set featured=true','42501',null,'no direct moderation write');
select throws_ok('delete from public.chapchap_posts','42501',null,'no physical post deletion');
reset role;
set local role authenticated;
select throws_ok(stmt,'42501','admin access denied','authenticated session rejects a student: '||proname) from calls order by proname;
set local request.jwt.claims='{}';
select throws_ok(stmt,'42501','admin access denied','authenticated session rejects a missing identity: '||proname) from calls order by proname;
select is((select count(*) from public.chapchap_chat_messages),0::bigint,
  'row-level security hides every conversation from a staff session that is not a participant');
select throws_ok('insert into public.chapchap_chat_messages(convo_id,sender_id,rev,text) values(''50000000-0000-4000-8000-000000000001'',auth.uid(),2,''raw'')','42501',null,
  'a console session cannot write chat rows directly (only through the guarded definer path)');
select throws_ok('update public.chapchap_audit_log set reason=null','42501',null,'a console session cannot update log');
select throws_ok('delete from public.chapchap_audit_log','42501',null,'a console session cannot delete log');
select throws_ok('truncate public.chapchap_audit_log','42501',null,'a console session cannot truncate log');
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000004","aal":"aal1"}';
select throws_ok($$select public.chapchap_admin_maintenance(true,'','test')$$,'42501',null,'super admin without MFA denied');
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000004","aal":"aal2","is_anonymous":true}';
select throws_ok($$select public.chapchap_admin_maintenance(true,'','test')$$,'42501',null,'anonymous identity with AAL2 denied');
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000006","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select public.chapchap_admin_profile('10000000-0000-4000-8000-000000000002','warn','test')$$,'42501',null,'cross-school profile denied');
select throws_ok($$select public.chapchap_admin_post('30000000-0000-4000-8000-000000000002','hide','test')$$,'42501',null,'cross-school post denied');
select throws_ok($$select public.chapchap_admin_case('40000000-0000-4000-8000-000000000001','report','resolved','reviewed','test')$$,'42501',null,'mixed-school report denied');
select throws_ok($$select public.chapchap_admin_dm('50000000-0000-4000-8000-000000000001','test')$$,'42501',null,'moderator DM denied');
select throws_ok($$select public.chapchap_admin_profile('10000000-0000-4000-8000-000000000001','suspend','test',now()+interval '2 days')$$,'42501',null,'moderator cannot impose long suspension');
select throws_ok($$select public.chapchap_admin_access('10000000-0000-4000-8000-000000000006','admin',true,'{}','test')$$,'42501',null,'moderator cannot self-promote');
select lives_ok($$select public.chapchap_admin_post('30000000-0000-4000-8000-000000000001','hide','test')$$,'own school moderation allowed');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000003"}';
select is((select count(*) from public.chapchap_chat_messages),1::bigint,'ordinary participant still sees own chat');
select is((select display_name from public.chapchap_profiles where handle='a.018a'),'Alice','active profile edit persisted');
select is((select count(*) from public.chapchap_posts),2::bigint,'hidden post disappears');
select is((select count(*) from public.chapchap_blobs),0::bigint,'hidden CID media disappears');
select throws_ok($$insert into public.chapchap_post_likes(actor_id,post_id) values(auth.uid(),'30000000-0000-4000-8000-000000000001')$$,'42501',null,'cannot like hidden post');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000005","aal":"aal2","amr":[{"method":"totp"}]}';
select is(public.chapchap_admin_dm('50000000-0000-4000-8000-000000000001','investigation')->0->>'text','private fixture','global admin DM read');
select throws_ok($$select public.chapchap_admin_dm('50000000-0000-4000-8000-000000000001',' ')$$,'P0001',null,'blank DM reason rejected');
reset role;
select is((select count(*) from public.chapchap_audit_log where target_id='50000000-0000-4000-8000-000000000001'),1::bigint,'one DM read logged before next action');
set local role authenticated;
select public.chapchap_admin_case('40000000-0000-4000-8000-000000000001','report','dismissed','reviewed','test');
select public.chapchap_admin_profile('10000000-0000-4000-8000-000000000002','ban','test');
select public.chapchap_admin_profile('10000000-0000-4000-8000-000000000003','suspend','test',now()+interval '1 day');
select public.chapchap_admin_post('30000000-0000-4000-8000-000000000001','delete','test');
select public.chapchap_admin_post('30000000-0000-4000-8000-000000000001','unhide','test');
select lives_ok($$select public.chapchap_admin_announcement(null,'announcement','test')$$,'publish notice');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000002"}';
select throws_ok($$insert into public.chapchap_posts(author_id,body) values(auth.uid(),'test')$$,'42501',null,'banned post denied');
select throws_ok($$insert into public.chapchap_preferences(profile_id,key,value) values(auth.uid(),'test','{}')$$,'42501',null,'banned preferences denied');
select throws_ok($$insert into public.chapchap_notifications(actor_id,recipient_id,kind) values(auth.uid(),auth.uid(),'test')$$,'42501',null,'banned notification denied');
select throws_ok($$select public.chapchap_chat_put_declaration('all')$$,'42501',null,'banned definer chat write denied');
select throws_ok($$insert into public.chapchap_post_likes(actor_id,post_id) values(auth.uid(),'30000000-0000-4000-8000-000000000003')$$,'42501',null,'banned like denied');
select throws_ok($$insert into public.chapchap_reports(reporter_id,subject_id,reason) values(auth.uid(),auth.uid(),'test')$$,'42501',null,'banned report denied');
select is_empty($$update public.chapchap_profiles set display_name='bad' where id=auth.uid() returning id$$,'banned profile update changes no rows');
select is((select count(*) from public.chapchap_posts),0::bigint,'banned account sees no posts');
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000003"}';
select throws_ok($$select * from public.chapchap_chat_send_message('50000000-0000-4000-8000-000000000001','{"text":"test"}')$$,'42501',null,'suspended send denied');
select throws_ok($$insert into public.chapchap_posts(author_id,body) values(auth.uid(),'test')$$,'42501',null,'suspended post denied');
select is((select count(*) from public.chapchap_posts),1::bigint,'deleted post and banned content disappear; suspension permits reads');
select is((select count(*) from public.chapchap_profiles),2::bigint,'banned profile invisible');
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000001"}';
select lives_ok($$insert into public.chapchap_appeals(report_id,appellant_id,body) values('40000000-0000-4000-8000-000000000001',auth.uid(),'please review')$$,'reporter can appeal closed case');
reset role;
-- The appeal body is the appellant's private record, so the id is read as the owner
-- and handed to the console command; a staff session cannot select it directly.
create temp table appeal018 as select id from public.chapchap_appeals
  where appellant_id='10000000-0000-4000-8000-000000000001';
grant select on appeal018 to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select public.chapchap_admin_access('10000000-0000-4000-8000-000000000007','admin',true,'{}','provision');
select public.chapchap_admin_maintenance(true,'maintenance','test');
select is(jsonb_array_length(public.chapchap_admin_dm('50000000-0000-4000-8000-000000000001','investigation')),1,'super admin DM read');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000001"}';
select throws_ok($$select * from public.chapchap_chat_send_message('50000000-0000-4000-8000-000000000001','{"text":"test"}')$$,'42501',null,'maintenance denies definer chat send');
select throws_ok($$insert into public.chapchap_posts(author_id,body) values(auth.uid(),'test')$$,'42501',null,'maintenance denies active user writes');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select public.chapchap_admin_case((select id from appeal018),'appeal','upheld','reviewed','test');
select public.chapchap_admin_maintenance(false,'','test');
-- The log's protection is the trigger, and the trigger must be proven as the owner;
-- a mere session has no DELETE grant at all.
reset role;
select throws_ok('delete from public.chapchap_audit_log','42501','immutable audit log','immutability trigger stops accidental owner deletion');
select ok(not exists(select from public.chapchap_access_config where universal_code_enabled or universal_code_hash is not null),'universal seed retired');
-- Separate statements: the STABLE validator must see a new statement snapshot.
-- A test-local GUC simulates the one-time caller; never print the secret.
insert into auth.users(id) values('10000000-0000-4000-8000-000000000008');
set local role authenticated;
do $$ begin
  perform set_config('test.code',public.chapchap_admin_school_code('20000000-0000-4000-8000-000000000001','rotate',now()+interval '1 day'),true);
end $$;
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000008"}';
set local role authenticated;
select is((select handle from public.chapchap_enroll('20000000-0000-4000-8000-000000000001','new.018a',current_setting('test.code'))),'new.018a','legacy enrollment returns mobile profile');
select lives_ok($$insert into public.chapchap_posts(author_id,body) values(auth.uid(),'ordinary write')$$,'unsanctioned write allowed');
reset role;
select is(public.chapchap_access_code_status('20000000-0000-4000-8000-000000000001',current_setting('test.code')),'accepted','one-time secret works with 016');
set local request.jwt.claims='{"sub":"10000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select is(public.chapchap_admin_school_code('20000000-0000-4000-8000-000000000001','revoke',null),null::text,'revoke returns no plaintext');
reset role;
select isnt(public.chapchap_access_code_status('20000000-0000-4000-8000-000000000001',current_setting('test.code')),'accepted','revoked code no longer valid');
reset role;
select ok(not exists(select from public.chapchap_audit_log where action='school.code' and after_state- 'configured'-'expires'<>'{}'),'no code material logged');
select ok(not exists(select from public.chapchap_audit_log where action='dm.read' and after_state::text like '%private fixture%'),'no DM bodies logged');
-- Fail closed even when the action itself would have succeeded.
alter table public.chapchap_audit_log add constraint simulate_failure check(false) not valid;
select throws_ok($$select public.chapchap_admin_profile('10000000-0000-4000-8000-000000000001','warn','test')$$,'23514',null,'audit failure aborts change');
select ok(not (select warned from cc_private.chapchap_profiles where handle='a.018a'),'no partially applied warning');
select throws_ok($$select public.chapchap_admin_dm('50000000-0000-4000-8000-000000000001','test')$$,'23514',null,'audit failure prevents DM return');
select ok(exists(select from public.chapchap_audit_log where action='profile.ban'
  and target_id='10000000-0000-4000-8000-000000000002' and actor_id='10000000-0000-4000-8000-000000000005'
  and before_state->>'banned'='false' and after_state->>'banned'='true' and occurred_at is not null),'audit captures actor, target, before, after and time');
select results_eq($$select action,count(*) from public.chapchap_audit_log where actor_id::text like '10000000-0000-4000-8000-00000000000%' group by action order by action collate "C"$$,
  $$select * from (values ('admin.access',1::bigint),('announcement',1),('appeal.decision',1),('dm.read',2),('maintenance',2),('post.delete',1),('post.hide',1),('post.unhide',1),('profile.ban',1),('profile.suspend',1),('report.decision',1),('school.code',2)) t(verb,n) order by verb collate "C"$$,
  'exactly one audit per successful action including repeated reads, none for denied commands');
select * from finish();
rollback;
