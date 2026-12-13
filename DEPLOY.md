# Deploying the ChapChap Command Centre

This runbook is for a **staging-first** deployment. Nothing here has been applied
to a production project. The database side is `APPLY.md`; this file covers the
app, the secrets it needs, the headers it must ship, and how to undo a release.

Read `APPLY.md` first: the app is useless without migrations 018–022 applied,
because every screen it renders is a console RPC that lives there.

## 1. Prerequisites

| Thing | Why | Check |
|---|---|---|
| PostgreSQL 15+ with migrations 001–017 applied | The command centre is additive on top of the mobile schema | `select count(*) from supabase_migrations.schema_migrations;` |
| `018`–`022` applied | All console RPCs live there | `select proname from pg_proc where proname like 'chapchap_admin_%';` |
| No `chapchap_gateway` role | Authorization is per session, not per role | `select 1 from pg_roles where rolname='chapchap_gateway';` → 0 rows |
| Supabase project (Auth + PostgREST) | Sign-in, second factor, session refresh | `curl -s $NEXT_PUBLIC_SUPABASE_URL/auth/v1/health` |
| One staff identity with a second factor enrolled | Bootstrap (see `APPLY.md`) | Sign in, land on `/mfa`, then `/admin` |

How authorization works (this is the whole security model on the deployed stack):

1. An admin signs in through **Supabase Auth** (`@supabase/ssr`); the browser holds
   the session cookie, never a privileged key.
2. Server code calls `/rest/v1/rpc/<allow-listed function>` **with that session**.
   PostgREST derives the SQL role (`authenticated`) and the JWT from the same
   token, so inside the transaction `auth.uid()` and `auth.jwt()` *are* the
   operator. Nothing is forwarded from the request body, so no header or form field
   can assert someone else's identity.
3. Every console RPC is `security definer`, `set search_path = ''`, and starts by
   calling `cc_private.staff_role()` / `cc_private.is_staff()`, which is one
   predicate:

   ```sql
   exists (select 1 from public.chapchap_admins where user_id = auth.uid() and active)
   and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
   and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
   ```

   It then applies the per-school scope check (`cc_private.authorize(school)`) and
   writes exactly one audit row in the same transaction.
4. The ACL sweep at the end of 018–022 revokes `PUBLIC`, `anon` and — where it
   exists — `service_role` from every `chapchap_admin_*` function and grants only
   `authenticated`. So the same call with an anon key, a student JWT, an aal1
   session or an out-of-scope moderator is refused. §6 proves it, and
   `db/tests/024_authorization_matrix.sql` proves it across the whole inventory.

There is no gateway role, no minted token and no `CHAPCHAP_GATEWAY_KEY`. The
`scripts/mint-gateway-token.mjs` script that produced it has been deleted: a
long-lived bearer credential for a database role was strictly more to leak than a
user session that the database re-checks on every call.

The `sb_secret` / service-role key is **not** part of this design either. It is
server-only and used **only** for Auth admin tasks (inviting a staff member,
resetting a factor) from the dashboard or a one-off script; no console RPC is ever
called with it, and the app never reads it (`src/lib/env.ts` rejects it at boot).

## 2. Environment

Only these variables are read at boot; the app throws with a named error if one is
missing or looks like a service-role key (`src/lib/env.ts`).

| Variable | Public? | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Project URL. Also the only host allowed in the CSP `connect-src`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Publishable key. A `service_role` JWT or `sb_secret_…` key is rejected at boot. This is the only Supabase key the app reads. |
| `SUPABASE_JWKS` | no | Optional: pin signing keys instead of JWKS discovery. |
| `APP_URL` | no | Absolute origin for emailed/auth links and redirect checks. |
| `CC_DEV_FIXTURES` | no | **Must be unset in deployments.** The fixtures are additionally disabled by `NODE_ENV=production`. |

