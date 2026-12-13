# ChapChap Command Centre

Private staff console for the ChapChap school network: moderation, appeals,
announcements, maintenance, school access codes, analytics and an append-only
audit log. It is a Next.js (App Router) application that talks to the same
Supabase project as the ChapChap mobile app.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Threat model and design decisions (`docs/THREAT_MODEL.md`, `ASSUMPTIONS.md`) | Done |
| 2 | Database: moderation state, RLS, audited RPCs (`db/proposed/018_*.sql`) | Proposed + tested locally |
| 3 | Foundation: scaffold, Supabase SSR auth, MFA gate, role/scope, shell, generated types, action wrapper | Done |
| 4 | Moderation modules: users, posts/comments, media, reports + appeals, message oversight, enforcement probe (`db/proposed/020_*.sql`, `021_*.sql`) | Done, tested locally |
| 5 | Platform surfaces: schools & join codes, announcements, versioned guidelines, staff access, settings, maintenance, analytics, hash-chained audit log + CSV export (`db/proposed/022_*.sql`) | Done, tested locally |
| 6 | Hardening evidence (`docs/evidence/022_attack_report.txt`), CSP/HSTS and headers, export rate limit, `DEPLOY.md`, `MOBILE_CHANGES.md` | Done |

Nothing has been applied to production. `APPLY.md` is the staging-first runbook.

## Security model in one screen

- **No service-role key anywhere.** The browser only ever holds the anon key, and
  every privileged write goes through one dedicated, `NOINHERIT` Postgres login
  that runs on the admin's own Supabase session and re-authorizes in-database.
- **Authorization is in Postgres.** RLS plus 38 `SECURITY DEFINER` RPCs decide
  what happens; the UI only decides what to offer. The app can be wrong without
  becoming a privilege escalation.
- **MFA is mandatory.** Staff need a verified TOTP `aal2` session; the database
  re-checks `aal`/`amr` on every RPC and returns null/denies otherwise.
- **Every action is audited.** Each successful RPC writes one append-only audit
  row in the same transaction; an audit failure aborts the change. Private
  messages require a reason and are audited before content is returned. Since 022
  the log is a **sha256 chain** (`prev_hash`/`row_hash`), so a deleted or
  reordered row is detectable even after a restore, and *reading* the log is
  itself logged (`audit.read`, `audit.export`).
- **Headers and CSP.** `next.config.ts` ships a strict CSP (no framing, no
  plugins, `form-action 'self'`), HSTS in production, `no-store` on every
  response, and a 5-per-minute per-operator limit on the CSV export.
- **Fail closed.** Unknown roles, missing staff rows, an unreachable database or a
  stale cookie all resolve to a denial, never a degraded allow.

## Local development

```sh
npm install
cp .env.example .env.local   # fill in the three required variables
npm run dev
```

| Script | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests for policy, claims, session and the action wrapper |
| `npm run db:types` | Regenerate `src/lib/database.types.ts` from a migration-built database |
| `npm run verify:shell` | HTTP checks against a running dev server |
| `npm run verify:build` | Audits the production build for privileged credentials |
| `npm run db:test` | Apply 018–022 and run pgTAP against a **disposable** database (313 assertions) |
| `npm run test:e2e` | Playwright acceptance run (ban → writes fail → posts vanish). Skips without a Supabase project; needs `npx playwright install chromium` |
| `python3 scripts/ban-evidence.py` | The same ban → enforcement flow without a browser, against a disposable database |
| `python3 scripts/attack-probe.py` | 64 hostile HTTP attempts against a running dev/staging server; writes `docs/evidence/022_attack_report.txt` |

`docs/evidence/` holds the actual output of these checks, with caveats.

## Layout

```
src/app/(auth)      sign-in, MFA challenge, lost-authenticator help
src/app/(admin)     authenticated shell and admin routes
src/lib/auth        claims → MFA status → staff identity → permission policy
src/lib/gateway     the only path to privileged SQL (session-scoped, audited, committed)
src/lib/actions     guarded server-action wrapper (session, permission, zod) + moderation commands
src/lib/data        typed read models, one function per console RPC
src/components/moderation   tables, filters, reason-required command dialogs
src/components/platform     multi-field command forms, audit CSV export dialog
src/proxy.ts        session refresh + coarse route guard
db/{proposed,rollback,tests}   numbered migrations, rollbacks, pgTAP suites
DEPLOY.md / APPLY.md / MOBILE_CHANGES.md   release runbook, database runbook, mobile contract
tests/e2e           Playwright acceptance test (browser evidence)
```
