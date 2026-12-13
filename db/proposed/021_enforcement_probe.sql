-- 021: audited record of an operator checking a real mobile session's enforcement.
-- The check itself runs on a *mobile* connection as role `authenticated`, so RLS
-- applies; this migration only stores its outcome.
begin;
create function public.chapchap_admin_audit_probe(target uuid, why text, result jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare p cc_private.chapchap_profiles;
begin
  perform cc_private.staff_role();
  select * into strict p from cc_private.chapchap_profiles where id=target;
  perform cc_private.authorize(p.school_id);
  if result is null or jsonb_typeof(result)<>'object' then raise exception 'result required'; end if;
  if length(result::text)>4000 then raise exception 'result too large'; end if;
  perform cc_private.log_event('enforcement.probe',target,why,null,result);
end $$;
revoke all on function public.chapchap_admin_audit_probe(uuid,text,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    execute 'revoke all on function public.chapchap_admin_audit_probe(uuid,text,jsonb) from service_role';
  end if;
end $$;
grant execute on function public.chapchap_admin_audit_probe(uuid,text,jsonb) to authenticated;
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
