# Deploying the ChapChap Command Centre

This runbook is for a **staging-first** deployment. Nothing here has been applied
to a production project. The database side is `APPLY.md`; this file covers the
app, the secrets it needs, the headers it must ship, and how to undo a release.

Read `APPLY.md` first: the app is useless — and refuses to start — without a
gateway login that can `SET ROLE chapchap_gateway`.

## 1. Prerequisites

| Thing | Why | Check |
|---|---|---|
| PostgreSQL 15+ with migrations 001–017 applied | The command centre is additive on top of the mobile schema | `select count(*) from supabase_migrations.schema_migrations;` |
| `018`–`022` applied | All console RPCs live there | `select proname from pg_proc where proname like 'chapchap_admin_%';` |
| A `chapchap_gateway` role (NOLOGIN) | The only role the app may assume | `select rolcanlogin from pg_roles where rolname='chapchap_gateway';` → `f` |
| That role's JWT as a server secret | PostgREST derives the SQL role from the token; no header can promote an anon request | `select distinct role from …` is not enough — prove it with the refusal test in §6 |
| Supabase project (Auth + PostgREST) | Sign-in, TOTP, session refresh | `curl -s $NEXT_PUBLIC_SUPABASE_URL/auth/v1/health` |
| One staff identity with TOTP enrolled | Bootstrap (see `APPLY.md`) | Sign in and land on `/mfa`, then `/admin` |

How the token works (this is the whole security model on the deployed stack):

1. The console sends `Authorization: Bearer <CHAPCHAP_GATEWAY_KEY>` to
   `/rest/v1/rpc/<allow-listed function>`; PostgREST runs the request as the SQL
   role named in that token's `role` claim — `chapchap_gateway`.
2. The *operator's* verified claims travel alongside as `request.jwt.claim.*`
   headers, which PostgREST applies to that one transaction, so `auth.uid()` and
   `auth.jwt()` see the operator — never the web request's own JSON.
3. The migrations grant these functions to `chapchap_gateway` only, so the same
   request with the anon key (or a student JWT) is a 401/403. §6 proves it.

Because a role token is a bearer credential, treat it like the old login: store it
as a *Sensitive* Vercel env var, never in the client bundle (`verify:build` fails
the release if it is), and rotate it by changing the JWT secret and redeploying.

Mint it with the script (the secret is read from the environment and never
printed):

```sh
PROJECT_JWT_SECRET='<legacy JWT secret>' node scripts/mint-gateway-token.mjs
# → copy the JWT into CHAPCHAP_GATEWAY_KEY (Sensitive), set CC_GATEWAY_REQUIRED=1,
#   redeploy. GATEWAY_TOKEN_DAYS defaults to 30.
```

This requires the project's **legacy JWT secret**. Projects issuing only the
new-style `sb_publishable_…`/`sb_secret_…` keys do not expose one and take no
`chapchap_gateway` token, so on those the console cannot reach its RPCs at all —
enable legacy JWT signing (Settings → API → JWT Settings) or use a project that
has it.
`REVOKE … FROM PUBLIC` is already done by the migrations for every RPC.

## 2. Environment

Only these variables are read at boot; the app throws with a named error if one is
missing or looks like a service-role key (`src/lib/env.ts`).

| Variable | Public? | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Project URL. Also the only host allowed in the CSP `connect-src`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Anon key. A `service_role` JWT or `sb_secret_…` key is rejected at boot. |
| `CHAPCHAP_GATEWAY_KEY` | **no** | The `chapchap_gateway` role's own JWT. Server-only, the whole privilege boundary. Never a `service_role`/`sb_secret_…` key (boot rejects those). |
| `CC_GATEWAY_REQUIRED` | no | `1` in deployments: refuse to boot without `CHAPCHAP_GATEWAY_KEY` instead of degrading to `authenticated`. |
| `SUPABASE_JWKS` | no | Optional: pin signing keys instead of JWKS discovery. |
| `APP_URL` | no | Absolute origin for emailed/auth links and redirect checks. |
| `CC_DEV_FIXTURES` | no | **Must be unset in deployments.** The fixtures are additionally disabled by `NODE_ENV=production`. |

For Vercel: set all of the above under *Project → Settings → Environment
Variables*, mark `CHAPCHAP_GATEWAY_KEY` as *Sensitive*, and do not define
`CC_DEV_FIXTURES` at all (not `0` — absent). The `CHAPCHAP_GATEWAY_PG` /
`CHAPCHAP_GATEWAY_DATABASE_URL` local-evidence switches are gone: there is one
transport, the one that works on serverless.

## 3. Build and release

```sh
npm ci
npm run typecheck                 # must be clean
npm test                          # 38 unit tests
npm run build                     # Next.js production build
npm run verify:build              # credential audit against .next/
npm run start                     # or let Vercel serve the build
```

`verify:build` is the release gate that matters most: it fails if a gateway
password, service-role material, a privileged env var name or an admin RPC name
reaches the client bundle. Run it on the **built** output, not the sources.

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
# 1. The gateway role can call its RPCs but cannot read a table directly.
#    (Run as the migration owner; `chapchap_gateway` deliberately has no table grants.)
psql "$OWNER_DSN" -c "set role chapchap_gateway; select * from public.chapchap_admins"   # expect permission denied

# 2. The same RPC with the *anon* key instead of the gateway key is refused —
#    this is the deployed-stack version of "the role token is the boundary".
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
| Env **not** set | `CHAPCHAP_GATEWAY_KEY`, `CC_GATEWAY_REQUIRED`, `SUPABASE_JWKS`, `APP_URL`, `CC_DEV_FIXTURES` |

Verified against the live deployment:

- `GET /api/health` → `200` `{"ok":true,"service":"chapchap-command-centre"}`.
- `GET /login` and `GET /admin/users` (no cookie) → `307` to `/login?next=…`, which
  renders the sign-in shell. So routing, the proxy, the CSP/HSTS headers, and the
  Tailwind build all work on Vercel.
- `chapchap-command-centre-git-main-…` is the branch alias; the
  `-ochenjoshua5-5227` alias is *behind Vercel's own SSO* (team deployment
  protection), so share the clean project domain above.

**Why sign-in cannot succeed yet.** Two independent blockers, both outside the
repository:

1. **No database for this console.** The Supabase org has no project holding
   migrations 001–022 (the only project is paused and not reachable through the
   connector; project creation is at the org's active-project limit). The prod
   env points at the mobile project `ttvlxrordwzsfuekxtpm`, where 018–022 do not
   exist and, per `APPLY.md`, must not be applied without the 001–017 ownership
   and staging review.
2. **No `chapchap_gateway` role token.** That project uses new-style
   `sb_publishable_…`/`sb_secret_…` API keys, so there is no legacy JWT secret to
   mint a `role: chapchap_gateway` token from. Without it every console RPC is
   refused by design (`CC_GATEWAY_REQUIRED=1` would make that a boot failure
   instead of a half-working console).

To finish, either (a) point this project at a Supabase project that has 001–022
applied and a legacy JWT secret, then set `CHAPCHAP_GATEWAY_KEY` +
`CC_GATEWAY_REQUIRED=1` and redeploy, or (b) enable legacy JWT signing for
`ttvlxrordwzsfuekxtpm`, apply `db/proposed/018…022` there in order after the
staging review in `APPLY.md`, mint the role token, and set the same two
variables.
