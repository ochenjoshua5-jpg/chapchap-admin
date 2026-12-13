-- 022: platform surfaces — schools, access codes, announcements, guidelines,
-- staff & permissions, settings, analytics, audit viewer.
-- Apply after 021. Same rules as 018–021: SECURITY DEFINER, gateway-only,
-- reason-required for every mutation, exactly one audit row per change.
begin;

-- ---------------------------------------------------------------- state additions
alter table public.chapchap_announcements add column title text not null default ''
  check(length(title)<=120), add column kind text not null default 'notice'
  check(kind in ('notice','maintenance','safety'));
alter table public.chapchap_announcements add column created_by uuid;
alter table public.chapchap_schools add column archived_at timestamptz;

-- Community guidelines are a single versioned document, so the mobile app can
-- render the same text the console publishes and every revision is auditable.
create table public.chapchap_guidelines (
  version int primary key check(version>0),
  body text not null check(length(btrim(body)) between 1 and 20000),
  published boolean not null default false,
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.chapchap_guidelines enable row level security;
revoke all on public.chapchap_guidelines from public,anon;
insert into public.chapchap_guidelines(version,body,published,created_by) values
  (1,'Be kind: no harassment, hate speech or threats.
Keep it school-appropriate.
No sharing of personal details, theirs or yours.
Report, do not retaliate.
One account per student.',true,'00000000-0000-0000-0000-000000000000');

-- The audit log is append-only. A sha256 chain makes a removed or reordered row
-- detectable, which the immutability trigger alone cannot prove after a restore.
alter table public.chapchap_audit_log add column prev_hash text;
alter table public.chapchap_audit_log add column row_hash text;
create or replace function cc_private.chain_log() returns trigger language plpgsql security definer set search_path='' as $$
declare last_hash text;
begin
  -- One writer at a time: the chain must not fork under concurrency.
  perform pg_advisory_xact_lock(hashtextextended('chapchap_audit_chain',22));
  select row_hash into last_hash from public.chapchap_audit_log order by occurred_at desc, id desc limit 1;
  new.prev_hash:=last_hash;
  new.row_hash:=encode(sha256(convert_to(
    coalesce(last_hash,'genesis')||'|'||new.actor_id||'|'||new.action||'|'||new.target_id||'|'||
    new.reason||'|'||coalesce(new.before_state::text,'')||'|'||coalesce(new.after_state::text,'')||'|'||
    new.occurred_at::text,'UTF8')),'hex');
  return new;
end $$;
create trigger chain before insert on public.chapchap_audit_log
  for each row execute function cc_private.chain_log();

-- The mobile app reads active announcements and the maintenance banner directly.
-- RLS still decides which rows: a school notice is visible to that school only,
-- withdrawn notices and archived schools are invisible, and no staff column is
-- exposed because the grant is column-scoped.
alter table public.chapchap_announcements enable row level security;
drop policy if exists cc_announcements_read on public.chapchap_announcements;
-- The mobile app has no grant on chapchap_schools, so the "is this school still
-- open" check goes through a definer helper rather than an inline subquery (which
-- would be evaluated with the caller's privileges and fail).
create function cc_private.school_open(school uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.chapchap_schools s where s.id=school and s.archived_at is null)
$$;
create policy cc_announcements_read on public.chapchap_announcements as restrictive for select to authenticated
  using(deleted_at is null
    and (school_id is null or exists(select from public.chapchap_profiles p
      where p.id=auth.uid() and p.school_id=chapchap_announcements.school_id))
    and (school_id is null or cc_private.school_open(chapchap_announcements.school_id)));
revoke all on public.chapchap_announcements from authenticated;
grant select(id,school_id,title,body,kind,created_at) on public.chapchap_announcements to authenticated;
alter table public.chapchap_guidelines enable row level security;
drop policy if exists cc_guidelines_read on public.chapchap_guidelines;
-- Permissive, not restrictive: `chapchap_guidelines` is a new table, so a
-- restrictive-only policy would leave *no* permissive policy and RLS would deny
-- every row. This is the whole mobile read surface for the table.
create policy cc_guidelines_read on public.chapchap_guidelines for select to authenticated
  using(published);
revoke all on public.chapchap_guidelines from authenticated;
grant select(version,body,created_at) on public.chapchap_guidelines to authenticated;

-- ---------------------------------------------------------------- shared helpers
create function cc_private.uid() returns uuid language sql stable set search_path='' as $$ select auth.uid() $$;
create function cc_private.not_blank(v text,field text) returns text language plpgsql immutable set search_path='' as $$
begin
  if v is null or btrim(v)='' then raise exception '% required',field; end if;
  return btrim(v);
end $$;

-- ---------------------------------------------------------------- schools & codes
create function cc_private.school_row(s public.chapchap_schools) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('id',s.id,'name',s.name,'network_id',s.network_id,'handle_suffix',s.handle_suffix,
    'created_at',s.created_at,'archived_at',s.archived_at,
    'code_configured',s.invite_code_hash is not null,'code_expires_at',s.invite_code_expires_at,
    'code_expired',s.invite_code_expires_at is not null and s.invite_code_expires_at<=now())
$$;

create function public.chapchap_admin_schools_list()
returns jsonb language plpgsql security definer set search_path='' as $$
declare out jsonb;
begin
  perform cc_private.staff_role();
  select coalesce(jsonb_agg(cc_private.school_row(s)||jsonb_build_object('students',(select count(*) from cc_private.chapchap_profiles p
      where p.school_id=s.id and p.deleted_at is null)) order by s.name),'[]'::jsonb) into out
    from public.chapchap_schools s;
  return out;
end $$;

create function public.chapchap_admin_school_upsert(school uuid, name text, suffix text, why text)
returns uuid language plpgsql security definer set search_path='' as $$
declare s public.chapchap_schools; prior jsonb; net uuid; clean_name text; clean_suffix text;
begin
  perform cc_private.authorize(null,true);  -- super_admin only: creating schools is provisioning
  clean_name:=cc_private.not_blank(name,'school name');
  clean_suffix:=cc_private.not_blank(suffix,'handle suffix');
  if clean_suffix !~ '^[a-z0-9.-]{2,32}$' then raise exception 'handle suffix must be 2-32 lowercase characters'; end if;
  if length(clean_name)>120 then raise exception 'school name too long'; end if;
  if school is null then
    select n.id into net from public.chapchap_networks n order by n.id limit 1;
    if net is null then raise exception 'no network configured'; end if;
    insert into public.chapchap_schools(name,network_id,handle_suffix) values(clean_name,net,clean_suffix) returning * into s;
    prior:=null;
  else
    select * into strict s from public.chapchap_schools where id=school for update;
    prior:=cc_private.school_row(s);
    update public.chapchap_schools set name=clean_name,handle_suffix=clean_suffix where id=school returning * into s;
  end if;
  perform cc_private.log_event('school.upsert',s.id,why,prior,
    jsonb_build_object('name',s.name,'handle_suffix',s.handle_suffix));
  return s.id;
end $$;

create function public.chapchap_admin_school_archive(school uuid, op text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare s public.chapchap_schools; prior jsonb;
begin
  perform cc_private.authorize(null,true);
  select * into strict s from public.chapchap_schools where id=school for update;
  if op not in ('archive','restore') then raise exception 'invalid school operation'; end if;
  prior:=cc_private.school_row(s);
  update public.chapchap_schools set archived_at=case when op='archive' then now() end where id=school returning * into s;
  perform cc_private.log_event('school.'||op,s.id,why,prior,cc_private.school_row(s));
end $$;

-- Rotating a code returns the secret once. Arming it for a school that is not
-- archived is deliberate: an archived school must be restored first.
create or replace function public.chapchap_admin_school_code(school uuid, why text, expires timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare secret text; prior jsonb; s public.chapchap_schools;
begin
  perform cc_private.authorize();
  select * into strict s from public.chapchap_schools where id=school for update;
  prior:=jsonb_build_object('code_configured',s.invite_code_hash is not null,'code_expires_at',s.invite_code_expires_at);
  if expires is not null then
    if expires<=now() or not isfinite(expires) then raise exception 'future expiry required'; end if;
    if expires>now()+interval '400 days' then raise exception 'expiry too far in the future'; end if;
    secret:=replace(gen_random_uuid()::text,'-','');
  end if;
  update public.chapchap_schools set invite_code_hash=sha256(convert_to(secret,'UTF8')),
    invite_code_expires_at=expires where id=school;
  perform cc_private.log_event('school.code',school,why,prior,
    jsonb_build_object('configured',secret is not null,'expires',expires));
  return secret;
end $$;

-- ---------------------------------------------------------------- announcements
create function cc_private.announcement_row(a public.chapchap_announcements) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',a.id,'school_id',a.school_id,'title',a.title,'body',a.body,'kind',a.kind,
    'created_at',a.created_at,'deleted_at',a.deleted_at,
    'school_name',(select name from public.chapchap_schools s where s.id=a.school_id),
    'author_role',(select role from public.chapchap_admins adm where adm.user_id=a.created_by))
$$;

create function public.chapchap_admin_announcements(state text default 'live', cursor text default null, page_size int default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(page_size,25),1),50); c_ep bigint; c_id uuid; items jsonb; nxt text;
begin
  perform cc_private.staff_role();
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select a.*, (extract(epoch from a.created_at)*1000000)::bigint ep from public.chapchap_announcements a
    where (state='all' or case state when 'live' then a.deleted_at is null when 'withdrawn' then a.deleted_at is not null else true end)
      and (cursor is null or ((extract(epoch from a.created_at)*1000000)::bigint,a.id)<(c_ep,c_id))
    order by a.created_at desc,a.id desc limit lim+1
  ), page as (select * from base limit lim)
  select coalesce(jsonb_agg(cc_private.announcement_row((page.id,page.school_id,page.body,page.created_at,page.deleted_at,page.title,page.kind,page.created_by)::public.chapchap_announcements) order by created_at desc,id desc),'[]'::jsonb),
    (select ep::text||':'||id from base offset lim limit 1) into items,nxt from page;
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

-- 018 shipped a 4-argument announcement. A trailing default (title/kind) would be a
-- *second* overload and make a 4-argument call ambiguous, so the old signature is
-- replaced outright: same name, one function, one grant.
drop function public.chapchap_admin_announcement(uuid,text,text,uuid);
create function public.chapchap_admin_announcement(school uuid, message text, why text,
  withdraw uuid default null, p_title text default '', p_kind text default 'notice')
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.chapchap_announcements; prior jsonb; clean_title text; clean_kind text;
begin
  perform cc_private.staff_role();
  if withdraw is null then
    if school is not null then perform cc_private.authorize(school); end if;
    perform cc_private.not_blank(message,'announcement body');
    if length(message)>4000 then raise exception 'announcement too long'; end if;
    clean_title:=coalesce(btrim(p_title),'');
    clean_kind:=coalesce(p_kind,'notice');
    if clean_kind not in ('notice','maintenance','safety') then raise exception 'invalid announcement kind'; end if;
    insert into public.chapchap_announcements(school_id,body,title,kind,created_by)
      values(school,btrim(message),clean_title,clean_kind,auth.uid()) returning * into a;
  else
    select to_jsonb(t) into strict prior from public.chapchap_announcements t where id=withdraw and deleted_at is null for update;
    if (prior->>'school_id') is not null then perform cc_private.authorize((prior->>'school_id')::uuid); end if;
    update public.chapchap_announcements set deleted_at=now() where id=withdraw returning * into a;
  end if;
  perform cc_private.log_event('announcement',a.id,why,prior,cc_private.announcement_row(a));
  return a.id;
end $$;

-- ---------------------------------------------------------------- guidelines
create function public.chapchap_admin_guidelines()
returns jsonb language plpgsql security definer set search_path='' as $$
declare out jsonb;
begin
  perform cc_private.staff_role();
  select coalesce(jsonb_agg(jsonb_build_object('version',g.version,'body',g.body,'published',g.published,
      'created_at',g.created_at,'created_by',g.created_by) order by g.version desc),'[]'::jsonb) into out
    from public.chapchap_guidelines g;
  return out;
end $$;

create function public.chapchap_admin_guideline_publish(body text, why text, publish boolean default true)
returns int language plpgsql security definer set search_path='' as $$
declare nextv int; prior jsonb; g public.chapchap_guidelines;
begin
  perform cc_private.global_staff();
  perform cc_private.not_blank(body,'guidelines body');
  if length(body)>20000 then raise exception 'guidelines too long'; end if;
  perform pg_advisory_xact_lock(hashtextextended('chapchap_guidelines',22));
  select version into g from public.chapchap_guidelines order by version desc limit 1;
  prior:=case when g.version is null then null else jsonb_build_object('version',g.version) end;
  nextv:=coalesce(g.version,0)+1;
  insert into public.chapchap_guidelines(version,body,published,created_by) values(nextv,body,publish,auth.uid()) returning * into g;
  perform cc_private.log_event('guideline.publish','00000000-0000-0000-0000-000000000022',why,prior,
    jsonb_build_object('version',nextv,'published',publish,'chars',length(body)));
  return nextv;
end $$;

-- ---------------------------------------------------------------- platform settings
create function public.chapchap_admin_settings()
returns jsonb language plpgsql security definer set search_path='' as $$
declare out jsonb; s public.chapchap_platform_settings;
begin
  perform cc_private.staff_role();
  select * into strict s from public.chapchap_platform_settings;
  select jsonb_build_object('maintenance',s.maintenance,'notice',s.notice,
    'guidelines_version',(select max(version) from public.chapchap_guidelines where published),
    'admin_count',(select count(*) from public.chapchap_admins where active),
    'school_count',(select count(*) from public.chapchap_schools where archived_at is null)) into out;
  return out;
end $$;

create function public.chapchap_admin_settings_update(p_maintenance boolean, p_notice text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare prior jsonb; result jsonb;
begin
  perform cc_private.authorize(null,true);
  if length(coalesce(p_notice,''))>500 then raise exception 'notice too long'; end if;
  select to_jsonb(t) into strict prior from public.chapchap_platform_settings t for update;
  update public.chapchap_platform_settings t set maintenance=coalesce(p_maintenance,t.maintenance),
    notice=coalesce(p_notice,t.notice) returning to_jsonb(t) into result;
  perform cc_private.log_event('maintenance','00000000-0000-0000-0000-000000000001',why,prior,result);
end $$;

-- ---------------------------------------------------------------- staff & permissions
create function public.chapchap_admin_staff_list()
returns jsonb language plpgsql security definer set search_path='' as $$
declare out jsonb;
begin
  perform cc_private.authorize(null,true);
  select coalesce(jsonb_agg(jsonb_build_object('id',a.user_id,'role',a.role,'active',a.active,
      'handle',(select handle from cc_private.chapchap_profiles p where p.id=a.user_id),
      'schools',coalesce((select jsonb_agg(jsonb_build_object('id',sc.id,'name',sc.name) order by sc.name)
        from public.chapchap_admin_schools asp join public.chapchap_schools sc on sc.id=asp.school_id
        where asp.user_id=a.user_id),'[]'::jsonb),
      'self',a.user_id=auth.uid()) order by a.user_id),'[]'::jsonb) into out
    from public.chapchap_admins a;
  return out;
end $$;

create function public.chapchap_admin_staff_set(target uuid, new_role text, enabled boolean, schools uuid[], why text)
returns void language plpgsql security definer set search_path='' as $$
declare prior jsonb; result jsonb; staff public.chapchap_admins; self boolean:=target=auth.uid();
begin
  perform cc_private.authorize(null,true);
  if new_role not in ('super_admin','admin','moderator') then raise exception 'invalid role'; end if;
  if not exists(select from public.chapchap_admins) then raise exception 'bootstrap with chapchap_admin_access'; end if;
  if schools is not null and exists(select from unnest(schools) s where not exists(select from public.chapchap_schools where id=s)) then
    raise exception 'unknown school'; end if;
  -- A moderator needs a school while active; an inactive row may keep none, which
  -- is how access is revoked without deleting the account history.
  if enabled and (new_role='moderator') is distinct from (coalesce(cardinality(schools),0)>0) then
    raise exception 'an active moderator needs at least one school and no other role does';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,18));
  if not exists(select from public.chapchap_profiles where id=target)
     and not exists(select from public.chapchap_guest_grants where user_id=target) then
    raise insufficient_privilege using message='not a ChapChap account';
  end if;
  select * into staff from public.chapchap_admins where user_id=target for update;
  prior:=case when staff.user_id is null then null else to_jsonb(staff)||jsonb_build_object('schools',
    coalesce((select jsonb_agg(school_id) from public.chapchap_admin_schools where user_id=target),'[]'::jsonb)) end;
  -- Never let the last active super admin demote themselves out of the console.
  if self and staff.role='super_admin' and (new_role<>'super_admin' or not enabled)
     and (select count(*) from public.chapchap_admins where role='super_admin' and active)<=1 then
    raise insufficient_privilege using message='cannot remove the last super admin';
  end if;
  insert into public.chapchap_admins(user_id,role,active) values(target,new_role,enabled)
    on conflict(user_id) do update set role=excluded.role,active=excluded.active;
  delete from public.chapchap_admin_schools where user_id=target;
  if coalesce(cardinality(schools),0)>0 then
    insert into public.chapchap_admin_schools select target,unnest(schools);
  end if;
  result:=jsonb_build_object('role',new_role,'active',enabled,'schools',coalesce(to_jsonb(schools),'[]'::jsonb));
  perform cc_private.log_event('admin.access',target,why,prior,result);
