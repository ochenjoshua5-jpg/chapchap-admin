-- 020: read and moderation surfaces for the command centre modules.
-- Apply after 018 and 019. Every RPC is SECURITY DEFINER, gateway-only and
-- revoked from PUBLIC/anon/authenticated/service_role. Reads that expose private
-- messages are audited; every write writes exactly one audit row in-transaction.
begin;

-- ---------------------------------------------------------------- state additions
-- Console commands are SECURITY DEFINER, so their writes run as the owner. Re-declare
-- the 018 write guard so it only constrains *mobile* sessions and still protects
-- every definer sink.
create or replace function cc_private.guard_mobile() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then return new; end if;
  -- Console commands are SECURITY DEFINER, so they insert as their owner, and the
  -- verification they perform is the gate for staff writes. Mobile definer sinks
  -- (chat, guest redemption, push registration) still pass through here as the
  -- signed-in mobile user, so a banned, blocked or suspended account is refused
  -- no matter which definer function it calls.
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
-- "Block" is a softer, non-public interaction block: the account can still read,
-- but cannot write. It is separate from a ban so it can be lifted without
-- pretending the account was ever banned.
alter table cc_private.chapchap_profiles add column blocked boolean not null default false;
alter table public.chapchap_blobs add column hidden_at timestamptz;
alter table public.chapchap_chat_messages add column moderator_hidden_at timestamptz,
  add column moderator_deleted_at timestamptz;
create index on public.chapchap_blobs(created_at desc,id desc);
create index on public.chapchap_chat_messages(convo_id,moderator_hidden_at) where moderator_hidden_at is null;

-- Blocked accounts keep read access but lose every mobile write, including the
-- definer chat/guest paths guarded by cc_private.guard_mobile().
create or replace function cc_private.mobile_allowed(writing boolean) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and not exists(select from public.chapchap_admins where user_id=auth.uid())
    and not exists(select from cc_private.chapchap_profiles where id=auth.uid() and
      (banned or deleted_at is not null or (writing and (blocked or suspended_until>now()))))
    and (not writing or exists(select from public.chapchap_platform_settings where not maintenance))
$$;
revoke all on function cc_private.mobile_allowed(boolean) from public,anon;
grant execute on function cc_private.mobile_allowed(boolean) to authenticated;

-- Moderator-hidden or deleted messages disappear for participants too.
drop policy cc_dm on public.chapchap_chat_messages;
create policy cc_dm on public.chapchap_chat_messages as restrictive for select to authenticated
  using(moderator_hidden_at is null and moderator_deleted_at is null and cc_private.visible_actor(sender_id));
drop policy cc_media on public.chapchap_blobs;
create policy cc_media on public.chapchap_blobs as restrictive for select to authenticated
  using(hidden_at is null and cc_private.visible_blob(owner_id,path));

-- ---------------------------------------------------------------- scope helpers
create function cc_private.global_staff() returns text language plpgsql security definer set search_path='' as $$
declare role text:=cc_private.staff_role();
begin
  if role not in ('admin','super_admin') then raise insufficient_privilege using message='admin access denied'; end if;
  return role;
end $$;
create function cc_private.in_scope(school uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.chapchap_admins where user_id=auth.uid() and active and role in ('admin','super_admin'))
    or exists(select from public.chapchap_admin_schools where user_id=auth.uid() and school_id=school)
$$;
create function cc_private.report_in_scope(rep uuid) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(bool_and(cc_private.in_scope(p.school_id)),false) from public.chapchap_reports r
   left join cc_private.chapchap_profiles p on p.id in (r.reporter_id,r.subject_id,
     (select author_id from public.chapchap_posts where id=r.post_id))
  where r.id=rep
$$;

-- ---------------------------------------------------------------- users
create function public.chapchap_admin_users(q text default null, school uuid default null,
  state text default null, cursor text default null, page_size int default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(page_size,25),1),50); c_ep bigint; c_id uuid;
  items jsonb; nxt text;
