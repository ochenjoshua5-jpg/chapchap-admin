# Evidence index

All results below were produced in an isolated sandbox on 2026-12-12 (UTC).
No hosted Supabase project, production database or production deployment was touched.

| File | What it proves | How to reproduce |
|---|---|---|
| `003_unit_tests.txt` | 31 unit tests (role matrix, MFA claim checks, session states, guarded-action wrapper) and a clean `tsc --noEmit` | `npm test && npm run typecheck` |
| `003_shell_http.txt` | Real HTTP responses of the running app: non-staff → `/login?error=not_staff`, staff without TOTP → `/mfa`, admin/mod/super-admin render or 404 by permission | `CC_DEV_FIXTURES=1 npm run dev` then `npm run verify:shell` (see caveat in the file) |
| `003_build_security.txt` | Production build + credential audit: no gateway password, service-role material, privileged env name or admin RPC in the client bundle | `npm run build && npm run verify:build` |
| `018_command_centre.tap` | 92 pgTAP assertions for migrations 018 (RLS, audited RPCs, banned/hidden enforcement, audit integrity) | see `APPLY.md` / below |
| `019_staff_identity.tap` | 8 pgTAP assertions for `chapchap_admin_whoami` (gateway-only, MFA-gated, scope returned) | same |

## Caveats stated plainly

- `003_shell_http.txt` was produced with `CC_DEV_FIXTURES=1`, a **non-production** flag that supplies a
  fixture identity when no Supabase cookie exists. It exercises routing, rendering and the MFA gate,
  **not** Postgres and **not** real Supabase Auth. The database denial evidence is the TAP files.
- The TAP suites ran on PostgreSQL 17.12 + pgTAP 1.3.4 with a minimal local Auth stand-in
  (`auth.uid()`/`auth.jwt()` from transaction claims), not hosted Supabase Auth, PostgREST or Realtime.
- No browser engine was available offline, so the screenshots/visual review of the sidebar are not part
  of the evidence; the HTML/CSS is verified only through rendered HTTP responses and the type-checked components.

## Isolated database replay (used for the TAP files)

```sh
# no cloud, socket only
initdb -D /tmp/ccpg -U postgres -A trust --locale=C -E UTF8
postgres -D /tmp/ccpg -k /tmp/ccpg -h ''
```

`scripts/db-test.py` performs the same cycle (rollback → apply 018/019 → run tests) against any
**disposable** database, refusing names that do not look disposable and requiring `CC_ALLOW_DDL=1`.
