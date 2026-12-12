# ChapChap Command Centre — decisions and evidence

Phase 1, 2026-12-12. These are design decisions, not deployed controls.

| Decision | Reason | How to change or verify |
|---|---|---|
| Deliver the threat model and gap list only. | Phase 1 is the only numbered phase in the current brief. No executable changes or environment access are needed for its evidence. | Extend the phase list with implementation deliverables and acceptance tests; start proposed SQL at 018 with rollback, pgTAP and staging-first APPLY.md. |
| Use the mobile GitHub revision below as the baseline, not live database state. | All requested sources were accessible. Deployment drift and Auth configuration are unknown. | Compare a sanitized staging schema, grants and Auth settings before migration design; reconcile drift and re-pin the source. |
| Global admin and super_admin may read any DM, not just reports. Moderators cannot read DMs. Require a reason on every staff read. | Current owner policy supersedes the earlier proposal. Global access creates insider risk even with MFA. | Amend the audited RPC authorization and negative tests together. Review access logs independently and approve privacy notices and retention before rollout. |
| Use dedicated staff identities without social membership; keep participant chat access separate. | Existing member policies must continue working for mobile. A staff identity with ordinary chat membership could bypass the audit boundary. | Enforce separation at provisioning and in database policies/RPCs; test dual-role denial. Never expose an unrestricted service client to the admin read path. |
| Moderators triage their assigned schools’ reports but may act only on assigned targets. Escalate ambiguous ownership. | Network visibility is wider than school jurisdiction. | Change the scope rules and cross-school tests together, including mixed-school threads. |
| Preserve evidence pending a documented retention and safeguarding policy; disable permanent purge until approved. | Cascades can destroy other users’ replies and case history. | Define class-specific deadlines, holds, backup treatment and purge approval before enabling deletion. |
| Database enforcement affects subsequent requests, not already downloaded copies. | RLS cannot retract screenshots, offline caches or delivered push previews. | Verify mobile cache invalidation, notification redaction and status/error handling separately. |

## Source checks