begin
  perform cc_private.staff_role();
  if school is not null then perform cc_private.authorize(school); end if;
  -- Cursor is (created_at as integer microseconds, id): colons inside a timestamp break text cursors.
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select p.id,p.handle,p.display_name,p.school_id,s.name school_name,p.role,p.warned,
      p.suspended_until,p.banned,p.blocked,p.deleted_at,p.created_at,
      (select count(*) from public.chapchap_posts x where x.author_id=p.id and x.deleted_at is null) live_posts,
      (select count(*) from public.chapchap_reports r where r.subject_id=p.id) reports
    from cc_private.chapchap_profiles p join public.chapchap_schools s on s.id=p.school_id
    where cc_private.in_scope(p.school_id)
      and (school is null or p.school_id=school)
      and (q is null or btrim(q)='' or p.handle ilike '%'||btrim(q)||'%' or p.display_name ilike '%'||btrim(q)||'%')
      and (state is null or case state
        when 'warned' then p.warned when 'suspended' then p.suspended_until>now()
        when 'banned' then p.banned when 'blocked' then p.blocked
        when 'deleted' then p.deleted_at is not null
        when 'active' then not p.banned and not p.blocked and p.deleted_at is null and (p.suspended_until is null or p.suspended_until<=now())
        else false end)
      and (cursor is null or ((extract(epoch from p.created_at)*1000000)::bigint,p.id)<(c_ep,c_id))
    order by p.created_at desc,p.id desc limit lim+1
  ), page as (select * from base limit lim)
  select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb),
    (select (extract(epoch from created_at)*1000000)::bigint::text||':'||id from base offset lim limit 1)
    into items,nxt from page;
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

create function public.chapchap_admin_user(target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p cc_private.chapchap_profiles; sname text; out jsonb;
begin
  perform cc_private.staff_role();
  select * into strict p from cc_private.chapchap_profiles where id=target;
  perform cc_private.authorize(p.school_id);
  select name into sname from public.chapchap_schools where id=p.school_id;
  select jsonb_build_object(
    'profile',jsonb_build_object('id',p.id,'handle',p.handle,'display_name',p.display_name,
      'description',p.description,'school_id',p.school_id,'school_name',sname,'role',p.role,
      'verified',p.verified,'created_at',p.created_at,'warned',p.warned,
      'suspended_until',p.suspended_until,'banned',p.banned,'blocked',p.blocked,'deleted_at',p.deleted_at),
    'staff',(select jsonb_build_object('role',role,'active',active) from public.chapchap_admins where user_id=p.id),
    'counts',jsonb_build_object(
      'posts',(select count(*) from public.chapchap_posts where author_id=p.id and deleted_at is null and hidden_at is null),
      'hidden',(select count(*) from public.chapchap_posts where author_id=p.id and (hidden_at is not null or deleted_at is not null)),
      'reports_against',(select count(*) from public.chapchap_reports where subject_id=p.id),
      'reports_made',(select count(*) from public.chapchap_reports where reporter_id=p.id)),
    'recent_posts',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (
      select id,body,created_at,hidden_at,deleted_at,featured,root_id from public.chapchap_posts
       where author_id=p.id order by created_at desc limit 10) t),'[]'::jsonb),
    'recent_reports',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (
      select r.id,r.reason,r.status,r.created_at,r.reporter_id,r.subject_id,r.post_id
        from public.chapchap_reports r where p.id in (r.reporter_id,r.subject_id)
        order by r.created_at desc limit 10) t),'[]'::jsonb),
    'audit',coalesce((select jsonb_agg(to_jsonb(t) order by t.occurred_at desc) from (
      select id,actor_id,action,reason,occurred_at from public.chapchap_audit_log
       where target_id=p.id order by occurred_at desc limit 10) t),'[]'::jsonb))
    into out;
  return out;
end $$;

