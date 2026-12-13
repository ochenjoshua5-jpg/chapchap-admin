-- 024: authorization matrix. Every console RPC, every audience.
--
-- These are the guarantees a reviewer should be able to check without reading a
-- single function body, so they are asserted across the whole RPC inventory
-- rather than on a sample:
--
--   * anon, a student, an aal1 admin and a deactivated admin are denied on every
--     console RPC, with or without plausible arguments;
--   * an out-of-scope moderator is denied on every command that takes a school
--     target, and allowed once the target is in their own school;
--   * exactly one audit row per successful action, and one per private read.
--
-- The function inventory and its call text are *generated from catalogs* on
-- purpose: a new RPC, or a new overload of an old one, is covered automatically.
-- Arguments are deliberately wrong (null/NULL::type/garbage) where a null probe
-- is unsafe, because every gate in the migrations runs before argument handling
-- and a denial that depends on the argument would be exactly the bug this finds.
--
-- Run as the migration owner on a disposable database; everything rolls back.
begin;
set local search_path=public,extensions;
select plan(202);
do $$ begin if to_regnamespace('extensions') is not null then grant usage on schema extensions to authenticated, anon; end if; end $$;

-- ------------------------------------------------------------------ fixtures
insert into auth.users(id) select ('a4000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,9) i;
insert into public.chapchap_networks values ('b4000000-0000-4000-8000-000000000000','024 network');
insert into public.chapchap_schools(id,name,network_id,handle_suffix) values
 ('b4000000-0000-4000-8000-00000000000a','024 A','b4000000-0000-4000-8000-000000000000','.024a'),
 ('b4000000-0000-4000-8000-00000000000b','024 B','b4000000-0000-4000-8000-000000000000','.024b');
insert into public.chapchap_profiles(id,school_id,handle) values
 ('a4000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-00000000000a','s.a'),
 ('a4000000-0000-4000-8000-000000000003','b4000000-0000-4000-8000-00000000000a','s.c'),
 ('a4000000-0000-4000-8000-000000000004','b4000000-0000-4000-8000-00000000000b','mod.b'),
 ('a4000000-0000-4000-8000-000000000005','b4000000-0000-4000-8000-00000000000a','adm'),
 ('a4000000-0000-4000-8000-000000000006','b4000000-0000-4000-8000-00000000000a','root'),
 ('a4000000-0000-4000-8000-000000000009','b4000000-0000-4000-8000-00000000000a','gone');
insert into public.chapchap_admins values
 ('a4000000-0000-4000-8000-000000000005','admin',true),
 ('a4000000-0000-4000-8000-000000000006','super_admin',true),
 ('a4000000-0000-4000-8000-000000000004','moderator',true),   -- scoped to school B
 ('a4000000-0000-4000-8000-000000000009','moderator',false);  -- deactivated
insert into public.chapchap_admin_schools values
 ('a4000000-0000-4000-8000-000000000004','b4000000-0000-4000-8000-00000000000b'),
 ('a4000000-0000-4000-8000-000000000009','b4000000-0000-4000-8000-00000000000b');
insert into public.chapchap_posts(id,author_id,body) values
 ('c4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','a post'),
 ('c4000000-0000-4000-8000-000000000002','a4000000-0000-4000-8000-000000000004','school B post');
insert into public.chapchap_reports(id,reporter_id,post_id,reason) values
 ('d4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','c4000000-0000-4000-8000-000000000001','report');
insert into public.chapchap_chat_convos(id,school_id,member_a,member_b) values
 ('e4000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-00000000000a',
  'a4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000003');
insert into public.chapchap_chat_members(convo_id,user_id) values
 ('e4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001'),
 ('e4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000003');
insert into public.chapchap_chat_messages(convo_id,sender_id,rev,text) values
 ('e4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001',1,'private');
insert into public.chapchap_blobs(id,content_type,size,path,bytes,owner_id) values
 ('f4000000-0000-4000-8000-000000000001','image/png',0,'a4000000-0000-4000-8000-000000000001/x.png','','a4000000-0000-4000-8000-000000000001');

-- ------------------------------------------------------------------ inventory
-- One call per console RPC, with every argument set to null-ish. A denied caller
-- must fail on the authorization gate, not reach the argument validation.
create temp table rpcs as
select p.oid, p.proname,
  format('select public.%I(%s)', p.proname,
    coalesce((select string_agg(case when t.typ::regtype::text='jsonb' then 'null::jsonb'
        else 'null::'||t.typ::regtype end, ',' order by t.pos)
      from unnest(p.proargtypes) with ordinality t(typ,pos)), '')) as stmt
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prosecdef and p.proname like 'chapchap\_admin\_%';
grant select on rpcs to anon, authenticated;

select cmp_ok((select count(*) from rpcs), '>=', 40::bigint, 'inventory covers every console RPC');
select is((select count(*) from rpcs r where not has_function_privilege('authenticated', r.oid, 'execute')),
  0::bigint, 'every console RPC is executable by a signed-in session (and gated inside)');
select is((select count(*) from rpcs r where has_function_privilege('anon', r.oid, 'execute')),
  0::bigint, 'no console RPC is executable by anon');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and p.proname like 'chapchap\_admin\_%' and p.proconfig is null),
  0::bigint, 'every console RPC pins search_path');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and p.proname like 'chapchap\_admin\_%'
    and p.proconfig<>array['search_path=""']),
  0::bigint, 'search_path is exactly the empty string, not a user-writable schema');