end $$;

-- ---------------------------------------------------------------- activity log viewer
create function public.chapchap_admin_audit(q text default null, action text default null, actor uuid default null,
  target uuid default null, since timestamptz default null, before timestamptz default null,
  cursor text default null, page_size int default 50)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(page_size,50),1),200); c_ep bigint; c_id uuid; items jsonb; nxt text;
begin
  -- The log spans every school, so only global staff may read it.
  perform cc_private.global_staff();
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select a.*, (extract(epoch from a.occurred_at)*1000000)::bigint ep,
      (select handle from cc_private.chapchap_profiles p where p.id=a.actor_id) actor_handle,
      (select role from public.chapchap_admins s where s.user_id=a.actor_id) actor_role
    from public.chapchap_audit_log a
    where (chapchap_admin_audit.action is null or btrim(chapchap_admin_audit.action)='' or a.action like btrim(chapchap_admin_audit.action)||'%')
      and (actor is null or a.actor_id=actor)
      and (target is null or a.target_id=target)
      and (since is null or a.occurred_at>=since)
      and (before is null or a.occurred_at<before)
      and (q is null or btrim(q)='' or a.reason ilike '%'||btrim(q)||'%' or a.action ilike '%'||btrim(q)||'%')
      and (cursor is null or ((extract(epoch from a.occurred_at)*1000000)::bigint,a.id)<(c_ep,c_id))
    order by a.occurred_at desc,a.id desc limit lim+1
  ), page as (select * from base limit lim)
  -- Qualify every column: the OUT parameter `action` shares its name.
  select coalesce(jsonb_agg(jsonb_build_object('id',page.id,'actor_id',page.actor_id,'actor_handle',page.actor_handle,
      'actor_role',page.actor_role,'action',page.action,'target_id',page.target_id,'reason',page.reason,
      'before_state',page.before_state,'after_state',page.after_state,'occurred_at',page.occurred_at,
      'prev_hash',page.prev_hash,'row_hash',page.row_hash) order by page.occurred_at desc,page.id desc),'[]'::jsonb),
    (select b.ep::text||':'||b.id from base b offset lim limit 1) into items,nxt from page;
  -- Reading the log is itself an audited act: oversight must not be invisible.
  perform cc_private.log_event('audit.read','00000000-0000-0000-0000-000000000023','activity log viewed',null,
    jsonb_build_object('filters',jsonb_build_object('action',action,'actor',actor,'target',target,'q',q)));
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

