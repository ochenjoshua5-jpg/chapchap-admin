-- 020 moderation surfaces. Run as migration owner on a disposable database.
begin;
set local search_path=public,extensions;
select plan(101);
do $$ begin if to_regnamespace('extensions') is not null then grant usage on schema extensions to authenticated, anon; end if; end $$;

-- ------------------------------------------------------------------ fixtures
insert into auth.users(id) select ('20000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,9) i;
insert into public.chapchap_networks values ('21000000-0000-4000-8000-000000000000','020 network');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('21000000-0000-4000-8000-00000000000a','020 A','21000000-0000-4000-8000-000000000000','.020a'),
 ('21000000-0000-4000-8000-00000000000b','020 B','21000000-0000-4000-8000-000000000000','.020b');
insert into public.chapchap_profiles(id,school_id,handle,display_name) values
 ('20000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-00000000000a','stu.a','Student A'),
 ('20000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-00000000000b','stu.b','Student B'),
 ('20000000-0000-4000-8000-000000000003','21000000-0000-4000-8000-00000000000a','stu.c','Student C'),
 ('20000000-0000-4000-8000-000000000007','21000000-0000-4000-8000-00000000000b','stu.d','Student D'),
 ('20000000-0000-4000-8000-000000000004','21000000-0000-4000-8000-00000000000a','mod.a','Moderator A'),
 ('20000000-0000-4000-8000-000000000005','21000000-0000-4000-8000-00000000000a','adm','Admin'),
 ('20000000-0000-4000-8000-000000000006','21000000-0000-4000-8000-00000000000a','root','Super admin'),
 ('20000000-0000-4000-8000-000000000008','21000000-0000-4000-8000-00000000000a','stu.e','Student E'),
 ('20000000-0000-4000-8000-000000000009','21000000-0000-4000-8000-00000000000b','stu.f','Student F');
insert into public.chapchap_admins values
 ('20000000-0000-4000-8000-000000000004','moderator',true),
 ('20000000-0000-4000-8000-000000000005','admin',true),
 ('20000000-0000-4000-8000-000000000006','super_admin',true);
insert into public.chapchap_admin_schools values
 ('20000000-0000-4000-8000-000000000004','21000000-0000-4000-8000-00000000000a');

insert into public.chapchap_posts(id,author_id,body,record) values
 ('22000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','first post',
  '{"$type":"app.chapchap.feed.post","ref":{"$link":"abc"}}'),
 ('22000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','school B post',null),
 ('22000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','a comment',null);
update public.chapchap_posts set root_id='22000000-0000-4000-8000-000000000001' where id='22000000-0000-4000-8000-000000000003';
insert into public.chapchap_posts(author_id,body) select ('20000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'bulk '||i
  from generate_series(1,30) i where i in (1,3);

insert into public.chapchap_blobs(id,content_type,size,path,bytes,owner_id) values
 ('23000000-0000-4000-8000-000000000001','image/jpeg',3,'20000000-0000-4000-8000-000000000001/abc.jpg','abc','20000000-0000-4000-8000-000000000001'),
 ('23000000-0000-4000-8000-000000000002','image/jpeg',3,'20000000-0000-4000-8000-000000000002/def.jpg','def','20000000-0000-4000-8000-000000000002');

insert into public.chapchap_chat_convos(id,school_id,member_a,member_b,rev) values
 ('24000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-00000000000a',
  '20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003',2);
insert into public.chapchap_chat_members(convo_id,user_id) values
 ('24000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
 ('24000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003');
insert into public.chapchap_chat_messages(id,convo_id,sender_id,rev,text) values
 ('25000000-0000-4000-8000-000000000001','24000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',1,'hello one'),
 ('25000000-0000-4000-8000-000000000002','24000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003',2,'reply two');

insert into public.chapchap_reports(id,reporter_id,subject_id,post_id,reason) values
 ('26000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001',
  '22000000-0000-4000-8000-000000000001','harassment'),
 ('26000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',
  null,'cross-school report');

-- ------------------------------------------------------------------ ACL: no mobile path
create temp table newcalls as select p.proname,
  format('select public.%I(%s)',p.proname,(select string_agg('null::'||typ::regtype,',' order by pos)
    from unnest(p.proargtypes) with ordinality u(typ,pos))) stmt
  from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
   ('chapchap_admin_users','chapchap_admin_user','chapchap_admin_profile_edit','chapchap_admin_posts',
    'chapchap_admin_post','chapchap_admin_post_detail','chapchap_admin_blobs','chapchap_admin_media','chapchap_admin_reports',
    'chapchap_admin_report','chapchap_admin_report_assign','chapchap_admin_conversations',
    'chapchap_admin_conversation','chapchap_admin_message','chapchap_admin_conversation_participants',
    'chapchap_admin_dm_export','chapchap_admin_oversight_audit');
grant select on newcalls to anon,authenticated;
select is((select count(*) from newcalls),17::bigint,'new RPC inventory');
set local role anon;
select throws_ok(stmt,'42501',null,'anon denied: '||proname) from newcalls;
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok(stmt,'42501',null,'student denied: '||proname) from newcalls;
reset role;
set local role authenticated;

-- ------------------------------------------------------------------ users (moderator, school A only)
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select jsonb_array_length((public.chapchap_admin_users())->'items')),6,
  'moderator user list is limited to the assigned school');
select ok(not exists(select from jsonb_array_elements((public.chapchap_admin_users(q=>'stu.b'))->'items') e
  where e->>'handle'='stu.b'),'search cannot reveal another school');
select throws_ok($$select public.chapchap_admin_user('20000000-0000-4000-8000-000000000002')$$,'42501',null,
  'moderator cannot open a cross-school user');
select is((select (public.chapchap_admin_user('20000000-0000-4000-8000-000000000001'))->'profile'->>'handle'),
  'stu.a','moderator reads own-school user detail');
select is((select jsonb_array_length((public.chapchap_admin_user('20000000-0000-4000-8000-000000000001'))->'recent_posts')),
  3,'user detail includes recent posts');
select is((select count(*) from jsonb_array_elements((public.chapchap_admin_user('20000000-0000-4000-8000-000000000001'))->'recent_reports')),
  2::bigint,'user detail includes reports both ways');
select is((select jsonb_array_length((public.chapchap_admin_users(page_size=>2))->'items')),2,'page size honoured');
select isnt((public.chapchap_admin_users(page_size=>2))->>'next',null,'cursor returned when more pages exist');
select is((select jsonb_array_length((public.chapchap_admin_users(
  cursor=>(public.chapchap_admin_users(page_size=>2))->>'next', page_size=>2))->'items')),2,'cursor walks to the next page');
select is((select count(*) from jsonb_array_elements((public.chapchap_admin_users(state=>'banned'))->'items')),0::bigint,
  'state filter works');
select throws_ok($$select public.chapchap_admin_profile_edit('20000000-0000-4000-8000-000000000001','','d','cleanup')$$,
  'P0001',null,'empty display name rejected');
select lives_ok($$select public.chapchap_admin_profile_edit('20000000-0000-4000-8000-000000000001','Student A2',null,'typo fix')$$,
  'moderator edits display name in scope');
select lives_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000003','block','interaction abuse')$$,
  'moderator blocks a student in scope');
