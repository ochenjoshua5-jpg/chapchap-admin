-- Requires 001–017. Console RPCs are SECURITY DEFINER and executed by the
-- signed-in admin's own session (role `authenticated`); authorization is checked
-- inside each function, never by a database role name.
begin;
create schema cc_private;
revoke all on schema cc_private from public, anon, authenticated;

create table public.chapchap_admins (
  user_id uuid primary key references auth.users(id),
  role text not null check (role in ('super_admin','admin','moderator')),
  active boolean not null default true
);
create table public.chapchap_admin_schools (
  user_id uuid references public.chapchap_admins(user_id),
  school_id uuid references public.chapchap_schools(id),
  primary key(user_id,school_id)
);
create table public.chapchap_audit_log (
  id uuid primary key default gen_random_uuid(), actor_id uuid not null,
  action text not null, target_id uuid not null, reason text not null,
  before_state jsonb, after_state jsonb, occurred_at timestamptz not null default clock_timestamp()
);
create index on public.chapchap_audit_log (target_id,occurred_at desc);
create table public.chapchap_platform_settings (
  singleton boolean primary key default true check(singleton),
  maintenance boolean not null default false,
  notice text not null default '' check(length(notice)<=500)
);
insert into public.chapchap_platform_settings default values;
create table public.chapchap_announcements (
  id uuid primary key default gen_random_uuid(), school_id uuid references public.chapchap_schools,
  body text not null check(length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(), deleted_at timestamptz
);
alter table public.chapchap_profiles add column warned boolean not null default false,
  add column suspended_until timestamptz, add column banned boolean not null default false,
  add column deleted_at timestamptz;
-- Keep mobile select=* compatible without leaking sanctions. The original table,
-- keys, policies and triggers move together; the mobile projection is updatable.
do $$ declare ddl text:=pg_get_functiondef('public.chapchap_enroll(uuid,text,text)'::regprocedure); begin
  drop function public.chapchap_enroll(uuid,text,text);
  alter table public.chapchap_profiles set schema cc_private;
  create view public.chapchap_profiles with (security_invoker=true) as
    select id,school_id,handle,display_name,role,verified,created_at,description,avatar_path,banner_path
    from cc_private.chapchap_profiles;
  revoke all on public.chapchap_profiles from public,anon,authenticated;
  grant select,update(display_name,description,avatar_path,banner_path) on public.chapchap_profiles to authenticated;
  -- Rebind the legacy SETOF return type to the public projection, keeping 016 validation.
  execute ddl;
  revoke all on function public.chapchap_enroll(uuid,text,text) from public,anon;
  grant execute on function public.chapchap_enroll(uuid,text,text) to authenticated;
end $$;
alter table public.chapchap_posts add column hidden_at timestamptz,
  add column featured boolean not null default false, add column deleted_at timestamptz;
alter table public.chapchap_reports add column status text not null default 'open'
  check(status in ('open','under_review','resolved','dismissed')),
  add column resolution text check(length(resolution)<=2000);
-- Never expose private legacy notes as a public resolution.
update public.chapchap_reports r set status=v.status from public.chapchap_report_reviews v where v.report_id=r.id;
create table public.chapchap_appeals (
  id uuid primary key default gen_random_uuid(), report_id uuid not null references public.chapchap_reports,
  appellant_id uuid not null references cc_private.chapchap_profiles,
  body text not null check(length(btrim(body)) between 1 and 2000),
  status text not null default 'open' check(status in ('open','upheld','reversed')),
  resolution text check(length(resolution)<=2000), created_at timestamptz not null default now(),
  unique(report_id,appellant_id)
);
do $$ declare t text; begin
  foreach t in array array['admins','admin_schools','audit_log','platform_settings','announcements','appeals'] loop
    execute format('alter table public.chapchap_%s enable row level security',t);
    execute format('revoke all on public.chapchap_%s from public,anon,authenticated',t);
  end loop;
  if exists(select from pg_roles where rolname='service_role') then
    revoke all on public.chapchap_audit_log,public.chapchap_admins,public.chapchap_admin_schools,
      public.chapchap_announcements,public.chapchap_appeals,public.chapchap_platform_settings from service_role;
  end if;
end $$;
create function cc_private.immutable_log() returns trigger language plpgsql set search_path='' as $$
begin raise insufficient_privilege using message='immutable audit log'; end $$;
create trigger immutable before update or delete or truncate on public.chapchap_audit_log
  for each statement execute function cc_private.immutable_log();

-- All commands derive identity from verified JWT claims, never request arguments.
-- The predicate is deliberately one rule, applied everywhere:
--   an active row in chapchap_admins for auth.uid() AND aal = 'aal2'.
-- aal2 can only be reached with a verified second factor, and the row is the
-- provisioning record an operator controls, so this is the whole staff gate.
create function cc_private.is_staff()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.chapchap_admins where user_id=auth.uid() and active)
    and coalesce(auth.jwt()->>'aal','')='aal2'
    and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
