begin;
select plan(7);
select has_function('public','chapchap_admin_whoami',array[]::text[],'identity RPC exists');
select is((select count(*) from pg_proc p, aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where p.oid='public.chapchap_admin_whoami()'::regprocedure and a.grantee=0),0::bigint,'no PUBLIC execute');
select ok(has_function_privilege('authenticated','public.chapchap_admin_whoami()','execute'),'signed-in session may execute');
insert into auth.users(id) values('19000000-0000-4000-8000-000000000001');
insert into public.chapchap_networks values('29000000-0000-4000-8000-000000000000','Identity test network');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('29000000-0000-4000-8000-000000000001','Identity school','29000000-0000-4000-8000-000000000000','.ident');
set local role authenticated;
set local request.jwt.claims='{"sub":"19000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select * from public.chapchap_admin_dm('50000000-0000-4000-8000-000000000001','test')$$,'42501',null,'non-staff session denied on a console command');
set local role authenticated;
select is(public.chapchap_admin_whoami(),null::jsonb,'non-staff identity returns null');
reset role;
insert into public.chapchap_admins(user_id,role) values('19000000-0000-4000-8000-000000000001','moderator');
insert into public.chapchap_admin_schools values('19000000-0000-4000-8000-000000000001','29000000-0000-4000-8000-000000000001');
set local role authenticated;
set local request.jwt.claims='{"sub":"19000000-0000-4000-8000-000000000001","aal":"aal1","amr":[{"method":"password"}]}';
select is(public.chapchap_admin_whoami(),null::jsonb,'staff without TOTP AAL2 returns null');
set local request.jwt.claims='{"sub":"19000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"totp"}]}';
reset role;
set local role authenticated;
select is(public.chapchap_admin_whoami(),jsonb_build_object('role','moderator','schools',
  jsonb_build_array('29000000-0000-4000-8000-000000000001')),'verified staff gets role and schools');
select * from finish();
rollback;
