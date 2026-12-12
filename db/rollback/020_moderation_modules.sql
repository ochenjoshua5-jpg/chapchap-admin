-- Only for unused installations. Never drop audit evidence.
begin;
lock table public.chapchap_audit_log in access exclusive mode;
do $$ begin
  if exists(select from public.chapchap_audit_log where action like 'dm.%' or action like 'report.%'
      or action in ('profile.edit','media.hide','media.restore')) then
    raise exception 'Active deployment: preserve evidence and roll forward instead';
  end if;
end $$;
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
    ('chapchap_admin_users','chapchap_admin_user','chapchap_admin_profile_edit','chapchap_admin_profile',
     'chapchap_admin_posts','chapchap_admin_post','chapchap_admin_post_detail','chapchap_admin_blobs','chapchap_admin_media',
     'chapchap_admin_reports','chapchap_admin_report','chapchap_admin_report_assign',
     'chapchap_admin_conversations','chapchap_admin_conversation','chapchap_admin_message',
     'chapchap_admin_conversation_participants','chapchap_admin_dm_export','chapchap_admin_oversight_audit') loop
    execute format('drop function %s',f);
  end loop;
end $$;
drop function cc_private.global_staff(),cc_private.in_scope(uuid),cc_private.report_in_scope(uuid);
-- restore 018 policy bodies before dropping the columns they reference
drop policy cc_dm on public.chapchap_chat_messages;
create policy cc_dm on public.chapchap_chat_messages as restrictive for select to authenticated
  using(cc_private.visible_actor(sender_id));
drop policy cc_media on public.chapchap_blobs;
create policy cc_media on public.chapchap_blobs as restrictive for select to authenticated
  using(cc_private.visible_blob(owner_id,path));
alter table cc_private.chapchap_profiles drop column blocked;
alter table public.chapchap_blobs drop column hidden_at;
alter table public.chapchap_chat_messages drop column moderator_hidden_at,drop column moderator_deleted_at;
create or replace function cc_private.mobile_allowed(writing boolean) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and not exists(select from public.chapchap_admins where user_id=auth.uid())
    and not exists(select from cc_private.chapchap_profiles where id=auth.uid() and
      (banned or deleted_at is not null or (writing and suspended_until>now())))
    and (not writing or exists(select from public.chapchap_platform_settings where not maintenance))
$$;
revoke all on function cc_private.mobile_allowed(boolean) from public,anon,authenticated,chapchap_gateway;
grant execute on function cc_private.mobile_allowed(boolean) to authenticated;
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
  perform cc_private.log_event('profile.'||op,target,why,prior,jsonb_build_object('warned',p.warned,
    'suspended_until',p.suspended_until,'banned',p.banned,'deleted_at',p.deleted_at));
end $$;
revoke all on function public.chapchap_admin_profile(uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.chapchap_admin_profile(uuid,text,text,timestamptz) to chapchap_gateway;
commit;
