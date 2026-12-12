-- Only for unused installations. Never drop audit evidence.
begin;
lock table public.chapchap_audit_log in access exclusive mode;
do $$ begin
  if exists(select from public.chapchap_audit_log where action in
      ('school.upsert','school.archive','school.restore','school.code','announcement',
       'guideline.publish','maintenance','admin.access','audit.read','audit.export')
      or action like 'audit.%') then
    raise exception 'Active deployment: preserve evidence and roll forward instead';
  end if;
end $$;

do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
    ('chapchap_admin_schools_list','chapchap_admin_school_upsert','chapchap_admin_school_archive',
     'chapchap_admin_announcements','chapchap_admin_announcement','chapchap_admin_guidelines',
     'chapchap_admin_guideline_publish','chapchap_admin_settings','chapchap_admin_settings_update',
     'chapchap_admin_staff_list','chapchap_admin_staff_set','chapchap_admin_audit',
     'chapchap_admin_audit_facets','chapchap_admin_audit_export','chapchap_admin_analytics') loop
    execute format('drop function %s',f);
  end loop;
end $$;

-- The audit chain must be unwound before its trigger can be removed.
drop trigger if exists chain on public.chapchap_audit_log;
drop function if exists cc_private.chain_log();
alter table public.chapchap_audit_log drop column if exists row_hash, drop column if exists prev_hash;

-- Restore the 018 mobile read surface that 022 narrowed.
revoke select on public.chapchap_announcements from authenticated;
drop policy if exists cc_announcements_read on public.chapchap_announcements;
grant select on public.chapchap_announcements,public.chapchap_platform_settings to authenticated;
drop policy if exists cc_guidelines_read on public.chapchap_guidelines;
revoke all on public.chapchap_guidelines from public,anon,authenticated,chapchap_gateway;
drop table if exists public.chapchap_guidelines;

drop function if exists cc_private.school_open(uuid);
drop function if exists cc_private.school_row(public.chapchap_schools);
drop function if exists cc_private.announcement_row(public.chapchap_announcements);
-- 022 replaced 018's 4-argument announcement RPC with a 6-argument one; restore it.
create function public.chapchap_admin_announcement(school uuid, message text, why text, withdraw uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.chapchap_announcements; prior jsonb;
begin
  perform cc_private.staff_role();
  if withdraw is null then
    if school is not null then perform cc_private.authorize(school); end if;
    perform cc_private.not_blank(message,'announcement body');
    if length(message)>4000 then raise exception 'announcement too long'; end if;
    insert into public.chapchap_announcements(school_id,body) values(school,btrim(message)) returning * into a;
  else
    select to_jsonb(t) into strict prior from public.chapchap_announcements t where id=withdraw and deleted_at is null for update;
    if (prior->>'school_id') is not null then perform cc_private.authorize((prior->>'school_id')::uuid); end if;
    update public.chapchap_announcements set deleted_at=now() where id=withdraw returning * into a;
  end if;
  perform cc_private.log_event('announcement',a.id,why,prior,to_jsonb(a));
  return a.id;
end $$;
drop function if exists cc_private.not_blank(text,text);
drop function if exists cc_private.uid();

alter table public.chapchap_announcements drop column if exists title, drop column if exists kind,
  drop column if exists created_by;
alter table public.chapchap_schools drop column if exists archived_at;
commit;
