# 018 Command Centre — staging-only runbook

**Proposed, not deployed. Never point these steps at production.** Use a separate disposable local Supabase stack/cluster with no real users. Roles are cluster-wide; a second database in a shared cluster is not sufficient isolation. Record the database name, address and project identity before any DDL. Do not paste secrets into a command, ticket or build log.

## Preflight and replay

1. Use PostgreSQL 15+ with pgTAP installed in `extensions` or `public`, Supabase Auth (`auth.users`, `auth.uid()`, `auth.jwt()`), `anon` and `authenticated`. Use the migration owner with schema/role creation and test `SET ROLE` permissions. Confirm `cc_private` does not exist and no `chapchap_gateway` role exists (018–022 never create one; authorization is per session). Do not grant the application owner credentials.
2. Apply **only** migrations 001–017 in lexical order from the [pinned mobile repository](https://github.com/ochenjoshua5-jpg/chapchap/tree/b5fdc44adad6d39117c63eb5fcaef1422fbd8f40/supabase/migrations). No additional schema, data or custom grants are assumed. Check schema ownership, grants, subscriptions, dependencies on the profiles table/row type, and the enrollment function. Compare against a sanitized staging schema before accepting changes. Back up and rehearse a restore.
3. Configure a local libpq service `chapchap_disposable` pointing **only** to that isolated cluster. Check the printed identity before proceeding. Run from this repository root with `psql`, `prove` and Bash:

```sh
export PGSERVICE=chapchap_disposable
psql -X -c 'select current_database(),current_user,inet_server_addr(),version()'
```

```sh
set -euo pipefail
apply()  { for f in db/proposed/018_*.sql db/proposed/019_*.sql db/proposed/020_*.sql db/proposed/021_*.sql db/proposed/022_*.sql; do psql -X -v ON_ERROR_STOP=1 -f "$f"; done; }
revert() { for f in db/rollback/022_*.sql db/rollback/021_*.sql db/rollback/020_*.sql db/rollback/019_*.sql db/rollback/018_*.sql; do psql -X -v ON_ERROR_STOP=1 -f "$f"; done; }
test()   { for f in db/tests/018_*.sql db/tests/019_*.sql db/tests/020_*.sql db/tests/021_*.sql db/tests/022_*.sql; do tap=$(mktemp); psql -XqAt -v ON_ERROR_STOP=1 -f "$f" > "$tap"; prove -e cat "$tap"; rm -f "$tap"; done; }
apply
test
revert
apply
test
```

Tests insert synthetic identities and roll back, including temporary pgTAP grants. The tests assume a clean baseline. Require **92/92, 8/8, 101/101, 6/6 and 106/106, twice**. `019` is a separate, additive migration on top of an unmodified `018`; apply it after `018` and roll it back before `018`. Do not substitute privileged role success for real API testing. Rollback is for unused installations only: it refuses to erase audit or appeal history, restores 017 permissions (including the old broad preferences grant), and deliberately does **not** restore the compromised universal code. After bootstrap or real activity, preserve evidence and use a reviewed forward fix. Remove any added gateway dependencies before unused rollback.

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

- `019_staff_identity.sql` adds one read-only RPC, `chapchap_admin_whoami()`, granted to `authenticated` and gated inside by `cc_private.is_staff()` (active staff row + `aal = 'aal2'`). It returns `{role, schools}` or null and performs no mutation, so the shell can render role-aware navigation without table privileges. A non-staff, aal1 or deactivated caller gets null rather than an error; every other console RPC raises `42501`.
- There is **no gateway role** and no server-side login for the console. Authorization is evaluated per request from the caller's own session: an active `chapchap_admins` row for `auth.uid()`, `auth.jwt() ->> 'aal' = 'aal2'`, and the per-school scope check. Every RPC is `security definer` with `set search_path = ''` and is executable by `authenticated` only. Do not create a role, do not grant membership, and do not add a service-role/`sb_secret` key to the app: it never calls these RPCs.
- Server integration contract: sign in through Supabase Auth (`@supabase/ssr`), verify the session with `getClaims()`, and call one allow-listed RPC with that same cookie-backed client. PostgREST derives both the SQL role and the JWT from the session, so `auth.uid()`/`auth.jwt()` inside the transaction *are* the operator. Never forward identity through headers, form fields or JSON, and never let the browser hold a privileged key. PostgREST answers only after commit, so the audit row and the change stay atomic. Never allow arbitrary SQL or a dynamic function name.
- Repeat denial tests through real staging HTTP requests using the anon key, a student JWT, stale/revoked staff, an aal1 admin and a moderator from another school. `db/tests/024_authorization_matrix.sql` runs exactly this matrix against every RPC in the inventory; staging HTTP is the same matrix end to end. Test DM pages individually, including empty results and failure before commit. Disable response caching, telemetry payloads and automatic retries for private reads and code rotation.
- **Enrollment cutover:** 018 disables and clears the historical universal code. Ensure each school has its own valid code before switching traffic. Pass an explicit future `expires` to `chapchap_admin_school_code` to rotate; explicit NULL revokes. Show the 32-character secret only on the successful rotation response; lost responses require rotation, not recovery. Verify mobile input length. Existing guest grants expire independently. Review existing grants separately.
- Maintenance is read-only. Verify ordinary writes, guest redemption, signup and definer chat writes fail during it and resume afterward. Verify banned/deleted actors and hidden/deleted posts disappear for existing sessions. Check local cache, push and downloaded content separately: RLS cannot retract delivered data. Physical deletes and legacy reviewer edits are intentionally no longer granted.

## 020 and 021 — moderation modules and the enforcement probe

Applied after 019. `020` adds the moderation surfaces the console needs and redeclares three
earlier functions without editing `018`: `guard_mobile` (so a console command's definer write is not mistaken for a
mobile client write), `chapchap_admin_profile` (block/unblock stay school-scoped) and
`chapchap_admin_post` (delete, restore and feature are admin powers, matching the UI policy).
It also adds `moderator_hidden_at` / `moderator_deleted_at` to chat messages, `hidden_at` to blobs
and one audit verb per command.

`021` adds `chapchap_admin_audit_probe(target, why, result)`: the console runs the enforcement probe
with a student token and stores only its **outcome** as an `enforcement.probe` audit row. Rollback of
021 **refuses** while any `enforcement.probe` row exists: that row is evidence, so roll forward.

Both migrations live in `db/proposed` and are reversible from `db/rollback`. Their Rollback scripts
drop only what they created and refuse to run once there is audit history they would orphan.

## 022 — platform surfaces

Applied after 021. `022` adds the console's remaining surfaces: schools and join
codes, announcements (with `title`/`kind`), a versioned `chapchap_guidelines`
table, staff access, platform settings and maintenance, an analytics snapshot and
the activity-log viewer. Three things deserve attention on staging:

- **It replaces one 018 signature.** `chapchap_admin_announcement(uuid,text,text,uuid)`
  is dropped and recreated with `(…, p_title text default '', p_kind text default 'notice')`.
  A trailing default would otherwise create a second overload and make a
  four-argument call ambiguous (`42725`). The rollback restores the 018 version.
- **The audit log becomes a hash chain.** `prev_hash`/`row_hash` plus a `chain`
  trigger that takes `pg_advisory_xact_lock('chapchap_audit_chain')`; writers are
  therefore serialised. Verify the chain after the first week of staging traffic
  (the recomputation assertion is in `db/tests/022_platform_surfaces.sql`).
- **Mobile read surface.** `chapchap_announcements` is re-granted column-by-column
  and `chapchap_guidelines` is granted `version,body,created_at` with a policy
  `using (published)`. The school-open check goes through
  `cc_private.school_open(uuid)` because the mobile role has no grant on
  `chapchap_schools`. Ship the mobile change in `MOBILE_CHANGES.md` first.

## Recorded local evidence

[Raw pgTAP output](docs/evidence/018_command_centre.tap) — PostgreSQL 17.12, pgTAP 1.3.4, isolated Unix socket, migrations 001–017 then 018. A minimal local stand-in provided `auth.users(id,raw_user_meta_data)`, role identities and `auth.uid()`/`auth.jwt()` from transaction claims, not signing keys or network Auth. Also exercised broad default grants on newly created public objects. Repeated rollback/reapply/test cycles produced identical TAP; `018`–`022` together run 313 assertions
(92 + 8 + 101 + 6 + 106). The end-to-end ban flow is `docs/evidence/020_ban_enforcement.txt` (produced by
`scripts/ban-evidence.py`), and the module-level HTTP transcripts are
`docs/evidence/020_moderation_http.txt` and `docs/evidence/022_platform_http.txt`. The Phase 5 hardening run is
`docs/evidence/022_attack_report.txt` (64/64 attempts blocked), reproduced with `python3 scripts/attack-probe.py`. `prove -e cat docs/evidence/018_command_centre.tap` validates a
saved transcript only; the steps above run the actual suite. No hosted Supabase, PostgREST, Realtime or device verification is implied.