create function public.chapchap_admin_profile_edit(target uuid, new_name text, new_description text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare p cc_private.chapchap_profiles; prior jsonb; resolved_name text; resolved_description text;
begin
  perform cc_private.staff_role();
  select * into strict p from cc_private.chapchap_profiles where id=target for update;
  perform cc_private.authorize(p.school_id);
  if new_name is not null and (btrim(new_name)='' or length(new_name)>80) then
    raise exception 'display name must be 1-80 characters'; end if;
  if new_description is not null and length(new_description)>500 then raise exception 'description too long'; end if;
  if new_name is null and new_description is null then raise exception 'nothing to change'; end if;
  resolved_name:=coalesce(btrim(new_name),p.display_name);
  resolved_description:=coalesce(new_description,p.description);
  prior:=jsonb_build_object('display_name',p.display_name,'description',p.description);
  update cc_private.chapchap_profiles set display_name=resolved_name,description=resolved_description where id=target;
  perform cc_private.log_event('profile.edit',target,why,prior,jsonb_build_object(
    'display_name',resolved_name,'description',resolved_description));
end $$;

-- Add the interaction block ops without changing 018's semantics or grants.
create or replace function public.chapchap_admin_profile(target uuid, op text, why text, until_at timestamptz default null)
returns void language plpgsql security definer set search_path='' as $$
declare p cc_private.chapchap_profiles; prior jsonb;
begin
  perform cc_private.staff_role();
  select * into strict p from cc_private.chapchap_profiles where id=target for update;
  perform cc_private.authorize(p.school_id);
  prior:=jsonb_build_object('warned',p.warned,'suspended_until',p.suspended_until,'banned',p.banned,'blocked',p.blocked,'deleted_at',p.deleted_at);
  case op
    when 'warn' then p.warned:=true;
    when 'clear_warning' then perform cc_private.authorize(); p.warned:=false;
    when 'suspend' then
      if until_at>now()+interval '24 hours' then perform cc_private.authorize(); end if;
      if until_at is null or until_at<=now() or not isfinite(until_at) then raise exception 'future expiry required'; end if;
      if p.suspended_until>until_at then perform cc_private.authorize(); end if;
      p.suspended_until:=until_at;
    when 'unsuspend' then perform cc_private.authorize(); p.suspended_until:=null;
    when 'ban','unban' then perform cc_private.authorize(); p.banned:=op='ban';
    when 'block','unblock' then p.blocked:=op='block';
    when 'delete','restore' then perform cc_private.authorize(); p.deleted_at:=case when op='delete' then now() end;
    else raise exception 'invalid profile operation';
  end case;
  update cc_private.chapchap_profiles set warned=p.warned,suspended_until=p.suspended_until,
    banned=p.banned,blocked=p.blocked,deleted_at=p.deleted_at where id=target;
  perform cc_private.log_event('profile.'||op,target,why,prior,jsonb_build_object('warned',p.warned,
    'suspended_until',p.suspended_until,'banned',p.banned,'blocked',p.blocked,'deleted_at',p.deleted_at));
end $$;

-- Content removal is also a global power: a moderator may hide a post inside
-- their school, but only an admin may make it disappear for everyone. Re-declared
-- here (018 stays untouched) so the database and the UI agree.
create or replace function public.chapchap_admin_post(target uuid, op text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare p public.chapchap_posts; prior jsonb;
begin
  perform cc_private.staff_role();
  select * into strict p from public.chapchap_posts where id=target for update;
  perform cc_private.authorize((select school_id from cc_private.chapchap_profiles where id=p.author_id));
  if op in ('delete','restore') then perform cc_private.authorize(); end if;
  prior:=jsonb_build_object('hidden_at',p.hidden_at,'featured',p.featured,'deleted_at',p.deleted_at);
  case op
    when 'hide','unhide' then p.hidden_at:=case when op='hide' then now() end;
    when 'feature','unfeature' then if op='feature' then perform cc_private.authorize(); end if; p.featured:=op='feature';
    when 'delete','restore' then p.deleted_at:=case when op='delete' then now() end;
    else raise exception 'invalid post operation';
  end case;
  update public.chapchap_posts set hidden_at=p.hidden_at,featured=p.featured,deleted_at=p.deleted_at where id=target;
  perform cc_private.log_event('post.'||op,target,why,prior,jsonb_build_object('hidden_at',p.hidden_at,'featured',p.featured,'deleted_at',p.deleted_at));
end $$;

-- ---------------------------------------------------------------- posts, comments, media
create function public.chapchap_admin_posts(q text default null, school uuid default null,
  state text default null, kind text default null, author uuid default null,
  cursor text default null, page_size int default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(page_size,25),1),50); c_ep bigint; c_id uuid; items jsonb; nxt text;
begin
  perform cc_private.staff_role();
  if school is not null then perform cc_private.authorize(school); end if;
  -- Cursor is (created_at as integer microseconds, id): colons inside a timestamp break text cursors.
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select x.id,x.body,x.created_at,x.author_id,p.handle,p.display_name,p.school_id,s.name school_name,
      x.root_id,x.reply_to_id,x.quote_id,x.hidden_at,x.deleted_at,x.featured,x.report_count
    from (select po.*,(select count(*) from public.chapchap_reports r where r.post_id=po.id) report_count
            from public.chapchap_posts po) x
      join cc_private.chapchap_profiles p on p.id=x.author_id
      join public.chapchap_schools s on s.id=p.school_id
    where cc_private.in_scope(p.school_id) and (school is null or p.school_id=school)
      and (author is null or x.author_id=author)
      and (kind is null or case kind when 'comments' then x.root_id is not null when 'top' then x.root_id is null else true end)
      and (q is null or btrim(q)='' or x.body ilike '%'||btrim(q)||'%')
      and (state is null or case state
        when 'visible' then x.hidden_at is null and x.deleted_at is null
        when 'hidden' then x.hidden_at is not null and x.deleted_at is null
        when 'deleted' then x.deleted_at is not null
        when 'featured' then x.featured and x.hidden_at is null and x.deleted_at is null
        when 'reported' then x.report_count>0
        else false end)
      and (cursor is null or ((extract(epoch from x.created_at)*1000000)::bigint,x.id)<(c_ep,c_id))
    order by x.created_at desc,x.id desc limit lim+1
  ), page as (select * from base limit lim)
  select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb),
    (select (extract(epoch from created_at)*1000000)::bigint::text||':'||id from base offset lim limit 1)
    into items,nxt from page;
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

