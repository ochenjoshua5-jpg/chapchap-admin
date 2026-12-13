# Vendored base schema (001–017)

These seventeen files are an unmodified copy of
`ochenjoshua5-jpg/chapchap` → `supabase/migrations/`, taken from `main` at commit
`048bfb3625a55ac726020d4b90575721521c70fa`.

They are vendored on purpose: the command-centre migrations are *additive* on top
of the mobile schema, so the database test suite cannot run without them, and the
mobile repository is not a dependency of this one. They are read-only here — never
edit them; a change belongs upstream and then gets re-copied.

`018`–`022` (the command centre) and the pgTAP suites are **not** vendored. The CI
workflow assembles them from `db/proposed/` and `db/tests/` into `supabase/` at run
time, so those directories stay the single source of truth and cannot drift.