select throws_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000002','block','cross school')$$,'42501',null,
  'moderator cannot block outside the assigned school');
select lives_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000001','warn','first warning')$$,
  'moderator warns a student in scope');
select throws_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000001','clear_warning','moderator cleanup')$$,
  '42501',null,'only an admin may clear a warning');
select throws_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000001','ban','moderator escalation')$$,
  '42501',null,'only an admin may ban');
select lives_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000008','suspend','brief cool-off',now()+interval '12 hours')$$,
  'moderator suspends for less than a day');
select throws_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000008','suspend','long cool-off',now()+interval '30 days')$$,
  '42501',null,'a suspension longer than 24h needs an admin');
select throws_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000008','suspend','no expiry',null)$$,
  'P0001',null,'a suspension needs a future expiry');
select throws_ok($$select public.chapchap_admin_profile('20000000-0000-4000-8000-000000000008','unsuspend','moderator lift')$$,
  '42501',null,'only an admin lifts a suspension');
reset role;
update cc_private.chapchap_profiles set suspended_until=null where id='20000000-0000-4000-8000-000000000008';
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
reset role;
set local role authenticated;

-- read-only effects of the edit and the block, checked as the migration owner
reset role;
select is((select display_name from public.chapchap_profiles where id='20000000-0000-4000-8000-000000000001'),'Student A2',
  'profile edit persisted to the mobile projection');
