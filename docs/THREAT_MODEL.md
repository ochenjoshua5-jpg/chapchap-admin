# ChapChap Command Centre — Phase 1 threat model

**Boundary:** Untrusted browser → Next.js server actions/handlers → verified user session → Postgres. Mobile clients call the same database independently. Protect student identities, private messages, reporter details, media, school codes and audit evidence. **Roles:** active `chapchap_admins` only; admin and super_admin have global data access, moderators only assigned schools and no private messages. Data access does not imply permission to administer roles or purge records.

## STRIDE — required controls, not yet implemented

| Threat | ChapChap risk | Control and negative test |
|---|---|---|
| Spoofing | Stolen session or social `admin` label impersonates staff. | Verify identity, TOTP-backed AAL2, active membership and scope on every privileged call. Reject AAL1, guests and revoked staff even with an old JWT. |
| Tampering | Modified target IDs, forged notices or direct mobile writes defeat moderation. | Validate inputs and request origin; derive scope from stored targets. Enforce restrictive RLS and repeat checks inside definer RPCs with `set search_path = ''`. Reject suspended batch sends. |
| Repudiation | Reviewer rewrites history or reads DMs without evidence. | Append actor, action, target, minimized before/after and database time in the same transaction. No audit UPDATE/DELETE/TRUNCATE grants. Force audit failure: neither changes nor messages may escape. |
| Information disclosure | Insider browses chats; cached results leak between schools. | Admin app uses audited RPCs only, never direct chat queries. Log reason and message IDs before each page or preview; no bodies in logs, shared caches or exports. Deny moderator reads. |
| Denial of service | Unbounded blob scans, analytics or cascading deletes disrupt mobile use. | Bound pages, bytes and query time; rate-limit requests. Soft-delete first; require super_admin, typed target and dependency/hold checks for purge. Reject mismatched confirmation. |
| Elevation of privilege | Service role bypasses RLS; reviewer grants bypass school checks. | Keep secrets server-only; prefer caller JWT, narrow EXECUTE grants and qualified objects. Deny cross-school actions and direct privileged writes, including via legacy paths. |

## Moderation gaps in migrations 001–017

- **Identity and cases (001, 006–007):** No independent staff registry, TOTP gate, append-only audit or appeals. Reviews are mutable and follow the reporter’s school, not necessarily the target’s. Separate triage from enforcement.
- **Enforcement (001, 004–005, 008–009, 013–017):** No sanctions, tombstones, media quarantine or maintenance gates. Direct post deletes cascade to replies; network blob reads survive hiding a post. Restrict preference `ALL`, validate notification recipients and cover guest reads, chat RPCs and embedded copies.
- **Privacy (017):** Member reads and per-user hiding are not audited staff access. Message text is readable in the schema; no E2EE established. Verify payloads before rollout; if encrypted, expose audited metadata/report context only.
- **Codes and policy (009–012, 016):** Known universal seed enabled by default; deployed state unknown. Retire it, rotate school codes with hash-only storage and one-time display, review outstanding grants. Add trusted announcements, versioned guidelines, settings and retention rules.
- **Analytics (001–002, 013):** Counters do not measure eligibility. Count distinct `chapchap_post_likes.actor_id` per post, excluding its author and currently suspended or banned actors. Derive aggregates from scoped source rows, never counters.

**Evidence:** [Mobile source at b5fdc44](https://github.com/ochenjoshua5-jpg/chapchap/tree/b5fdc44adad6d39117c63eb5fcaef1422fbd8f40/supabase/migrations) · 17 migrations, 25 application tables. Static review only; see [assumptions](../ASSUMPTIONS.md) for verification and remaining risks.

## Phase 5 status — what the controls became

Each STRIDE row above now has an implementation and a negative test. "Implemented" means the
migration and an assertion exist; it does not mean the control has been exercised against hosted
Supabase.

| Threat | Where the control lives now | Negative test |
|---|---|---|
| Spoofing | `cc_private.staff_role()` + `authorize()`/`global_staff()` in every RPC; AAL2/TOTP checked in Postgres, not only in the app | 022 TAP: anon, student JWT, forwarded student and missing identity refused on all 15 RPCs; `attack-probe.py` session cases |
| Tampering | `set search_path=''` definer RPCs, bound parameters only (no dynamic SQL), scope derived from stored rows, restrictive mobile RLS | `attack-probe.py` injection cases (payloads stored as text), cross-origin export refusal, 405 on every other verb |
| Repudiation | Append-only `chapchap_audit_log` **plus a sha256 chain** (`prev_hash`/`row_hash`, advisory-lock writer) and audited `audit.read`/`audit.export` verbs | 022 TAP: every row links to its predecessor, every hash recomputes, one row per action; export count equals a pre-export snapshot |
| Information disclosure | Audited RPCs only; message reason gate; column-scoped grants on announcements/guidelines; `no-store` on every response | `attack-probe.py`: `select *` and `created_by` refused, moderator scope escapes refused, CSV formula injection neutralised |
| Denial of service | Bounded page sizes, `statement_timeout`, 50 000-row export cap, 5/min/operator export limit | 022 TAP asserts the cap and the clamp (1–365 days, ≤50 announcements per page); unit tests cover the limiter |
| Elevation of privilege | Gateway-only EXECUTE, `NOINHERIT` login, policy mirroring the database (`schools.manage`, `audit.read` = admin+) | 022 TAP guardrails (last super admin, moderator needs a school, no other role may hold one); `tests/policy.test.ts` |

**Honest gaps that remain:** no notification delivery for a published announcement; no media preview
(still metadata-only, see Phase 4 decisions); the CSP still allows inline scripts; the CSV limiter is
per process; and the browser-level Playwright spec has never been executed in this environment.