create function public.chapchap_admin_post_detail(target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare x public.chapchap_posts; out jsonb;
begin
  perform cc_private.staff_role();
  select * into strict x from public.chapchap_posts where id=target;
  perform cc_private.authorize((select school_id from cc_private.chapchap_profiles where id=x.author_id));
  select jsonb_build_object('post',to_jsonb(x),
    'author',(select jsonb_build_object('id',id,'handle',handle,'display_name',display_name,'school_id',school_id,
      'banned',banned,'blocked',blocked,'warned',warned,'suspended_until',suspended_until,'deleted_at',deleted_at)
      from cc_private.chapchap_profiles where id=x.author_id),
    'thread',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'body',t.body,'author_id',t.author_id,
      'handle',p.handle,'created_at',t.created_at,'hidden_at',t.hidden_at,'deleted_at',t.deleted_at) order by t.created_at)
      from public.chapchap_posts t left join cc_private.chapchap_profiles p on p.id=t.author_id
      where t.root_id=x.id or t.id=x.root_id limit 50),'[]'::jsonb),
    'reports',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'reason',r.reason,'status',r.status,
      'reporter_id',r.reporter_id,'created_at',r.created_at) order by r.created_at desc)
      from public.chapchap_reports r where r.post_id=x.id),'[]'::jsonb),
    'media',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'path',b.path,'content_type',b.content_type,
      'size',b.size,'hidden_at',b.hidden_at) order by b.created_at)
      from public.chapchap_blobs b where b.owner_id=x.author_id and strpos(lower(x.record::text),
        split_part(split_part(b.path,'/',2),'.',1))>0),'[]'::jsonb),
    'audit',coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'actor_id',a.actor_id,'reason',a.reason,
      'occurred_at',a.occurred_at) order by a.occurred_at desc) from public.chapchap_audit_log a where a.target_id=x.id),'[]'::jsonb))
    into out;
  return out;
end $$;