reset role;
select is((select count(*) from public.chapchap_audit_log where action='profile.edit'),1::bigint,'profile edit audited once');
set local role authenticated;
reset role;
select is((select count(*) from public.chapchap_audit_log where action='profile.block'),1::bigint,'block audited once');

-- a blocked account keeps read access but loses every write, including definer paths
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated"}';
select isnt((select count(*) from public.chapchap_posts),0::bigint,'blocked student can still read');
select throws_ok($$insert into public.chapchap_post_likes(actor_id,post_id) values(auth.uid(),'22000000-0000-4000-8000-000000000001')$$,
  '42501',null,'blocked student cannot write');
select throws_ok($$select public.chapchap_chat_send_message('24000000-0000-4000-8000-000000000001','{"text":"x"}')$$,'42501',null,
  'blocked student cannot use the definer chat path');
reset role;
set local role authenticated;

-- ------------------------------------------------------------------ posts & media
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select jsonb_array_length((public.chapchap_admin_posts())->'items')),4,'moderator sees only in-scope posts');
select is((select jsonb_array_length((public.chapchap_admin_posts(kind=>'comments'))->'items')),1,'kind filter isolates comments');
select lives_ok($$select public.chapchap_admin_post('22000000-0000-4000-8000-000000000003','hide','off topic')$$,
  'moderator hides a comment in scope');
select throws_ok($$select public.chapchap_admin_post('22000000-0000-4000-8000-000000000003','delete','moderator removal')$$,
  '42501',null,'only an admin may delete a post');
select throws_ok($$select public.chapchap_admin_post('22000000-0000-4000-8000-000000000003','feature','moderator pick')$$,
  '42501',null,'only an admin may feature a post');
select lives_ok($$select public.chapchap_admin_post('22000000-0000-4000-8000-000000000003','unhide','appeal upheld')$$,
  'moderator unhides a comment');
select is((select jsonb_array_length((public.chapchap_admin_posts(state=>'reported'))->'items')),1,'reported filter works');
select throws_ok($$select public.chapchap_admin_post_detail('22000000-0000-4000-8000-000000000002')$$,'42501',null,
  'moderator cannot inspect a cross-school post');
select lives_ok($$select public.chapchap_admin_post_detail('22000000-0000-4000-8000-000000000001')$$,'in-scope post context read');
select throws_ok($$select public.chapchap_admin_blobs()$$,'42501','admin access denied','media inventory is global-only');
reset role;
set local role authenticated;

set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.chapchap_blobs),2::bigint,'media visible in network before moderation');
reset role;
set local role authenticated;

set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000005","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select jsonb_array_length((public.chapchap_admin_blobs())->'items')),2,'admin sees all media');
select lives_ok($$select public.chapchap_admin_media('23000000-0000-4000-8000-000000000001','hide','explicit image')$$,
  'admin hides a blob');
reset role;
set local role authenticated;
reset role;
select is((select count(*) from public.chapchap_audit_log where action='media.hide'),1::bigint,'media hide audited once');

set local role authenticated;
select is((select count(*) from public.chapchap_blobs where id='23000000-0000-4000-8000-000000000001'),0::bigint,
  'hidden media disappears for the mobile app');
select is((select count(*) from public.chapchap_blobs),0::bigint,'blob from another school is not visible to this student');
reset role;
set local role authenticated;

