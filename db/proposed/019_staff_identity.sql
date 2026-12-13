-- 019: read-only identity and scope for the server shell.
-- Apply after 018. Separated so 018 and its evidence stay unchanged.
-- The shell needs to know the operator's role and school scope to decide what to
-- render, so expose one narrow, non-audited RPC. It returns no private data,
-- performs no mutation, and returns null for anyone who is not an active
-- aal2 admin — it is the same predicate every command uses (cc_private.is_staff).
begin;

create function public.chapchap_admin_whoami()
returns jsonb language plpgsql security definer set search_path='' as $$
declare staff_role text;
begin
  if not cc_private.is_staff() then return null; end if;
  select role into staff_role from public.chapchap_admins where user_id=auth.uid() and active;
  if staff_role is null then return null; end if;
  return jsonb_build_object(
    'role',staff_role,
    'schools',coalesce((select jsonb_agg(school_id order by school_id)
      from public.chapchap_admin_schools where user_id=auth.uid()),'[]'::jsonb));
end $$;

revoke all on function public.chapchap_admin_whoami() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    execute 'revoke all on function public.chapchap_admin_whoami() from service_role';
  end if;
end $$;
grant execute on function public.chapchap_admin_whoami() to authenticated;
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
