# 018 Command Centre — staging-only runbook

**Proposed, not deployed. Never point these steps at production.** Use a separate disposable local Supabase stack/cluster with no real users. Roles are cluster-wide; a second database in a shared cluster is not sufficient isolation. Record the database name, address and project identity before any DDL. Do not paste secrets into a command, ticket or build log.

## Preflight and replay

1. Use PostgreSQL 15+ with pgTAP installed in `extensions` or `public`, Supabase Auth (`auth.users`, `auth.uid()`, `auth.jwt()`), `anon` and `authenticated`. Use the migration owner with schema/role creation and test `SET ROLE` permissions. Confirm `cc_private` and `chapchap_gateway` do not exist. Do not grant the application owner credentials.
2. Apply **only** migrations 001–017 in lexical order from the [pinned mobile repository](https://github.com/ochenjoshua5-jpg/chapchap/tree/b5fdc44adad6d39117c63eb5fcaef1422fbd8f40/supabase/migrations). No additional schema, data or custom grants are assumed. Check schema ownership, grants, subscriptions, dependencies on the profiles table/row type, and the enrollment function. Compare against a sanitized staging schema before accepting changes. Back up and rehearse a restore.
3. Configure a local libpq service `chapchap_disposable` pointing **only** to that isolated cluster. Check the printed identity before proceeding. Run from this repository root with `psql`, `prove` and Bash:

```sh
export PGSERVICE=chapchap_disposable
psql -X -c 'select current_database(),current_user,inet_server_addr(),version()'
```

```sh
set -euo pipefail
apply()  { for f in db/proposed/018_*.sql db/proposed/019_*.sql db/proposed/020_*.sql db/proposed/021_*.sql; do psql -X -v ON_ERROR_STOP=1 -f "$f"; done; }
revert() { for f in db/rollback/021_*.sql db/rollback/020_*.sql db/rollback/019_*.sql db/rollback/018_*.sql; do psql -X -v ON_ERROR_STOP=1 -f "$f"; done; }
test()   { for f in db/tests/018_*.sql db/tests/019_*.sql db/tests/020_*.sql db/tests/021_*.sql; do tap=$(mktemp); psql -XqAt -v ON_ERROR_STOP=1 -f "$f" > "$tap"; prove -e cat "$tap"; rm -f "$tap"; done; }
apply
test
revert
apply
test
```

Tests insert synthetic identities and roll back, including temporary pgTAP grants. The tests assume a clean baseline. Require **92/92, 8/8, 101/101 and 6/6, twice**. `019` is a separate, additive migration on top of an unmodified `018`; apply it after `018` and roll it back before `018`. Do not substitute privileged role success for real API testing. Rollback is for unused installations only: it refuses to erase audit or appeal history, restores 017 permissions (including the old broad preferences grant), and deliberately does **not** restore the compromised universal code. After bootstrap or real activity, preserve evidence and use a reviewed forward fix. Remove any added gateway dependencies before unused rollback.

## Staging integration gates

- Keep `cc_private` outside exposed schemas. Refresh the PostgREST schema cache and reconnect pooled sessions. The underlying profiles table moves there with its keys, RLS and triggers; `public.chapchap_profiles` becomes an updatable security-invoker projection preserving the original `select=*` columns. Recheck joins, Realtime publication/filtering, signup, enrollment, feed, profile edit and guest reads with real staging clients. Do not expose private sanction columns through replication.
- Enable TOTP and invite a **dedicated** Auth identity, not an anonymous, guest or social account. Verify identity and TOTP enrollment out of band. For the first administrator only, an authorized staging operator can use the transaction below in `psql` as migration owner. Set the psql variables `staff_uuid` and `operator_uuid` to verified UUIDs (not keys); verify exactly one audit insertion. No privileged account is seeded. Use `chapchap_admin_access` for all subsequent assignments.

```sql
begin;
lock table public.chapchap_admins in exclusive mode;
with added as (
  insert into public.chapchap_admins(user_id,role)
  select :'staff_uuid'::uuid,'super_admin'
  where not exists(select from public.chapchap_admins)
    and not exists(select from public.chapchap_profiles where id=:'staff_uuid'::uuid)
    and not exists(select from public.chapchap_guest_grants where user_id=:'staff_uuid'::uuid)
  returning *
)
insert into public.chapchap_audit_log(actor_id,action,target_id,reason,after_state)
select :'operator_uuid'::uuid,'admin.bootstrap',user_id,'Initial verified operator provisioning',to_jsonb(added) from added;
commit;
```

- `019_staff_identity.sql` adds one read-only RPC, `chapchap_admin_whoami()`, granted to the gateway only. It returns `{role, schools}` or null and performs no mutation, so the shell can render role-aware navigation without table privileges. It requires the same AAL2 + TOTP claims. Do not grant it to `authenticated`.
- `chapchap_gateway` is **NOLOGIN**. Provision a separate server-only login with NOINHERIT, no table privileges and permission to SET ROLE only to this gateway. Never grant membership to `authenticated`, `anon`, `authenticator` or a browser. Keep the login DSN in a server-only secret such as `CHAPCHAP_GATEWAY_DATABASE_URL`. No service-role key is needed for these RPCs. Do not use the migration owner as the app connection.
- Server integration contract (not part of the SQL phase): verify the access token's signature, issuer, audience, expiry and current user; reject revoked sessions and require TOTP AAL2. Within **one** transaction on one connection, `SET LOCAL ROLE chapchap_gateway`, bind only verified claims using `set_config('request.jwt.claims',$1,true)`, invoke a fixed allow-listed RPC with bound arguments, and **commit before releasing any response**. Do not accept claims from request JSON. A gateway login is a trusted credential capable of setting claims; protect and rotate it accordingly. Never allow arbitrary SQL. Clear legacy claim settings and do not reuse request claims across transactions.
- Repeat denial tests through real staging HTTP requests using the anon key, a student JWT, stale/revoked staff, non-TOTP AAL2 and a moderator from another school. Check actual Auth `amr` values. Staff tokens alone must not execute these RPCs through PostgREST. Test DM pages individually, including empty results and failure before commit. Disable response caching, telemetry payloads and automatic retries for private reads and code rotation.
- **Enrollment cutover:** 018 disables and clears the historical universal code. Ensure each school has its own valid code before switching traffic. Pass an explicit future `expires` to `chapchap_admin_school_code` to rotate; explicit NULL revokes. Show the 32-character secret only on the successful rotation response; lost responses require rotation, not recovery. Verify mobile input length. Existing guest grants expire independently. Review existing grants separately.
- Maintenance is read-only. Verify ordinary writes, guest redemption, signup and definer chat writes fail during it and resume afterward. Verify banned/deleted actors and hidden/deleted posts disappear for existing sessions. Check local cache, push and downloaded content separately: RLS cannot retract delivered data. Physical deletes and legacy reviewer edits are intentionally no longer granted.

## 020 and 021 — moderation modules and the enforcement probe

Applied after 019. `020` adds the moderation surfaces the console needs and redeclares three
earlier functions without editing `018`: `guard_mobile` (so the gateway role is not mistaken for a
mobile client), `chapchap_admin_profile` (block/unblock stay school-scoped) and
`chapchap_admin_post` (delete, restore and feature are admin powers, matching the UI policy).
It also adds `moderator_hidden_at` / `moderator_deleted_at` to chat messages, `hidden_at` to blobs
and one audit verb per command.

`021` adds `chapchap_admin_audit_probe(target, why, result)`: the console runs the enforcement probe
with a student token and stores only its **outcome** as an `enforcement.probe` audit row. Rollback of
021 **refuses** while any `enforcement.probe` row exists: that row is evidence, so roll forward.

Both migrations live in `db/proposed` and are reversible from `db/rollback`. Their Rollback scripts
drop only what they created and refuse to run once there is audit history they would orphan.

## Recorded local evidence

[Raw pgTAP output](docs/evidence/018_command_centre.tap) — PostgreSQL 17.12, pgTAP 1.3.4, isolated Unix socket, migrations 001–017 then 018. A minimal local stand-in provided `auth.users(id,raw_user_meta_data)`, role identities and `auth.uid()`/`auth.jwt()` from transaction claims, not signing keys or network Auth. Also exercised broad default grants on newly created public objects. Repeated rollback/reapply/test cycles produced identical TAP; `018`–`021` together run 207 assertions
(92 + 8 + 101 + 6). The end-to-end ban flow is `docs/evidence/020_ban_enforcement.txt` (produced by
`scripts/ban-evidence.py`), and the module-level HTTP transcript is
`docs/evidence/020_moderation_http.txt`. `prove -e cat docs/evidence/018_command_centre.tap` validates a
saved transcript only; the steps above run the actual suite. No hosted Supabase, PostgREST, Realtime or device verification is implied.
