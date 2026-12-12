begin;
lock table public.chapchap_audit_log in access exclusive mode;
do $$ begin
  if exists(select from public.chapchap_audit_log where action='enforcement.probe') then
    raise exception 'Active deployment: preserve evidence and roll forward instead';
  end if;
end $$;
drop function if exists public.chapchap_admin_audit_probe(uuid,text,jsonb);
commit;
