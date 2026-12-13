begin;
set local search_path=public,extensions;
select plan(6);
insert into auth.users(id) values('31000000-0000-4000-8000-000000000001'),('31000000-0000-4000-8000-000000000002');
insert into public.chapchap_networks values ('32000000-0000-4000-8000-000000000000','021 network');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('32000000-0000-4000-8000-00000000000a','021 A','32000000-0000-4000-8000-000000000000','.021a');
insert into public.chapchap_profiles(id,school_id,handle) values
 ('31000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-00000000000a','probe.stu'),
 ('31000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-00000000000a','probe.mod');
insert into public.chapchap_admins values ('31000000-0000-4000-8000-000000000002','moderator',true);
insert into public.chapchap_admin_schools values
 ('31000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-00000000000a');

select has_function('public','chapchap_admin_audit_probe',array['uuid','text','jsonb'],'probe audit RPC exists');
select ok(not has_function_privilege('anon','public.chapchap_admin_audit_probe(uuid,text,jsonb)','execute'),
  'anonymous visitors cannot write probe results');
select ok(has_function_privilege('authenticated','public.chapchap_admin_audit_probe(uuid,text,jsonb)','execute'),
  'a signed-in console session may record probe results');
set local role authenticated;
set local request.jwt.claims='{"sub":"31000000-0000-4000-8000-000000000002","aal":"aal2","amr":[{"method":"totp"}]}';
select lives_ok($$select public.chapchap_admin_audit_probe('31000000-0000-4000-8000-000000000001','verify ban',
  '{"canWrite":false,"visiblePosts":0}')$$,'scoped staff records a probe');
select throws_ok($$select public.chapchap_admin_audit_probe('31000000-0000-4000-8000-000000000001','x',null)$$,
  'P0001',null,'a null result is rejected');
reset role;
select results_eq($$select action, (after_state->>'canWrite')::boolean from public.chapchap_audit_log
  where action='enforcement.probe'$$,$$values ('enforcement.probe',false)$$,'probe outcome stored as evidence');
select * from finish();
rollback;
