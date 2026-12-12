begin;
select plan(8);
select has_function('public','chapchap_admin_whoami',array[]::text[],'identity RPC exists');
select is((select count(*) from pg_proc p, aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where p.oid='public.chapchap_admin_whoami()'::regprocedure and a.grantee=0),0::bigint,'no PUBLIC execute');
select ok(has_function_privilege('chapchap_gateway','public.chapchap_admin_whoami()','execute'),'gateway may execute');
select ok(not has_function_privilege('authenticated','public.chapchap_admin_whoami()','execute'),'mobile session may not execute');
insert into auth.users(id) values('19000000-0000-4000-8000-000000000001');
insert into public.chapchap_networks values('29000000-0000-4000-8000-000000000000','Identity test network');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('29000000-0000-4000-8000-000000000001','Identity school','29000000-0000-4000-8000-000000000000','.ident');
set local role authenticated;
set local request.jwt.claims='{"sub":"19000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok('select public.chapchap_admin_whoami()','42501',null,'mobile role denied directly');
set local role chapchap_gateway;
select is(public.chapchap_admin_whoami(),null::jsonb,'non-staff identity returns null');
reset role;
insert into public.chapchap_admins(user_id,role) values('19000000-0000-4000-8000-000000000001','moderator');
insert into public.chapchap_admin_schools select '19000000-0000-4000-8000-000000000001',id from public.chapchap_schools limit 1;
set local role chapchap_gateway;
set local request.jwt.claims='{"sub":"19000000-0000-4000-8000-000000000001","aal":"aal1","amr":[{"method":"password"}]}';
select is(public.chapchap_admin_whoami(),null::jsonb,'staff without TOTP AAL2 returns null');
set local request.jwt.claims='{"sub":"19000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"totp"}]}';
reset role;
select is(public.chapchap_admin_whoami(),jsonb_build_object('role','moderator','schools',
  (select jsonb_agg(school_id order by school_id) from public.chapchap_admin_schools
   where user_id='19000000-0000-4000-8000-000000000001')),'verified staff gets role and schools');
select * from finish();
rollback;