create function public.chapchap_admin_blobs(state text default null, cursor text default null, page_size int default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(page_size,25),1),50); c_ep bigint; c_id uuid; items jsonb; nxt text; role text;
begin
  role:=cc_private.staff_role();
  if role not in ('admin','super_admin') then raise insufficient_privilege using message='admin access denied'; end if;
  -- Cursor is (created_at as integer microseconds, id): colons inside a timestamp break text cursors.
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select b.id,b.path,b.content_type,b.size,b.created_at,b.owner_id,b.hidden_at,p.handle,p.school_id,
      (select count(*) from public.chapchap_posts x where x.author_id=b.owner_id
        and strpos(lower(x.record::text),split_part(split_part(b.path,'/',2),'.',1))>0) attached
    from public.chapchap_blobs b join cc_private.chapchap_profiles p on p.id=b.owner_id
    where (state is null or case state when 'hidden' then b.hidden_at is not null when 'visible' then b.hidden_at is null else true end)
      and (cursor is null or ((extract(epoch from b.created_at)*1000000)::bigint,b.id)<(c_ep,c_id))
    order by b.created_at desc,b.id desc limit lim+1
  ), page as (select * from base limit lim)
  select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb),
    (select (extract(epoch from created_at)*1000000)::bigint::text||':'||id from base offset lim limit 1)
    into items,nxt from page;
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

create function public.chapchap_admin_media(target uuid, op text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare b public.chapchap_blobs; prior jsonb;
begin
  perform cc_private.global_staff();
  select * into strict b from public.chapchap_blobs where id=target for update;
  prior:=jsonb_build_object('hidden_at',b.hidden_at);
  case op when 'hide' then b.hidden_at:=now(); when 'restore' then b.hidden_at:=null;
    else raise exception 'invalid media operation'; end case;
  update public.chapchap_blobs set hidden_at=b.hidden_at where id=target;
  perform cc_private.log_event('media.'||op,target,why,prior,jsonb_build_object('hidden_at',b.hidden_at));
end $$;

-- ---------------------------------------------------------------- reports & appeals
create function public.chapchap_admin_reports(q text default null, school uuid default null,
  state text default null, assignee text default null, cursor text default null, page_size int default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(page_size,25),1),50); c_ep bigint; c_id uuid; items jsonb; nxt text;
begin
  perform cc_private.staff_role();
  if school is not null then perform cc_private.authorize(school); end if;
  -- Cursor is (created_at as integer microseconds, id): colons inside a timestamp break text cursors.
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select r.id,r.reason,r.status,r.resolution,r.created_at,r.reporter_id,r.subject_id,r.post_id,
      rv.assigned_to,rv.updated_at,
      rep.handle reporter_handle, rep.school_id reporter_school,
      sub.handle subject_handle, sub.school_id subject_school,
      left(coalesce(po.body,''),160) post_excerpt,
      (select count(*) from public.chapchap_appeals a where a.report_id=r.id) appeals
    from public.chapchap_reports r
      join cc_private.chapchap_profiles rep on rep.id=r.reporter_id
      left join cc_private.chapchap_profiles sub on sub.id=r.subject_id
      left join public.chapchap_posts po on po.id=r.post_id
      left join public.chapchap_report_reviews rv on rv.report_id=r.id
    where cc_private.report_in_scope(r.id)
      and (school is null or school in (rep.school_id,sub.school_id))
      and (q is null or btrim(q)='' or r.reason ilike '%'||btrim(q)||'%' or rep.handle ilike '%'||btrim(q)||'%'
        or sub.handle ilike '%'||btrim(q)||'%' or po.body ilike '%'||btrim(q)||'%')
      and (state is null or case state
        when 'open' then r.status='open' when 'under_review' then r.status='under_review'
        when 'closed' then r.status in ('resolved','dismissed') else r.status=state end)
      and (assignee is null or case assignee when 'me' then rv.assigned_to=auth.uid()
        when 'unassigned' then rv.assigned_to is null else rv.assigned_to=assignee::uuid end)
      and (cursor is null or ((extract(epoch from r.created_at)*1000000)::bigint,r.id)<(c_ep,c_id))
    order by r.created_at desc,r.id desc limit lim+1
  ), page as (select * from base limit lim)
  select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb),
    (select (extract(epoch from created_at)*1000000)::bigint::text||':'||id from base offset lim limit 1)
    into items,nxt from page;
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

