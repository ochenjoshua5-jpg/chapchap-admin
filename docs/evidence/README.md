# Evidence index

All results below were produced in an isolated sandbox on 2026-12-12 (UTC).
No hosted Supabase project, production database or production deployment was touched.

| File | What it proves | How to reproduce |
|---|---|---|
| `003_unit_tests.txt` | 36 unit tests (role matrix incl. the 022 capabilities, MFA claim checks, session states, guarded-action wrapper, export rate limiter) and a clean `tsc --noEmit` | `npm test && npm run typecheck` |
| `003_shell_http.txt` | Real HTTP responses of the running app: non-staff → `/login?error=not_staff`, staff without TOTP → `/mfa`, admin/mod/super-admin render or 404 by permission | `CC_DEV_FIXTURES=1 npm run dev` then `npm run verify:shell` (see caveat in the file) |
| `003_build_security.txt` | Production build + credential audit: no service-role/`sb_secret` material, privileged env name or console RPC name in the client bundle | `npm run build && npm run verify:build` |
| `018_command_centre.tap` | 92 pgTAP assertions for migration 018 (RLS, audited RPCs, session gating, banned/suspended/maintenance enforcement through the definer sinks, audit integrity) | `supabase start && supabase test db`, or `.github/workflows/db.yml` |
| `019_staff_identity.tap` | 7 pgTAP assertions for `chapchap_admin_whoami` (executable by `authenticated` only, aal2-gated, null for non-staff, scope returned) | same |
| `020_moderation_modules.tap` | 101 pgTAP assertions for migration 020: anon denied and every out-of-scope caller refused on all 17 RPCs, moderator vs admin powers (ban, delete, feature, warning removal are admin-only), suspension length rule, blocked = read-yes/write-no, cursor paging, media hide, report assignment, oversight reads, audit immutability | same |
| `021_enforcement_probe.tap` | 6 pgTAP assertions for migration 021: the probe recorder is not executable by anon, is scoped to the moderator's schools, rejects empty results, and stores the outcome as an `enforcement.probe` audit row | same |
| `022_platform_surfaces.tap` | 106 pgTAP assertions for migration 022: the 15-RPC inventory is refused for anon, a student JWT and a caller with no identity, schools/codes/announcements/guidelines/settings/staff/audit/analytics behaviour, every guardrail (last super admin, moderator scope, reason required, expiry bounds, 50 000-row export cap), the sha256 audit chain, analytics equal to raw counts, and the **mobile read contract** (named columns only, published rows only, archived school hidden) | same |
| `024_authorization_matrix.tap` | 202 pgTAP assertions proving the whole guarantee across **every** console RPC, generated from `pg_proc`: anon, student, aal1 admin, AAL2-without-staff-row, anonymous identity and deactivated admin refused everywhere, an out-of-scope moderator refused on twelve named commands and allowed in scope, `search_path=''` pinned, no `chapchap_gateway` role, and exactly one audit row per action (DM reads included) with no message bodies | `.github/workflows/db.yml` |
| `020_ban_enforcement.txt` | **Acceptance flow, automated:** a student session writes and reads normally; an admin bans them through `chapchap_admin_profile`; the *same* session then reads 0 profiles, its insert is refused by `cc_insert`, and its posts are invisible. A moderator's ban attempt is refused. | `python3 scripts/ban-evidence.py` (needs a disposable DB) |
| `022_platform_http.txt` | The Phase 5 platform surfaces over real HTTP: every page by role (404 where the capability is missing, 307 without a session), read models through the session-scoped console RPCs, refused commands (privilege, scope, input, reason), applied commands with one audit row each, the audit facets and hash column, the CSV export with its three gates and formula-injection guard, and the same data rendered in the HTML | see the header of the file |
| `022_attack_report.txt` | 64 hostile attempts against the running app: session forging, privilege escalation, scope escapes, malformed input, audit tampering (cross-origin, wrong verb, CSV injection, export flooding), missing security headers, and SQL injection through every text field that reaches a function. **64/64 blocked.** | `BASE_URL=http://127.0.0.1:3100 python3 scripts/attack-probe.py` |
| `020_moderation_http.txt` | The Phase 4 modules over real HTTP: pages render for both roles, global-only reads/commands are refused for a moderator, report/post/message/profile commands apply and audit, message oversight refuses to read without a written reason and shows the "access is logged" notice, evidence export works and is refused without a session/role/reason, oversight audit lists the reads, audit log rejects UPDATE/DELETE | see the header of the file |