-- ------------------------------------------------------------------ reports & accountability
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select jsonb_array_length((public.chapchap_admin_reports())->'items')),1,'moderator sees only single-school reports');
select is((select count(*) from jsonb_array_elements((public.chapchap_admin_report('26000000-0000-4000-8000-000000000001'))->'context')),
  1::bigint,'report context includes the thread');
select throws_ok($$select public.chapchap_admin_report('26000000-0000-4000-8000-000000000002')$$,'42501',null,
  'mixed-school report hidden from moderator');
select lives_ok($$select public.chapchap_admin_report_assign('26000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000004','taking this')$$,'moderator assigns an in-scope report');
select throws_ok($$select public.chapchap_admin_report_assign('26000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001','bad assignee')$$,'P0001',null,'non-staff assignee rejected');
reset role;
select is((select status from public.chapchap_reports where id='26000000-0000-4000-8000-000000000001'),'under_review',
  'assignment moves the report under review');
reset role;
select is((select count(*) from public.chapchap_audit_log where action='report.assign'),1::bigint,'assignment audited once');

-- ------------------------------------------------------------------ message oversight
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000004","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select public.chapchap_admin_conversations()$$,'42501','admin access denied','moderator cannot list conversations');
reset role;
set local role authenticated;

set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000005","aal":"aal2","amr":[{"method":"totp"}]}';
select is((select jsonb_array_length((public.chapchap_admin_conversations())->'items')),1,'admin lists conversations');
select throws_ok($$select public.chapchap_admin_conversation('24000000-0000-4000-8000-000000000001',' ')$$,
  'P0001',null,'blank oversight reason rejected');
select ok(jsonb_typeof(public.chapchap_admin_dm_export('24000000-0000-4000-8000-000000000001','evidence pack'))='object',
  'export returns a manifest');
select lives_ok($$select public.chapchap_admin_message('25000000-0000-4000-8000-000000000001','hide','harassment')$$,
  'admin hides a message');
reset role;
set local role authenticated;

reset role;
select is((select count(*) from public.chapchap_audit_log where action='dm.message.hide'),1::bigint,'message hide audited once');
set local role authenticated;
reset role;
select ok((select after_state ? 'convo_id' from public.chapchap_audit_log where action='dm.message.hide'),'audit names the conversation');
set local role authenticated;
reset role;
select is((select count(*) from public.chapchap_audit_log where action='dm.export'),1::bigint,'export audited as its own action');
set local role authenticated;
reset role;
select is((select count(*) from public.chapchap_audit_log where action='dm.read'),0::bigint,'export is not double-logged as a read');
set local role authenticated;
reset role;
select is((select count(*) from public.chapchap_audit_log where action='dm.conversation'),0::bigint,'rejected metadata read is not audited');

set local role authenticated;
select is((select string_agg(distinct e->>'action',',' order by e->>'action')
  from jsonb_array_elements(public.chapchap_admin_oversight_audit(50)) e),'dm.export,dm.message.hide',
  'oversight audit lists exactly the private-data actions so far');
reset role;
set local role authenticated;
reset role;
select is((select count(*) from public.chapchap_audit_log where action='dm.audit.read'),1::bigint,'reading the audit is itself audited');

set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.chapchap_chat_messages where id='25000000-0000-4000-8000-000000000001'),0::bigint,
  'moderator-hidden message disappears for participants');
select is((select count(*) from public.chapchap_chat_messages),1::bigint,'other messages remain');
reset role;
set local role authenticated;

-- ------------------------------------------------------------------ integrity
set local role authenticated;
set local request.jwt.claims='{"sub":"20000000-0000-4000-8000-000000000005","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok('delete from public.chapchap_audit_log','42501',null,'a console session cannot delete audit rows');
-- Prove the log's own trigger, as the owner, so the guarantee survives an ACL mistake.
reset role;
select throws_ok('delete from public.chapchap_audit_log','42501','immutable audit log','owner delete blocked by the immutability trigger');
select * from finish();
rollback;