For Vercel: set the two public Supabase variables under *Project → Settings →
Environment Variables*, and do not define `CC_DEV_FIXTURES` at all (not `0` —
absent). There is no privileged credential to add: the admin's own session is the
credential. The `CHAPCHAP_GATEWAY_PG` / `CHAPCHAP_GATEWAY_DATABASE_URL`
local-evidence switches are also gone — there is one transport, the one that works
on serverless.

## 3. Build and release

```sh
npm ci
npm run typecheck                 # must be clean
npm test                          # 36 unit tests
npm run build                     # Next.js production build
npm run verify:build              # credential audit against .next/
npm run start                     # or let Vercel serve the build
```

`verify:build` is the release gate that matters most: it fails if service-role or
`sb_secret` material, a privileged env var name or a console RPC name reaches the
client bundle. Run it on the **built** output, not the sources.

## 4. Headers

`next.config.ts` sets these on every response, including CSV downloads:

- `Content-Security-Policy` — `default-src 'self'`, no `object-src`, no framing,
  `form-action 'self'`, `connect-src` limited to this origin plus the Supabase
  project. Scripts allow `'unsafe-inline'` because the Next.js hydration
  bootstrap is inline; `'unsafe-eval'` is added **only** when
  `NODE_ENV !== production`.
- `Strict-Transport-Security` — `max-age=63072000; includeSubDomains; preload`,
  production only.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Resource-Policy: same-origin`,
  `Permissions-Policy` (no camera, microphone, geolocation, payment, usb),
  `Cache-Control: private, no-store` (an auditor's page must never be cached),
  `poweredByHeader: false`.

`scripts/attack-probe.py` asserts six of these headers on every run. If you add a
CDN, an analytics script or a font host, add it to the CSP **and** to the probe in
the same change.

### Tightening the CSP to a nonce

`'unsafe-inline'` is the one loose directive. To remove it: move the policy into
`middleware`/`proxy.ts` with a per-request nonce, pass the nonce to the Next.js
`Script` components, and re-run the attack probe plus a real browser click-through
of sign-in → TOTP → a command dialog. This sandbox has no browser engine, so that
step could not be verified here — which is exactly why the stricter policy was not
shipped blind.

## 5. Rate limiting and other process state

`src/lib/http/rate-limit.ts` is a fixed-window limiter that currently guards the
CSV export (5 per operator per minute, only counting requests that passed every
gate). It is **per process**: on a multi-instance deployment each instance keeps
its own window, so the effective limit is `instances × 5`. That is acceptable
because the real boundary is the session + permission + audited RPC, but if you
need a hard global cap, back the limiter with Redis or a counter table.

The audit hash chain (022) serialises writers with
`pg_advisory_xact_lock('chapchap_audit_chain')`. It is correct across instances
because the lock lives in Postgres, but it does mean audit writes are serialised:
measure before pushing more than a few hundred audited commands per second.

## 6. Post-deploy checks (all read-only)

```sh
# 1. There is no gateway role left to assume.
psql "$OWNER_DSN" -c "select 1 from pg_roles where rolname='chapchap_gateway'"   # expect 0 rows

# 2. A console RPC called with the *anon* key is refused — this is the
#    deployed-stack version of "the session is the boundary".
curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/rpc/chapchap_admin_audit" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" -H "authorization: Bearer $NEXT_PUBLIC_SUPABASE_ANON_KEY" \
  -H 'content-type: application/json' -d '{}'                                       # expect 401/403/404