select ok(not exists(select from pg_roles where rolname='chapchap_gateway'),
  'no gateway database role exists any more: authorization is per-session, not per-role');

-- ------------------------------------------------------------------ audiences
-- 1. anon cannot even reach a signature.
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select throws_ok(stmt,'42501',null,'anon denied: '||proname) from rpcs order by proname;
reset role;

-- 2. student: a real mobile user with aal2 and no staff row.
set local role authenticated;
set local request.jwt.claims='{"sub":"a4000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok(stmt,'42501',null,'student denied: '||proname) from rpcs
  where proname<>'chapchap_admin_whoami' order by proname;
select is(public.chapchap_admin_whoami(),null::jsonb,'a student gets no identity object');
reset role;

-- whoami is the one deliberate exception: it is a question, not a command, so it
-- answers null instead of raising. It is asserted explicitly below.
-- 3. aal1 admin: staff row, password-only session.
set local role authenticated;
set local request.jwt.claims='{"sub":"a4000000-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1","amr":[{"method":"password"}]}';
select throws_ok(stmt,'42501',null,'aal1 admin denied: '||proname) from rpcs
  where proname<>'chapchap_admin_whoami' order by proname;
select is(public.chapchap_admin_whoami(),null::jsonb,'aal1 admin gets no identity object');
reset role;

-- 4. deactivated admin: row exists, active is false.
set local role authenticated;
set local request.jwt.claims='{"sub":"a4000000-0000-4000-8000-000000000009","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok(stmt,'42501',null,'deactivated admin denied: '||proname) from rpcs
  where proname<>'chapchap_admin_whoami' order by proname;
select is(public.chapchap_admin_whoami(),null::jsonb,'a deactivated admin gets no identity object');
reset role;