$$;
create function cc_private.staff_role()
returns text language plpgsql security definer set search_path='' as $$
declare staff_role text;
begin
  select role into staff_role from public.chapchap_admins where user_id=auth.uid() and active for share;
  if staff_role is null
     or coalesce(auth.jwt()->>'aal','')<>'aal2'
     or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
  then raise insufficient_privilege using message='admin access denied'; end if;
  return staff_role;
end $$;
create function cc_private.authorize(school uuid default null, super_only boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare staff_role text:=cc_private.staff_role();
begin
  if (super_only and staff_role<>'super_admin')
     or (staff_role='moderator' and not exists(select from public.chapchap_admin_schools
          where user_id=auth.uid() and school_id=school)) then
    raise insufficient_privilege using message='admin access denied';
  end if;
end $$;
create function cc_private.log_event(verb text,target uuid,why text,prior jsonb,result jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if why is null or why !~ '[^[:space:]]' or length(why)>500 then raise exception 'reason required (1–500 characters)'; end if;
  insert into public.chapchap_audit_log(actor_id,action,target_id,reason,before_state,after_state)
    values(auth.uid(),verb,target,btrim(why),prior,result);
end $$;

-- First super_admin is provisioned by an operator in an audited transaction (APPLY.md).
create function public.chapchap_admin_access(target uuid, staff_role text, enabled boolean, schools uuid[], why text)
returns void language plpgsql security definer set search_path='' as $$
declare prior jsonb; result jsonb;
begin
  perform cc_private.authorize(null,true);
  perform pg_advisory_xact_lock(hashtextextended(target::text,18));
  if target=auth.uid() or exists(select from public.chapchap_profiles where id=target)
    or exists(select from public.chapchap_guest_grants where user_id=target)
    or (staff_role='moderator') is distinct from (coalesce(cardinality(schools),0)>0) then
    raise insufficient_privilege using message='invalid staff account or scope';
  end if;
  select to_jsonb(a)||jsonb_build_object('schools',array(select school_id from public.chapchap_admin_schools where user_id=target))
    into prior from public.chapchap_admins a where user_id=target for update;
  insert into public.chapchap_admins values(target,staff_role,enabled)
    on conflict(user_id) do update set role=excluded.role,active=excluded.active;
  delete from public.chapchap_admin_schools where user_id=target;
  insert into public.chapchap_admin_schools select target,unnest(schools);
  result:=jsonb_build_object('role',staff_role,'active',enabled,'schools',schools);
  perform cc_private.log_event('admin.access',target,why,prior,result);
end $$;

create function public.chapchap_admin_profile(target uuid, op text, why text, until_at timestamptz default null)
returns void language plpgsql security definer set search_path='' as $$
declare p cc_private.chapchap_profiles; prior jsonb;
begin
  perform cc_private.staff_role();
  select * into strict p from cc_private.chapchap_profiles where id=target for update;
  perform cc_private.authorize(p.school_id);
  prior:=jsonb_build_object('warned',p.warned,'suspended_until',p.suspended_until,'banned',p.banned,'deleted_at',p.deleted_at);
  case op
    when 'warn' then p.warned:=true;
    when 'clear_warning' then p.warned:=false;
    when 'suspend' then
      if until_at>now()+interval '24 hours' then perform cc_private.authorize(); end if;
      if until_at is null or until_at<=now() or not isfinite(until_at) then raise exception 'future expiry required'; end if;
      if p.suspended_until>until_at then perform cc_private.authorize(); end if;
      p.suspended_until:=until_at;
    when 'unsuspend' then perform cc_private.authorize(); p.suspended_until:=null;
    when 'ban','unban' then perform cc_private.authorize(); p.banned:=op='ban';
    when 'delete','restore' then perform cc_private.authorize(); p.deleted_at:=case when op='delete' then now() end;
    else raise exception 'invalid profile operation';
  end case;
  update cc_private.chapchap_profiles set warned=p.warned,suspended_until=p.suspended_until,
    banned=p.banned,deleted_at=p.deleted_at where id=target;
  perform cc_private.log_event('profile.'||op,target,why,prior,jsonb_build_object('warned',p.warned,'suspended_until',p.suspended_until,'banned',p.banned,'deleted_at',p.deleted_at));
end $$;
create function public.chapchap_admin_post(target uuid, op text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare p public.chapchap_posts; prior jsonb;
begin
  perform cc_private.staff_role();
  select * into strict p from public.chapchap_posts where id=target for update;
  perform cc_private.authorize((select school_id from public.chapchap_profiles where id=p.author_id));
  prior:=jsonb_build_object('hidden_at',p.hidden_at,'featured',p.featured,'deleted_at',p.deleted_at);
  case op
    when 'hide','unhide' then p.hidden_at:=case when op='hide' then now() end;
    when 'feature','unfeature' then p.featured:=op='feature';
    when 'delete','restore' then p.deleted_at:=case when op='delete' then now() end;
    else raise exception 'invalid post operation';
  end case;
  update public.chapchap_posts set hidden_at=p.hidden_at,featured=p.featured,deleted_at=p.deleted_at where id=target;
  perform cc_private.log_event('post.'||op,target,why,prior,jsonb_build_object('hidden_at',p.hidden_at,'featured',p.featured,'deleted_at',p.deleted_at));
end $$;

-- Closing a case is not a sanction. Sanctions require a separate target-scoped command.
create function public.chapchap_admin_case(target uuid, kind text, decision text, response text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.chapchap_reports; a public.chapchap_appeals; prior jsonb; sid uuid;
begin
  perform cc_private.staff_role();
  if kind='appeal' then
    select * into strict a from public.chapchap_appeals where id=target for update;
    select * into strict r from public.chapchap_reports where id=a.report_id for update;
  elsif kind='report' then
    select * into strict r from public.chapchap_reports where id=target for update;
  else raise exception 'invalid case type'; end if;
  for sid in select school_id from public.chapchap_profiles where id in
    (r.reporter_id,r.subject_id,a.appellant_id,(select author_id from public.chapchap_posts where id=r.post_id)) loop
    perform cc_private.authorize(sid);
  end loop;
  if nullif(btrim(response),'') is null then raise exception 'response required'; end if;
  if kind='appeal' then
    prior:=jsonb_build_object('status',a.status,'resolution',a.resolution);
    update public.chapchap_appeals set status=decision,resolution=response where id=target;
  else
    prior:=jsonb_build_object('status',r.status,'resolution',r.resolution);
    update public.chapchap_reports set status=decision,resolution=response where id=target;
  end if;
  perform cc_private.log_event(kind||'.decision',target,why,prior,jsonb_build_object('status',decision,'resolution',response));
end $$;
create function public.chapchap_admin_announcement(school uuid, message text, why text, withdraw uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.chapchap_announcements; prior jsonb;
begin
  perform cc_private.authorize();
  if withdraw is null then
    insert into public.chapchap_announcements(school_id,body) values(school,message) returning * into a;
  else
    select to_jsonb(t) into strict prior from public.chapchap_announcements t where id=withdraw and deleted_at is null for update;
    update public.chapchap_announcements set deleted_at=now() where id=withdraw returning * into a;
  end if;
  perform cc_private.log_event('announcement',a.id,why,prior,to_jsonb(a)); return a.id;
end $$;
create function public.chapchap_admin_maintenance(enabled boolean, message text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare prior jsonb; result jsonb;
begin
  perform cc_private.authorize(null,true);
  select to_jsonb(t) into strict prior from public.chapchap_platform_settings t for update;
  update public.chapchap_platform_settings t set maintenance=enabled,notice=message returning to_jsonb(t) into result;
  perform cc_private.log_event('maintenance', '00000000-0000-0000-0000-000000000001',why,prior,result);
end $$;

-- Return the generated secret, never accept one from a client or persist a recoverable copy.
create function public.chapchap_admin_school_code(school uuid, why text, expires timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare secret text; prior jsonb;
begin
  perform cc_private.authorize();
  select jsonb_build_object('configured',invite_code_hash is not null,'expires',invite_code_expires_at)
    into strict prior from public.chapchap_schools where id=school for update;
  if expires is not null then
    if expires<=now() or not isfinite(expires) then raise exception 'future expiry required'; end if;
    secret:=replace(gen_random_uuid()::text,'-','');
  end if;
  update public.chapchap_schools set invite_code_hash=sha256(convert_to(secret,'UTF8')),
    invite_code_expires_at=expires where id=school;
  perform cc_private.log_event('school.code',school,why,prior,jsonb_build_object('configured',secret is not null,'expires',expires));
  return secret;
end $$;
update public.chapchap_access_config set universal_code_enabled=false,universal_code_hash=null,updated_at=now() where id;

-- Materialize one bounded snapshot. Log its identifiers before releasing any payload.
create function public.chapchap_admin_dm(conversation uuid, why text, before_rev bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb; ids uuid[];
begin
  perform cc_private.authorize();
  if conversation is null then raise exception 'conversation required'; end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.rev desc),'[]'),array_agg(m.id order by m.rev desc)
    into payload,ids from (select * from public.chapchap_chat_messages where convo_id=conversation
      and (before_rev is null or rev<before_rev) order by rev desc limit 25) m;
  perform cc_private.log_event('dm.read',conversation,why,null,jsonb_build_object('messages',ids,'before_rev',before_rev));
  return payload;
end $$;

do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
    ('chapchap_admin_access','chapchap_admin_profile','chapchap_admin_post','chapchap_admin_case',
     'chapchap_admin_announcement','chapchap_admin_maintenance','chapchap_admin_school_code','chapchap_admin_dm') loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    if exists(select from pg_roles where rolname='service_role') then
      execute format('revoke all on function %s from service_role',f);
    end if;
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;

-- Mobile enforcement. Restrictive policies AND with both network and guest policies.
create function cc_private.visible_actor(actor uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from cc_private.chapchap_profiles where id=actor and not banned and deleted_at is null)
$$;
create function cc_private.mobile_allowed(writing boolean) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and not exists(select from public.chapchap_admins where user_id=auth.uid())
    and not exists(select from cc_private.chapchap_profiles where id=auth.uid() and
      (banned or deleted_at is not null or (writing and suspended_until>now())))
    and (not writing or exists(select from public.chapchap_platform_settings where not maintenance))
$$;
create function cc_private.visible_post(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select target is null or exists(select from public.chapchap_posts p where p.id=target
    and p.hidden_at is null and p.deleted_at is null and cc_private.visible_actor(p.author_id))
$$;
-- data.ts uses CIDv1/raw/sha256 (base32) or legacy urn:sha256 references.
create function cc_private.raw_cid(digest text) returns text language plpgsql immutable strict set search_path='' as $$
declare raw bytea; bits integer:=0; n integer:=0; result text:='b';
begin
  if digest !~ '^[0-9a-f]{64}$' then return null; end if;
  raw:=decode('01551220'||digest,'hex');
  -- One zero byte pads the last partial quintet. Only 58 base32 digits belong to the CID.
  for i in 0..length(raw) loop
    n:=(n<<8) | case when i=length(raw) then 0 else get_byte(raw,i) end;
    bits:=bits+8;
    while bits>=5 loop
      bits:=bits-5;
      result:=result||substr('abcdefghijklmnopqrstuvwxyz234567',1+((n>>bits)&31),1);
    end loop;
  end loop;
  return left(result,59);
end $$;
create function cc_private.visible_blob(owner uuid, path text) returns boolean language sql stable security definer set search_path='' as $$
  select cc_private.visible_actor(owner) and not exists (
    select from public.chapchap_posts p where p.author_id=owner
      and (p.hidden_at is not null or p.deleted_at is not null) and p.record is not null
      and (strpos(lower(p.record::text),split_part(split_part(path,'/',2),'.',1))>0
        or strpos(lower(p.record::text),cc_private.raw_cid(split_part(split_part(path,'/',2),'.',1)))>0))
$$;
create index chapchap_removed_by_author on public.chapchap_posts(author_id) where hidden_at is not null or deleted_at is not null;
create policy cc_actor on cc_private.chapchap_profiles as restrictive for all to authenticated
  using(not banned and deleted_at is null);
create policy cc_content on public.chapchap_posts as restrictive for all to authenticated
  using(hidden_at is null and deleted_at is null and cc_private.visible_actor(author_id))
  with check(hidden_at is null and deleted_at is null and cc_private.visible_post(root_id)
    and cc_private.visible_post(reply_to_id) and cc_private.visible_post(quote_id));
create policy cc_media on public.chapchap_blobs as restrictive for select to authenticated
  using(cc_private.visible_blob(owner_id,path));
create policy cc_notifications on public.chapchap_notifications as restrictive for all to authenticated
  using((actor_id is null or cc_private.visible_actor(actor_id)) and cc_private.visible_post(post_id))
  with check(exists(select from public.chapchap_profiles p where p.id=recipient_id) and
    (post_id is null or exists(select from public.chapchap_posts p where p.id=post_id)));
create policy cc_likes on public.chapchap_post_likes as restrictive for select to authenticated using(cc_private.visible_actor(actor_id));
create policy cc_reposts on public.chapchap_post_reposts as restrictive for select to authenticated using(cc_private.visible_actor(actor_id));
create policy cc_follows on public.chapchap_follows as restrictive for select to authenticated using(cc_private.visible_actor(followed_id));
create policy cc_dm on public.chapchap_chat_messages as restrictive for select to authenticated using(cc_private.visible_actor(sender_id));
create policy cc_reports on public.chapchap_reports as restrictive for select to authenticated using(reporter_id=auth.uid());
-- Retire legacy mutation path; keep old notes intact but inaccessible to ordinary clients.
revoke select on public.chapchap_reports_review from authenticated;
revoke select,insert,update(status,moderation_notes,assigned_to,reviewer_id,updated_at) on public.chapchap_report_reviews from authenticated;
revoke delete on public.chapchap_posts from authenticated;
revoke all on public.chapchap_preferences from authenticated;
grant select,insert,update,delete on public.chapchap_preferences to authenticated;
-- Do not disclose private sanctions via network-wide profile reads.
revoke select on cc_private.chapchap_profiles from authenticated;
grant select(id,school_id,handle,display_name,role,verified,created_at,description,avatar_path,banner_path) on cc_private.chapchap_profiles to authenticated;

grant select on public.chapchap_announcements,public.chapchap_platform_settings,public.chapchap_appeals to authenticated;
create policy cc_notice on public.chapchap_announcements for select to authenticated using(deleted_at is null and
  (school_id is null or school_id=(select p.school_id from public.chapchap_profiles p where p.id=auth.uid())));
create policy cc_settings on public.chapchap_platform_settings for select to authenticated using(true);
create policy cc_appeal_read on public.chapchap_appeals for select to authenticated using(appellant_id=auth.uid());
grant insert(report_id,appellant_id,body) on public.chapchap_appeals to authenticated;
create policy cc_appeal_submit on public.chapchap_appeals for insert to authenticated with check(
  appellant_id=auth.uid() and not public.chapchap_jwt_is_anonymous() and exists(
    select from public.chapchap_reports r where r.id=report_id and r.reporter_id=auth.uid() and r.status in ('resolved','dismissed')));

do $$ declare t text; ns text; begin
  foreach t in array array['profiles','posts','preferences','follows','post_likes','post_reposts','blobs',
    'notifications','reports','appeals','announcements','chat_convos','chat_members','chat_messages',
    'chat_message_hidden','chat_reactions','chat_logs','chat_declarations','blocks'] loop
    ns:=case when t='profiles' then 'cc_private' else 'public' end;
    execute format('create policy cc_read on %I.chapchap_%s as restrictive for select to authenticated using ((select cc_private.mobile_allowed(false)))',ns,t);
    execute format('create policy cc_insert on %I.chapchap_%s as restrictive for insert to authenticated with check ((select cc_private.mobile_allowed(true)))',ns,t);
    execute format('create policy cc_update on %I.chapchap_%s as restrictive for update to authenticated using ((select cc_private.mobile_allowed(true)))',ns,t);
    execute format('create policy cc_delete on %I.chapchap_%s as restrictive for delete to authenticated using ((select cc_private.mobile_allowed(true)))',ns,t);
  end loop;
end $$;
-- Definer functions bypass RLS. Guard the actual write sinks, including batch chat,
-- token registration and guest redemption, without relying on a mobile upgrade.
create function cc_private.guard_mobile() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then return new; end if;
  -- Console commands are SECURITY DEFINER and verified by cc_private.is_staff();
  -- every other definer sink (chat, guest, push) is a mobile write and must obey
  -- the ban/block/suspension/maintenance rules.
  if not cc_private.is_staff() and not cc_private.mobile_allowed(true) then
    raise insufficient_privilege using message='mobile writes restricted';
  end if;
  if tg_table_name='chapchap_profiles' then
    perform pg_advisory_xact_lock(hashtextextended(new.id::text,18));
    if exists(select from public.chapchap_admins where user_id=new.id) or
       exists(select from public.chapchap_platform_settings where maintenance) then
      raise insufficient_privilege using message='enrollment restricted';
    end if;
  end if;
  return new;
end $$;
create function cc_private.guard_guest() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,18));
  if exists(select from public.chapchap_admins where user_id=new.user_id) then
    raise insufficient_privilege using message='staff cannot redeem guest access';
  end if;
  return new;
end $$;
create trigger cc_guest before insert or update on public.chapchap_guest_grants for each row execute function cc_private.guard_guest();
create trigger cc_guard before insert on cc_private.chapchap_profiles for each row execute function cc_private.guard_mobile();
do $$ declare t text; begin
  foreach t in array array['chat_convos','chat_members','chat_messages','chat_message_hidden','chat_reactions',
    'chat_logs','chat_declarations','blocks','push_tokens','guest_grants','code_attempts'] loop
    execute format('create trigger cc_guard before insert or update or delete on public.chapchap_%s for each statement execute function cc_private.guard_mobile()',t);
  end loop;
end $$;
-- ACL sweep: everything SECURITY DEFINER in `public` is console-only. Repeated at
-- the end of every later migration, because a CREATE OR REPLACE FUNCTION copies
-- the *old* function's ACL and a newly created overload inherits the default
-- PUBLIC EXECUTE.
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
revoke all on all functions in schema cc_private from public,anon,authenticated;
grant execute on function cc_private.mobile_allowed(boolean),cc_private.visible_actor(uuid),
  cc_private.visible_post(uuid),cc_private.visible_blob(uuid,text) to authenticated;
commit;