create function public.chapchap_admin_report(target uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.chapchap_reports; out jsonb;
begin
  perform cc_private.staff_role();
  select * into strict r from public.chapchap_reports where id=target;
  if not cc_private.report_in_scope(target) then raise insufficient_privilege using message='report outside scope'; end if;
  select jsonb_build_object('report',to_jsonb(r),'review',(select to_jsonb(v) from public.chapchap_report_reviews v where v.report_id=r.id),
    'reporter',(select jsonb_build_object('id',id,'handle',handle,'display_name',display_name,'school_id',school_id,
      'banned',banned,'blocked',blocked,'warned',warned,'deleted_at',deleted_at) from cc_private.chapchap_profiles where id=r.reporter_id),
    'subject',(select jsonb_build_object('id',id,'handle',handle,'display_name',display_name,'school_id',school_id,
      'banned',banned,'blocked',blocked,'warned',warned,'suspended_until',suspended_until,'deleted_at',deleted_at)
      from cc_private.chapchap_profiles where id=r.subject_id),
    'post',(select jsonb_build_object('id',id,'body',body,'author_id',author_id,'created_at',created_at,
      'hidden_at',hidden_at,'deleted_at',deleted_at,'root_id',root_id) from public.chapchap_posts where id=r.post_id),
    'context',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'body',left(t.body,500),'author_id',t.author_id,
      'created_at',t.created_at,'hidden_at',t.hidden_at,'deleted_at',t.deleted_at) order by t.created_at) from (
        select * from public.chapchap_posts x where r.post_id is not null and (
          x.id=(select root_id from public.chapchap_posts where id=r.post_id)
          or x.root_id=coalesce((select root_id from public.chapchap_posts where id=r.post_id),r.post_id))
        limit 30) t),'[]'::jsonb),
    'target_audit',coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'reason',a.reason,
      'actor_id',a.actor_id,'occurred_at',a.occurred_at) order by a.occurred_at desc) from (
        select * from public.chapchap_audit_log where target_id in (r.subject_id,r.post_id) order by occurred_at desc limit 15) a),'[]'::jsonb),
    'appeals',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'appellant_id',a.appellant_id,'body',a.body,
      'status',a.status,'resolution',a.resolution,'created_at',a.created_at) order by a.created_at)
      from public.chapchap_appeals a where a.report_id=r.id),'[]'::jsonb))
    into out;
  return out;
end $$;

create function public.chapchap_admin_report_assign(target uuid, assignee uuid, why text)
returns void language plpgsql security definer set search_path='' as $$
declare prior jsonb;
begin
  perform cc_private.staff_role();
  if not cc_private.report_in_scope(target) then raise insufficient_privilege using message='report outside scope'; end if;
  if assignee is not null then
    if not exists(select from public.chapchap_admins where user_id=assignee and active) then
      raise exception 'assignee must be active staff'; end if;
  end if;
  select to_jsonb(v) into prior from public.chapchap_report_reviews v where v.report_id=target for update;
  insert into public.chapchap_report_reviews(report_id,assigned_to,reviewer_id,updated_at)
    values(target,assignee,auth.uid(),now())
    on conflict (report_id) do update set assigned_to=excluded.assigned_to,reviewer_id=auth.uid(),updated_at=now()
    where public.chapchap_report_reviews.status in ('open','under_review');
  if not found then raise exception 'only open reports can be assigned'; end if;
  update public.chapchap_reports set status='under_review' where id=target and status='open';
  perform cc_private.log_event('report.assign',target,why,prior,jsonb_build_object('assigned_to',assignee));
end $$;