## The Playwright acceptance test

`tests/e2e/moderation.spec.ts` is the browser version of the acceptance requirement: it signs a staff
member in through Supabase Auth (including TOTP), bans a student from `/admin/users/<id>`, then — with
that student's **own** access token — asserts the write fails with 401/403, that the posts list is empty,
and that the profile is no longer readable. It finishes by running the dashboard's "prove enforcement"
probe and expecting it to confirm.

It is committed and wired (`npm run test:e2e`, `playwright.config.ts`) but **was not executed here**:
this sandbox has no browser engine and no outbound access to a Supabase project. Run it where you have
both:

```sh
npx playwright install chromium
export CC_BASE_URL=http://127.0.0.1:3000 \
       NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
       CC_STAFF_EMAIL=... CC_STAFF_PASSWORD=... CC_STAFF_TOTP_SECRET=... \
       CC_STUDENT_EMAIL=... CC_STUDENT_PASSWORD=...
npm run test:e2e          # HTML report lands in docs/evidence/playwright-report
```

Without those variables the spec **skips** rather than passing vacuously, so a green CI run can never be
mistaken for evidence. What was actually proven in-sandbox is `020_ban_enforcement.txt` (the same
sequence, same roles, same JWT claims, driven over SQL/PostgREST-equivalent calls) plus the TAP suites.

## Caveats stated plainly

- `003_shell_http.txt` and `020_moderation_http.txt` were produced with `CC_DEV_FIXTURES=1`, a
  **non-production** flag that supplies a fixture identity when no Supabase cookie exists. The fixture
  path cannot reach the network, and every fixture request still goes through the console RPCs and
  Postgres authorization — that is the point of the second file. It is not Supabase Auth.
- `020_moderation_http.txt` was captured with a temporary harness route that called the **same** server
  code paths the pages and actions use (read models + console commands). The harness is deleted from the
  branch; the transcript header says so. It is a transcript of real calls, not a screenshot.
- `022_platform_http.txt` and `022_attack_report.txt` were produced by the same fixture mechanism, through a temporary
  `/api/platform-probe` route that called the **exported server actions and read models** the pages use (not a copy of
  them). The route is deleted from the branch; the transcript header says so. `022_attack_report.txt` is a live script
  (`scripts/attack-probe.py`) so it can be re-run against any staging deployment.
- The TAP suites ran on PostgreSQL 17.12 + pgTAP 1.3.4 with a minimal local Auth stand-in
  (`auth.uid()`/`auth.jwt()` from transaction claims), not hosted Supabase Auth, PostgREST or Realtime.
- No browser engine was available offline, so there are no screenshots. Rendering is verified through
  rendered HTTP responses, the type-checked components and `npm run build`.

## Isolated database replay (used for the TAP files)

```sh
# no cloud, socket only
initdb -D /tmp/ccpg -U postgres -A trust --locale=C -E UTF8
postgres -D /tmp/ccpg -k /tmp/ccpg -h ''
```

`018`–`022` plus `024` together run **514 assertions** (92 + 7 + 101 + 6 + 106 + 202), each suite green
on a fresh database in a single pass. `scripts/db-test.py` performs the same cycle (rollback → apply →
run tests) against any **disposable** database, refusing names that do not look disposable and
requiring `CC_ALLOW_DDL=1`.

The committed `.tap` files were regenerated against this revision. CI re-runs them on every push:
`.github/workflows/db.yml` starts a disposable Supabase stack, applies 001–022 in order, runs
`supabase test db`, and then asserts each file's assertion count exactly, so "planned N but ran M" can
never be reported as a pass.