# 3. The audit chain is unbroken (run as the migration owner).
#    Any row whose row_hash does not recompute is a finding: preserve the database.
```

The SQL for check 3 is the same recomputation as `db/tests/022_platform_surfaces.sql`
(the "every row hash recomputes from its content" assertion).

Then, in the console: open `/admin/audit` (it must appear in the log as
`audit.read`), export once with a reason (it must appear as `audit.export`), and
confirm the CSV opens as nine columns.

## 7. Rollback

Order matters; each step is reversible and refuses to destroy evidence.

1. **App:** redeploy the previous build. The database is additive, so an older app
   keeps working — it simply does not call the 022 RPCs.
2. **022 database:** `psql -f db/rollback/022_platform_surfaces.sql`. It refuses if
   any platform audit verb (`school.*`, `announcement`, `guideline.publish`,
   `audit.*`, `maintenance`, `admin.access`) exists, because dropping the chain
   would orphan evidence. If it refuses: roll forward, do not force.
3. **021 / 020 / 019 / 018:** `db/rollback/` in descending order, same rule.

Rollback of 022 restores the 018 four-argument announcement RPC and the 018 mobile
read surface on `chapchap_announcements`. It does **not** resurrect the historical
universal join code (018 removed it deliberately).

## 8. What is deliberately not deployed

- `CC_DEV_FIXTURES` / `src/lib/dev/fixtures.ts` — delete the module and its two
  guards before launch; the flag alone is not the only protection
  (`NODE_ENV=production` disables it), but the code has no production purpose.
- `scripts/attack-probe.py` and `scripts/ban-evidence.py` need a disposable
  database and an admin token; they are operator tools, not part of the app.
- Notification delivery, media previews, password reset for locked-out staff and
  report-suspension appeals are outside this release; see `ASSUMPTIONS.md`.

## 9. Deployment record — Vercel (2026-12-12)

Live now, and what is still missing.

| Thing | Value |
|---|---|
| Vercel project | `chapchap-command-centre` — `prj_qhBPnK769pjzTsPdF6xoOtDEtTK2` |
| Public production URL | <https://chapchap-command-centre.vercel.app> |
| Git link | `ochenjoshua5-jpg/chapchap-admin`, production branch `main` |
| Production commit | `3897aa3` (this branch, `arena/e0486ff5-chapchap-admin`) |
| Env set | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Sensitive) |
| Env **not** set | `SUPABASE_JWKS`, `APP_URL`, `CC_DEV_FIXTURES` |

Verified against the live deployment:

- `GET /api/health` → `200` `{"ok":true,"service":"chapchap-command-centre"}`.
- `GET /login` and `GET /admin/users` (no cookie) → `307` to `/login?next=…`, which
  renders the sign-in shell. So routing, the proxy, the CSP/HSTS headers, and the
  Tailwind build all work on Vercel.
- `chapchap-command-centre-git-main-…` is the branch alias; the
  `-ochenjoshua5-5227` alias is *behind Vercel's own SSO* (team deployment
  protection), so share the clean project domain above.

**Why sign-in cannot succeed yet.** One blocker, outside the repository:

**No database for this console.** The Supabase org has no project holding
migrations 001–022 (the only project is paused and not reachable through the
connector; project creation is at the org's active-project limit). The prod env
points at the mobile project `ttvlxrordwzsfuekxtpm`, where 018–022 do not exist
and, per `APPLY.md`, must not be applied without the 001–017 ownership and staging
review.

This blocker is now a *database* blocker and nothing else. Before this change the
same project was also unable to host the console because it issues only the
new-style `sb_publishable_…`/`sb_secret_…` keys and therefore had no legacy JWT
secret to mint a `chapchap_gateway` token from. That dependency is gone: the
console now needs only a project URL and a publishable key, plus an admin identity
with a second factor.

To finish: apply `db/proposed/018…022` in order to a project that has 001–017
(after the staging review in `APPLY.md`), set `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, provision the first `super_admin` row in an
audited transaction (`APPLY.md`), and redeploy. Nothing else is configured.

The database side is proved without any hosted project: `.github/workflows/db.yml`
starts a disposable Supabase stack, applies 001–022 in order and runs
`supabase test db`, which executes `db/tests/018…022` plus the authorization
matrix in `db/tests/024_authorization_matrix.sql`.