Read [AGENTS.md](https://github.com/ochenjoshua5-jpg/chapchap/blob/b5fdc44adad6d39117c63eb5fcaef1422fbd8f40/AGENTS.md) and migrations 001–017 from `ochenjoshua5-jpg/chapchap` at `b5fdc44adad6d39117c63eb5fcaef1422fbd8f40`. All 18 GitHub file SHA-256 digests matched the supplied WOW.txt handoff. No production queries or schema inference from credentials.

GitHub repository metadata checked 2026-12-12: [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) (last push Dec 4), [Kiranism/next-shadcn-dashboard-starter](https://github.com/Kiranism/next-shadcn-dashboard-starter) (Dec 8), [shadcn-ui/ui](https://github.com/shadcn-ui/ui) (Dec 10). All reported MIT, unarchived, recently active. Metadata is not a dependency security audit. No code or assets imported.

## Phase 2 — database proposal 018

The following supersedes Phase 1 scope-only and provisional authorization choices. See [APPLY.md](APPLY.md) before using the proposal.

| Decision | Reason | How to change or verify |
|---|---|---|
| One atomic migration with eight gateway-only admin RPCs. No ordinary JWT, even a staff JWT, directly executes them. | PostgREST client access would bypass the required server entry point. This uses a restricted SQL login, not a service-role bypass. | Add a verified session adapter in the server phase and run real staging HTTP tests. Never grant these functions to API roles. |
| Keep profile sanctions on the original table in `cc_private`; expose original fields as a public invoker view. | The mobile engine uses wildcard reads; table-wide grants would expose warnings and suspension expiry to peers. | Validate view relationships, mobile signup, Realtime and schema cache in staging. Future foreign keys reference the base table. |
| Moderators may warn, suspend up to 24 hours, moderate posts and decide single-scope cases; all involved schools must be assigned. Only global staff can ban, restore profiles, clear suspensions, publish, issue codes or view DMs. Staff provisioning and maintenance are super-admin only. | A reporter’s school alone is not authority over another school. | Adjust the database permission checks and role tests together. |
| Reports carry the new public status and response. Legacy review notes stay private; direct legacy reviewer writes are retired. Appeals currently cover the reporter contesting a closed report, one per report. An appeal decision does not auto-reverse a sanction. | Prevent leaking private notes or changing an unrelated sanction. Banned users cannot write. | Add a separately verified sanction-appeal/recovery channel before offering banned-account appeals. |
| Suspension and maintenance block ordinary writes. Bans and deleted accounts additionally lose social reads. Hidden/deleted content is filtered, not cascade-deleted. No hard-purge function or direct client post DELETE. | Retention, legal holds and cascade impact have not been approved. | A later purge requires super-admin, typed target, hold checks and atomic audit. Adapt the mobile post-delete path to a safe soft-delete action. |
| Code expiry must be explicit; NULL revokes, a future time rotates. Disable the known universal seed without revoking already issued guest grants. | Avoid accidental recovery or reliance on a published secret. | Review live grants separately and verify code length in staging. |
| Blob filtering recognizes same-owner raw SHA-256 CIDv1 and legacy digest references from the pinned mobile `data.ts`. | No normalized attachment foreign key exists. | Test legacy encodings and shared media; use an explicit reference index before relying on this for all historical media. Previously delivered copies are out of reach. |
| Local evidence uses PostgreSQL with synthetic Supabase claims. | No production SQL permitted. | Repeat on a disposable Supabase stack with real Auth and PostgREST per the runbook. |

## Phase 3 — foundation decisions

| Decision | Reason | How to change or verify |
|---|---|---|
| Type generation is a small introspector (`scripts/generate-types.ts`) over the migration-built database instead of the Supabase CLI. | No cloud credentials are available, and types must come from the real schema, not guesses. | `DATABASE_URL=... npm run db:types -- --check` fails when committed types drift; swap in the Supabase CLI if preferred and keep the check in CI. |
| `019_staff_identity.sql` adds a gateway-only `chapchap_admin_whoami()` instead of granting the app access to `chapchap_admins`. | 018 deliberately gives the gateway no table privileges, but the shell needs its own role/scope. The RPC is read-only, non-audited and returns no personal data. | Grants and MFA behaviour are asserted in `db/tests/019_staff_identity.sql`. 018 itself is unchanged. |
| Identity is resolved per request: verified JWT claims (`getClaims` via JWKS, `getUser` fallback) then a database confirmation. No role, scope or MFA status is cached in the cookie. | A revoked staff row, downgraded role or stale AAL claim must take effect on the next request. | Costs two round trips per page; measure before caching, and never cache across users. |
| Staff MFA is TOTP `aal2` only; SMS or WebAuthn claims do not satisfy it. | Mirrors `cc_private.staff_role()` so the UI and the database agree. | Change `src/lib/auth/claims.ts` and the SQL function together. |
| Navigation and routes are permission-driven (`can(role, …)`); planned modules resolve through the same table and 404 outside scope. | A new module cannot silently skip a role check. | Add the permission in `src/lib/auth/policy.ts`, the SQL rule in a migration and the nav entry. |
| Privileged calls open one short-lived connection, `SET LOCAL ROLE chapchap_gateway` with transaction-local claims, and **commit before** rows are returned. | Prevents identity leaking through a pooled connection and makes the audit row durable before private content leaves the process. | `src/lib/gateway/client.ts` is the only importer of `pg`; the build audit greps for the opposite. |
| Credentials are posted from the browser to Supabase Auth; server actions only sign out and re-check. | Keeps passwords off our server and avoids a custom CSRF-sensitive login endpoint. | If server-side login is later required, use a route handler with origin checks and rate limiting. |
| A non-production fixture mode (`CC_DEV_FIXTURES=1`) exists for HTTP evidence and design review. It requires a non-production build, is never selected by tenant input, only activates when no Supabase cookie exists, and cannot reach the database. | No hosted Supabase project was available to authenticate against, but evidence must be real HTTP traffic. | Delete `src/lib/dev/fixtures.ts` plus its two guards before launch; nothing else depends on it. |
| The unused `@supabase/postgres-meta` dependency was removed; `npm audit` (including dev) now reports 0 vulnerabilities. | It pulled Fastify/tinypool advisories for a schema-introspection server we do not run; types come from `scripts/generate-types.ts` instead. | Keep `npm audit` and `npm run verify:build` in CI; re-check on every dependency bump. |
