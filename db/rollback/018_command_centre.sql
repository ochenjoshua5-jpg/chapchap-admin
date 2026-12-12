-- Only for unused installations. Do NOT drop evidence or silently unban anyone.
begin;
lock table public.chapchap_audit_log in access exclusive mode;
do $$ begin
  if exists(select from public.chapchap_audit_log) or exists(select from public.chapchap_appeals) then
    raise exception 'Active deployment: preserve evidence and roll forward instead';
  end if;
end $$;
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
    ('chapchap_admin_access','chapchap_admin_profile','chapchap_admin_post','chapchap_admin_case',
     'chapchap_admin_announcement','chapchap_admin_maintenance','chapchap_admin_school_code','chapchap_admin_dm') loop
    execute format('drop function %s',f);
  end loop;
end $$;
drop policy cc_notifications on public.chapchap_notifications;
drop policy cc_notice on public.chapchap_announcements;
do $$ declare ddl text:=pg_get_functiondef('public.chapchap_enroll(uuid,text,text)'::regprocedure); begin
  drop function public.chapchap_enroll(uuid,text,text);
  drop view public.chapchap_profiles;
  alter table cc_private.chapchap_profiles set schema public;
  -- Rebind the legacy SETOF return type to the public projection, keeping 016 validation.
  execute ddl;
  revoke all on function public.chapchap_enroll(uuid,text,text) from public,anon;
  grant execute on function public.chapchap_enroll(uuid,text,text) to authenticated;
end $$;
-- Remove only the restrictive policies and triggers added by 018.
do $$ declare t text; p text; begin
  foreach t in array array['profiles','posts','preferences','follows','post_likes','post_reposts','blobs',
    'notifications','reports','appeals','announcements','chat_convos','chat_members','chat_messages',
    'chat_message_hidden','chat_reactions','chat_logs','chat_declarations','blocks'] loop
    foreach p in array array['cc_read','cc_insert','cc_update','cc_delete'] loop
      execute format('drop policy %I on public.chapchap_%s',p,t);
    end loop;
  end loop;
  foreach t in array array['profiles','chat_convos','chat_members','chat_messages','chat_message_hidden','chat_reactions',
    'chat_logs','chat_declarations','blocks','push_tokens','guest_grants','code_attempts'] loop
    execute format('drop trigger cc_guard on public.chapchap_%s',t);
  end loop;
end $$;
drop policy cc_actor on public.chapchap_profiles;
drop policy cc_content on public.chapchap_posts;
drop policy cc_media on public.chapchap_blobs;
drop policy cc_likes on public.chapchap_post_likes;
drop policy cc_reposts on public.chapchap_post_reposts;
drop policy cc_follows on public.chapchap_follows;
drop policy cc_dm on public.chapchap_chat_messages;
drop policy cc_reports on public.chapchap_reports;
drop table public.chapchap_admin_schools,public.chapchap_admins,public.chapchap_audit_log,
  public.chapchap_platform_settings,public.chapchap_announcements,public.chapchap_appeals;
alter table public.chapchap_reports drop column status,drop column resolution;
alter table public.chapchap_posts drop column hidden_at,drop column deleted_at,drop column featured;
alter table public.chapchap_profiles drop column warned,drop column suspended_until,drop column banned,drop column deleted_at;
grant select on public.chapchap_profiles,public.chapchap_reports_review to authenticated;
grant select,insert,update(status,moderation_notes,assigned_to,reviewer_id,updated_at) on public.chapchap_report_reviews to authenticated;
grant delete on public.chapchap_posts to authenticated;
grant all on public.chapchap_preferences to authenticated;
drop trigger cc_guest on public.chapchap_guest_grants;
drop function cc_private.guard_guest(),cc_private.guard_mobile(),cc_private.immutable_log(),
  cc_private.log_event(text,uuid,text,jsonb,jsonb),cc_private.authorize(uuid,boolean),
  cc_private.staff_role(),cc_private.visible_actor(uuid),cc_private.mobile_allowed(boolean),
  cc_private.visible_post(uuid),cc_private.raw_cid(text),cc_private.visible_blob(uuid,text);
drop schema cc_private;
revoke usage on schema public from chapchap_gateway;
drop role chapchap_gateway;
-- Deliberately never restore the exposed universal secret.
commit;