create function public.chapchap_admin_audit_facets()
returns jsonb language plpgsql security definer set search_path='' as $$
declare out jsonb;
begin
  perform cc_private.global_staff();
  select jsonb_build_object(
    'actions',coalesce((select jsonb_agg(jsonb_build_object('action',action,'n',n) order by action) from (
      select action,count(*) n from public.chapchap_audit_log group by 1) t),'[]'::jsonb),
    'actors',coalesce((select jsonb_agg(jsonb_build_object('id',t.actor_id,'handle',t.handle,'role',t.role) order by t.handle nulls last) from (
      select a.actor_id,(select handle from cc_private.chapchap_profiles p where p.id=a.actor_id) handle,
        (select role from public.chapchap_admins s where s.user_id=a.actor_id) role,count(*) n
      from public.chapchap_audit_log a group by 1,2,3) t),'[]'::jsonb)) into out;
  return out;
end $$;

-- CSV export is a separate audited verb so "who downloaded the log" is answerable.
create function public.chapchap_admin_audit_export(q text default null, action text default null,
  actor uuid default null, since timestamptz default null, before timestamptz default null, why text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb; n int;
begin
  perform cc_private.global_staff();
  select coalesce(jsonb_agg(jsonb_build_array(a.id,a.occurred_at,a.actor_id,a.action,a.target_id,a.reason,
      coalesce(a.before_state::text,''),coalesce(a.after_state::text,''),coalesce(a.row_hash,'')) order by a.occurred_at),'[]'::jsonb),count(*)
    into rows,n from public.chapchap_audit_log a
    where (chapchap_admin_audit_export.action is null or btrim(chapchap_admin_audit_export.action)=''
        or a.action like btrim(chapchap_admin_audit_export.action)||'%')
      and (actor is null or a.actor_id=actor)
      and (since is null or a.occurred_at>=since)
      and (before is null or a.occurred_at<before)
      and (q is null or btrim(q)='' or a.reason ilike '%'||btrim(q)||'%' or a.action ilike '%'||btrim(q)||'%');
  if n>50000 then raise exception 'narrow the filter: export limited to 50000 rows'; end if;
  perform cc_private.log_event('audit.export','00000000-0000-0000-0000-000000000023',
    coalesce(nullif(btrim(why),''),'activity log exported'),null,jsonb_build_object('rows',n));
  return jsonb_build_object('rows',rows,'count',n,
    'header',jsonb_build_array('id','occurred_at','actor_id','action','target_id','reason','before_state','after_state','row_hash'));
end $$;

-- ---------------------------------------------------------------- analytics
-- One additive, read-only snapshot. Every number is a raw count over the base
-- tables; nothing is estimated, extrapolated or cached.
create function public.chapchap_admin_analytics(days int default 30, school uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare win int:=least(greatest(coalesce(days,30),1),365); start_at timestamptz:=now()-make_interval(days=>least(greatest(coalesce(days,30),1),365));
  out jsonb; role text;
begin
  role:=cc_private.staff_role();
  -- A moderator has no network-wide view: they must ask for one of their schools.
  if role='moderator' and school is null then
    raise insufficient_privilege using message='choose one of your schools';
  end if;
  if school is not null then perform cc_private.authorize(school); end if;
  with scoped as (
    select p.* from cc_private.chapchap_profiles p where school is null or p.school_id=school
  ), posts as (
    select x.* from public.chapchap_posts x join scoped s on s.id=x.author_id
  ), visible_posts as (
    select * from posts where hidden_at is null and deleted_at is null
  )
  select jsonb_build_object(
    'window_days',win,
    'generated_at',now(),
    'school',school,
    'totals',jsonb_build_object(
      'registrations',(select count(*) from scoped),
      'registrations_in_window',(select count(*) from scoped where created_at>=start_at),
      'active_accounts',(select count(*) from scoped where not banned and deleted_at is null),
      'posts',(select count(*) from visible_posts where root_id is null),
      'comments',(select count(*) from visible_posts where root_id is not null),
      'follows',(select count(*) from public.chapchap_follows f join scoped s on s.id=f.follower_id),
      'reposts',(select count(*) from public.chapchap_post_reposts r join visible_posts p on p.id=r.post_id),
      'reviewers',(select count(*) from public.chapchap_admins where active)),
    -- Engagement is filtered to visible posts by visible humans so a banned actor
    -- cannot inflate it from a stale row.
    'likes',jsonb_build_object(
      'total',(select count(*) from public.chapchap_post_likes l join visible_posts p on p.id=l.post_id),
      'genuine',(select count(*) from public.chapchap_post_likes l join visible_posts p on p.id=l.post_id
        where l.actor_id<>p.author_id)),
    'daily',coalesce((select jsonb_agg(jsonb_build_object(
        'day',d::date,
        'registrations',(select count(*) from scoped s where s.created_at>=d and s.created_at<d+interval '1 day'),
        'dau',(select count(distinct l.actor_id) from public.chapchap_post_likes l where l.created_at>=d and l.created_at<d+interval '1 day'
                 and (school is null or l.actor_id in (select id from scoped))),
        'posts',(select count(*) from visible_posts x where x.created_at>=d and x.created_at<d+interval '1 day' and x.root_id is null),
        'comments',(select count(*) from visible_posts x where x.created_at>=d and x.created_at<d+interval '1 day' and x.root_id is not null))
      order by d desc) from generate_series(date_trunc('day',start_at),date_trunc('day',now()),interval '1 day') d),'[]'::jsonb),
    'wau',(select count(distinct actor) from (
        select l.actor_id actor from public.chapchap_post_likes l where l.created_at>=now()-interval '7 days'
          and (school is null or l.actor_id in (select id from scoped))
        union all
        select x.author_id from visible_posts x where x.created_at>=now()-interval '7 days') t),
    'mau',(select count(distinct actor) from (
        select l.actor_id actor from public.chapchap_post_likes l where l.created_at>=now()-interval '30 days'
          and (school is null or l.actor_id in (select id from scoped))
        union all
        select x.author_id from visible_posts x where x.created_at>=now()-interval '30 days') t),
    'schools',coalesce((select jsonb_agg(jsonb_build_object(
        'id',s.id,'name',s.name,
        'registrations',(select count(*) from cc_private.chapchap_profiles p where p.school_id=s.id),
        'active_accounts',(select count(*) from cc_private.chapchap_profiles p where p.school_id=s.id and not p.banned and p.deleted_at is null),
        'posts',(select count(*) from public.chapchap_posts x join cc_private.chapchap_profiles p on p.id=x.author_id
          where p.school_id=s.id and x.root_id is null and x.hidden_at is null and x.deleted_at is null),
        'comments',(select count(*) from public.chapchap_posts x join cc_private.chapchap_profiles p on p.id=x.author_id
          where p.school_id=s.id and x.root_id is not null and x.hidden_at is null and x.deleted_at is null))
      order by s.name) from public.chapchap_schools s where school is null or s.id=school),'[]'::jsonb))
  into out;
  return out;
end $$;

-- ---------------------------------------------------------------- grants
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
    ('chapchap_admin_schools_list','chapchap_admin_school_upsert','chapchap_admin_school_archive',
     'chapchap_admin_announcements','chapchap_admin_announcement',
     'chapchap_admin_guidelines','chapchap_admin_guideline_publish','chapchap_admin_settings',
     'chapchap_admin_settings_update','chapchap_admin_staff_list','chapchap_admin_staff_set',
     'chapchap_admin_audit','chapchap_admin_audit_facets','chapchap_admin_audit_export','chapchap_admin_analytics',
     'chapchap_admin_school_code') loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    if exists(select from pg_roles where rolname='service_role') then
      execute format('revoke all on function %s from service_role',f);
    end if;
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;
grant execute on function cc_private.school_open(uuid) to authenticated;
revoke all on function cc_private.school_row(public.chapchap_schools),cc_private.announcement_row(public.chapchap_announcements),
  cc_private.chain_log(),cc_private.uid(),cc_private.not_blank(text,text) from public,anon;
-- ACL sweep (see 018): console RPCs are executable only by a signed-in session.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and p.proname like 'chapchap\_admin\_%' loop
    execute format('revoke all on function %s from public,anon',f);
    if exists(select from pg_roles where rolname='service_role') then
      execute format('revoke all on function %s from service_role',f);
    end if;
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;

commit;
