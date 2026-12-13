# What the mobile app must change (022)

The console now owns schools, join codes, announcements, community guidelines,
staff access and platform settings. This file is the contract for the mobile
repository — the app will not see the new data until it is updated.

The mobile schema is migrations 001–017 of
[`ochenjoshua5-jpg/chapchap`](https://github.com/ochenjoshua5-jpg/chapchap).
`022_platform_surfaces.sql` is additive on top of it: it never drops, never
renames and never retypes a mobile column.

## 1. New mobile-readable tables and columns

| Object | Change | Who may read it |
|---|---|---|
| `public.chapchap_announcements` | added `title text not null default ''`, `kind text not null default 'notice'` (`notice` \| `maintenance` \| `safety`), `created_by uuid` | `authenticated` may `select` **only** `id, school_id, title, body, kind, created_at` — column-scoped grant, so `created_by` and `deleted_at` are invisible to clients |
| `public.chapchap_guidelines` (new) | `version int primary key`, `body text`, `published boolean`, `created_by uuid`, `created_at timestamptz` | `authenticated` may `select` `version, body, created_at` and only rows with `published = true` |
| `public.chapchap_schools` | added `archived_at timestamptz` | unchanged: the mobile app still has **no** client grant on this table |

`chapchap_announcements` became RLS-enabled with a **restrictive** select policy:

```sql
using (deleted_at is null
  and (school_id is null or exists(select from chapchap_profiles p
        where p.id = auth.uid() and p.school_id = chapchap_announcements.school_id))
  and (school_id is null or exists(select from chapchap_schools s
        where s.id = chapchap_announcements.school_id and s.archived_at is null)))
```

So a client sees: network-wide notices (`school_id is null`), notices for its own
school, nothing withdrawn, and nothing for an archived school. `select *` will
fail with a column-privilege error — **the app must name its columns**.

## 2. What the app has to do

1. **Announcements.** `supabase.from('chapchap_announcements').select('id,school_id,title,body,kind,created_at')` and render `title` (may be empty) above `body`, with `kind` driving the visual treatment (`maintenance` → warning banner, `safety` → prominent). Order by `created_at desc`. Do not select `*`.
2. **Guidelines.** `supabase.from('chapchap_guidelines').select('version,body,created_at').order('version', { ascending: false }).limit(1)`. Show that text on the rules screen; cache the `version` and re-fetch when the app starts, because a new version can be published at any time and older text must not be shown as current.
3. **Maintenance banner.** `chapchap_platform_settings` was already `select`-granted to `authenticated` in 018. Read `maintenance` and `notice` on the home screen; when `maintenance` is true, show the notice and expect writes to fail (the 018/020 enforcement policies already refuse them).
4. **Archived schools.** If the app caches a school list, treat `archived_at is not null` as closed once the console exposes it. Because the app has no grant on `chapchap_schools`, this only matters where it already receives school data from another source.
5. **Join codes.** The console now stores an invitation code as a SHA-256 hash with an expiry (`invite_code_hash`, `invite_code_expires_at`). The app must keep sending the raw code through the existing redemption path; the console never returns or stores a recoverable copy, and rolling a code invalidates the old one immediately.

## 3. What the app must not expect

- **No** insert/update/delete grants on announcements or guidelines. Publishing happens only through the console's audited RPCs.
- **No** client grant on `chapchap_admins`, `chapchap_admin_schools` or `chapchap_audit_log`. The audit chain columns (`prev_hash`, `row_hash`) are server-only.
- **No** notification of a new announcement. `chapchap_notifications` is insert-only for `authenticated` in the mobile schema; the console does not write to it. Push delivery needs a separate, reviewed design (see `ASSUMPTIONS.md`).

## 4. Verification checklist for the mobile change

```sql
-- as a student JWT, after 022:
set local role authenticated;
set local request.jwt.claims = '{"sub":"<student uuid>","role":"authenticated","aal":"aal1"}';
select id, school_id, title, body, kind, created_at from chapchap_announcements;          -- own school + network
select version, body, created_at from chapchap_guidelines where published;                -- one row
select created_by from chapchap_announcements;                                            -- permission denied
select * from chapchap_announcements;                                                     -- permission denied
insert into chapchap_announcements(body) values ('x');                                     -- permission denied
```

`db/tests/022_platform_surfaces.sql` asserts each of these lines as pgTAP
assertions, including the column-privilege failures, so the mobile contract and
the database test cannot drift apart silently.

## 5. Sequencing

Ship the mobile change **before** the console publishes its first announcement, or
students will see an empty feed while the console says the notice is live. The
console pages read the same tables the app does (through audited definer RPCs), so a
notice published from `/admin/announcements` is indistinguishable from one the app
would have to render.