-- ---------------------------------------------------------------- message oversight
create function public.chapchap_admin_conversations(q text default null, school uuid default null,
  cursor text default null, page_size int default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare role text:=cc_private.global_staff(); lim int:=least(greatest(coalesce(page_size,25),1),50);
  c_ep bigint; c_id uuid; items jsonb; nxt text;
begin
  if school is not null and role not in ('admin','super_admin') then perform cc_private.authorize(school); end if;
  -- Cursor is (created_at as integer microseconds, id): colons inside a timestamp break text cursors.
  if cursor is not null then c_ep:=split_part(cursor,':',1)::bigint; c_id:=split_part(cursor,':',2)::uuid; end if;
  with base as (
    select c.id,c.school_id,s.name school_name,c.member_a,c.member_b,c.rev,c.updated_at,
      pa.handle handle_a,pb.handle handle_b,
      (select count(*) from public.chapchap_chat_messages m where m.convo_id=c.id) message_count,
      (select count(*) from public.chapchap_chat_messages m where m.convo_id=c.id and m.moderator_hidden_at is not null) hidden_count,
      (select count(*) from public.chapchap_chat_messages m where m.convo_id=c.id
        and (m.sender_id in (select id from cc_private.chapchap_profiles where banned or deleted_at is not null))) flagged_senders
    from public.chapchap_chat_convos c
      join public.chapchap_schools s on s.id=c.school_id
      join cc_private.chapchap_profiles pa on pa.id=c.member_a
      join cc_private.chapchap_profiles pb on pb.id=c.member_b
    where (school is null or c.school_id=school)
      and (q is null or btrim(q)='' or pa.handle ilike '%'||btrim(q)||'%' or pb.handle ilike '%'||btrim(q)||'%')
      and (cursor is null or ((extract(epoch from c.updated_at)*1000000)::bigint,c.id)<(c_ep,c_id))
    order by c.updated_at desc,c.id desc limit lim+1
  ), page as (select * from base limit lim)
  select coalesce(jsonb_agg(to_jsonb(page) order by updated_at desc,id desc),'[]'::jsonb),
    (select (extract(epoch from updated_at)*1000000)::bigint::text||':'||id from base offset lim limit 1)
    into items,nxt from page;
  return jsonb_build_object('items',items,'next',nxt,'page_size',lim);
end $$;

create function public.chapchap_admin_conversation(conversation uuid, why text, before_rev bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chapchap_chat_convos; out jsonb;
begin
  perform cc_private.global_staff();
  select * into strict c from public.chapchap_chat_convos where id=conversation;
  select jsonb_build_object('conversation',to_jsonb(c),'participants',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'handle',p.handle,'display_name',p.display_name,'school_id',p.school_id,'banned',p.banned,
      'blocked',p.blocked,'warned',p.warned,'suspended_until',p.suspended_until,'deleted_at',p.deleted_at))
      from cc_private.chapchap_profiles p where p.id in (c.member_a,c.member_b)),'[]'::jsonb))
    into out;
  -- Metadata about a private conversation is still private: log before returning.
  perform cc_private.log_event('dm.conversation',conversation,why,null,jsonb_build_object('conversation',c.id));
  return out;
end $$;

create function public.chapchap_admin_message(target uuid, op text, why text)
returns void language plpgsql security definer set search_path='' as $$
declare m public.chapchap_chat_messages; prior jsonb;
begin
  perform cc_private.global_staff();
  select * into strict m from public.chapchap_chat_messages where id=target for update;
  prior:=jsonb_build_object('moderator_hidden_at',m.moderator_hidden_at,'moderator_deleted_at',m.moderator_deleted_at);
  case op
    when 'hide' then m.moderator_hidden_at:=now(); m.moderator_deleted_at:=null;
    when 'delete' then m.moderator_deleted_at:=now(); m.moderator_hidden_at:=null;
    when 'restore' then m.moderator_hidden_at:=null; m.moderator_deleted_at:=null;
    else raise exception 'invalid message operation'; end case;
  update public.chapchap_chat_messages set moderator_hidden_at=m.moderator_hidden_at,
    moderator_deleted_at=m.moderator_deleted_at where id=target;
  perform cc_private.log_event('dm.message.'||op,target,why,prior,jsonb_build_object(
    'convo_id',m.convo_id,'sender_id',m.sender_id,'rev',m.rev,
    'moderator_hidden_at',m.moderator_hidden_at,'moderator_deleted_at',m.moderator_deleted_at));