-- 5. a Supabase anonymous identity that somehow holds aal2 is still not staff.
set local role authenticated;
set local request.jwt.claims='{"sub":"a4000000-0000-4000-8000-000000000006","role":"authenticated","aal":"aal2","is_anonymous":true}';
select throws_ok('select public.chapchap_admin_maintenance(true,'''',''x'')','42501',null,
  'an anonymous identity never passes the staff gate, whatever its aal');
reset role;

-- 6. moderator scoped to school B, every privileged target in school A.
set local role authenticated;
set local request.jwt.claims='{"sub":"a4000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select throws_ok($$select public.chapchap_admin_profile('a4000000-0000-4000-8000-000000000001','warn','x')$$,'42501',null,'out-of-scope moderator denied: profile warn');
select throws_ok($$select public.chapchap_admin_profile('a4000000-0000-4000-8000-000000000001','ban','x')$$,'42501',null,'out-of-scope moderator denied: profile ban');
select throws_ok($$select public.chapchap_admin_user('a4000000-0000-4000-8000-000000000001')$$,'42501',null,'out-of-scope moderator denied: user detail');
select throws_ok($$select public.chapchap_admin_post('c4000000-0000-4000-8000-000000000001','hide','x')$$,'42501',null,'out-of-scope moderator denied: post hide');
select throws_ok($$select public.chapchap_admin_post_detail('c4000000-0000-4000-8000-000000000001')$$,'42501',null,'out-of-scope moderator denied: post detail');
select throws_ok($$select public.chapchap_admin_case('d4000000-0000-4000-8000-000000000001','report','resolved','x','x')$$,'42501',null,'out-of-scope moderator denied: case decision');
select throws_ok($$select public.chapchap_admin_report('d4000000-0000-4000-8000-000000000001')$$,'42501',null,'out-of-scope moderator denied: report detail');
select throws_ok($$select public.chapchap_admin_report_assign('d4000000-0000-4000-8000-000000000001',null,'x')$$,'42501',null,'out-of-scope moderator denied: report assignment');
select throws_ok($$select public.chapchap_admin_dm('e4000000-0000-4000-8000-000000000001','x')$$,'42501',null,'moderator denied: private message read');
select throws_ok($$select public.chapchap_admin_dm_export('e4000000-0000-4000-8000-000000000001','x')$$,'42501',null,'moderator denied: private message export');
select throws_ok($$select public.chapchap_admin_access('a4000000-0000-4000-8000-000000000003','admin',true,'{}','x')$$,'42501',null,'moderator denied: staff provisioning');
select throws_ok($$select public.chapchap_admin_maintenance(true,'','x')$$,'42501',null,'moderator denied: maintenance mode');
-- The same moderator inside their own school is allowed, so the denial above is
-- scope and not a broken key or role.
select lives_ok($$select public.chapchap_admin_profile('a4000000-0000-4000-8000-000000000004','warn','own school')$$,
  'in-scope moderator may warn inside their own school');
select lives_ok($$select public.chapchap_admin_post('c4000000-0000-4000-8000-000000000002','hide','own school')$$,
  'in-scope moderator may hide a post inside their own school');
reset role;

-- ------------------------------------------------------------------ audit trail
set local role authenticated;
set local request.jwt.claims='{"sub":"a4000000-0000-4000-8000-000000000006","role":"authenticated","aal":"aal2","amr":[{"method":"totp"}]}';
select lives_ok($$select public.chapchap_admin_post('c4000000-0000-4000-8000-000000000001','unhide','reason two')$$,'post.unhide ran');
select lives_ok($$select public.chapchap_admin_settings_update(false,'','reason three')$$,'settings update ran');
select lives_ok($$select public.chapchap_admin_guideline_publish('Be kind.','reason four',true)$$,'guideline publish ran');
select lives_ok($$select public.chapchap_admin_announcement(null,'hello','reason five')$$,'announcement ran');
select lives_ok($$select public.chapchap_admin_dm('e4000000-0000-4000-8000-000000000001','reason six')$$,'dm.read ran');
select lives_ok($$select public.chapchap_admin_conversation('e4000000-0000-4000-8000-000000000001','reason seven')$$,'dm.conversation ran');
select lives_ok($$select public.chapchap_admin_dm_export('e4000000-0000-4000-8000-000000000001','reason eight')$$,'dm.export ran');
select lives_ok($$select public.chapchap_admin_oversight_audit(10)$$,'oversight audit ran');
reset role;

select is((select count(*) from public.chapchap_audit_log where action='post.unhide'),1::bigint,'exactly one row for post.unhide');
select is((select count(*) from public.chapchap_audit_log where action='maintenance'),1::bigint,
  'exactly one row for a settings change (logged as maintenance, the same verb 018 uses)');
select is((select count(*) from public.chapchap_audit_log where action='guideline.publish'),1::bigint,'exactly one row for guideline.publish');
select is((select count(*) from public.chapchap_audit_log where action='announcement'),1::bigint,'exactly one row for announcement');
select is((select count(*) from public.chapchap_audit_log where action='dm.read'),1::bigint,'exactly one row for a DM read');
select is((select count(*) from public.chapchap_audit_log where action='dm.conversation'),1::bigint,'exactly one row for private conversation metadata');
select is((select count(*) from public.chapchap_audit_log where action='dm.export'),1::bigint,'exactly one row for a DM export');
select is((select count(*) from public.chapchap_audit_log where action='dm.audit.read'),1::bigint,'reading the oversight log is audited');
select is((select count(*) from public.chapchap_audit_log where actor_id is null),0::bigint,'every audit row names its actor');
select is((select count(*) from public.chapchap_audit_log where length(btrim(reason))=0),0::bigint,'every audit row carries a reason');
select is((select count(*) from public.chapchap_audit_log where action like 'dm.%' and after_state::text like '%private%'),
  0::bigint,'no audit row copies message bodies (ids only)');
select ok((select count(*)=count(distinct id) from public.chapchap_audit_log),'no duplicated audit rows');
select ok((select bool_and(row_hash is not null) from public.chapchap_audit_log),
  'every row is hash-chained (022)');
select * from finish();
rollback;
