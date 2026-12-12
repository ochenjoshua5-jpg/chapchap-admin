-- 019: read-only identity and scope for the server shell.
-- Apply after 018. Separated so 018 and its evidence stay unchanged.
-- 018 deliberately gives the gateway no table privileges and no way to learn its own
-- role. The UI needs that identity to decide what to render, so expose one narrow,
-- non-audited RPC. It returns no private data and performs no mutation.
begin;

create function public.chapchap_admin_whoami()
returns jsonb language plpgsql security definer set search_path='' as $$
declare claims jsonb:=coalesce(auth.jwt(),'{}'); staff_role text;
begin
  if auth.uid() is null
     or claims->>'aal' is distinct from 'aal2'
     or not coalesce(claims->'amr' @> '[{"method":"totp"}]'::jsonb,false)
     or coalesce((claims->>'is_anonymous')::boolean,false)
  then return null; end if;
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
grant execute on function public.chapchap_admin_whoami() to chapchap_gateway;
commit;