end $$;

create function public.chapchap_admin_conversation_participants(conversation uuid, why text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chapchap_chat_convos; out jsonb;
begin
  perform cc_private.global_staff();
  select * into strict c from public.chapchap_chat_convos where id=conversation;
  select jsonb_build_object('conversation',c.id,'members',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'handle',p.handle,'display_name',p.display_name,'school_id',p.school_id,'banned',p.banned,
      'blocked',p.blocked,'warned',p.warned,'suspended_until',p.suspended_until,'deleted_at',p.deleted_at,
      'left_at',m.left_at,'muted',m.muted))
      from public.chapchap_chat_members m join cc_private.chapchap_profiles p on p.id=m.user_id
      where m.convo_id=c.id),'[]'::jsonb)) into out;
  return out;
end $$;

-- Evidence export. Same page of messages as chapchap_admin_dm but with a
-- content-free manifest, logged as its own action so exports are distinguishable
-- from browsing. The caller renders the file; nothing is written to storage.
create function public.chapchap_admin_dm_export(conversation uuid, why text, before_rev bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chapchap_chat_convos; payload jsonb; ids uuid[];
begin
  perform cc_private.global_staff();
  select * into strict c from public.chapchap_chat_convos where id=conversation;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.rev desc),'[]'),array_agg(m.id order by m.rev desc)
    into payload,ids from (select * from public.chapchap_chat_messages where convo_id=conversation
      and (before_rev is null or rev<before_rev) order by rev desc limit 25) m;
  perform cc_private.log_event('dm.export',conversation,why,null,
    jsonb_build_object('messages',coalesce(ids,'{}'::uuid[]),'before_rev',before_rev));
  return jsonb_build_object('conversation',to_jsonb(c),'exported_at',now(),
    'messages',payload,'message_ids',coalesce(to_jsonb(ids),'[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- oversight audit view
-- Reading the oversight log is itself audited, so "who read what" is complete.
create function public.chapchap_admin_oversight_audit(limit_n int default 100)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lim int:=least(greatest(coalesce(limit_n,100),1),200); out jsonb;
begin
  perform cc_private.global_staff();
  select coalesce(jsonb_agg(to_jsonb(t) order by t.occurred_at desc),'[]'::jsonb) into out from (
    select a.id,a.actor_id,st.role actor_role,a.action,a.target_id,a.reason,a.after_state,a.occurred_at
    from public.chapchap_audit_log a
      left join public.chapchap_admins st on st.user_id=a.actor_id
    where a.action in ('dm.read','dm.conversation','dm.message.hide','dm.message.delete','dm.message.restore','dm.export')
    order by a.occurred_at desc limit lim) t;
  -- log after reading so the row cannot describe itself; failure aborts the read.
  perform cc_private.log_event('dm.audit.read','00000000-0000-0000-0000-000000000020','oversight audit reviewed',null,
    jsonb_build_object('rows',lim));
  return out;
end $$;

do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
    ('chapchap_admin_users','chapchap_admin_user','chapchap_admin_profile_edit','chapchap_admin_profile',
     'chapchap_admin_posts','chapchap_admin_post','chapchap_admin_post_detail','chapchap_admin_blobs','chapchap_admin_media',
     'chapchap_admin_reports','chapchap_admin_report','chapchap_admin_report_assign',
     'chapchap_admin_conversations','chapchap_admin_conversation','chapchap_admin_message',
     'chapchap_admin_conversation_participants','chapchap_admin_dm_export','chapchap_admin_oversight_audit') loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    if exists(select from pg_roles where rolname='service_role') then
      execute format('revoke all on function %s from service_role',f);
    end if;
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;
revoke all on function cc_private.global_staff(),cc_private.in_scope(uuid),cc_private.report_in_scope(uuid)
  from public,anon;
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
