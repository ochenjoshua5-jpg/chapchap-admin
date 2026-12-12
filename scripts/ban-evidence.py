#!/usr/bin/env python3
"""
Ban enforcement evidence (the Playwright acceptance flow, without a browser).

What this script does, in order, against a database with migrations 002-021 applied:

  1. opens a *student* session (role `authenticated` + transaction-local JWT claims,
     exactly what PostgREST sets for the mobile app) and confirms the student can
     read their profile, and that their posts are visible;
  2. a moderator tries to ban the student -> refused (ban is an admin power);
  3. an admin bans the student through `chapchap_admin_profile`, the same RPC the
     dashboard's Ban button calls, and the audit row is shown;
  4. the *same* student session is used again: the profile is unreadable, an insert
     is refused by row-level security, and the posts list is empty;
  5. a different student still reads their own world (the ban is targeted).

It writes nothing to the repository and needs no network. Point it at a disposable
database only:

    CC_DB_DSN="host=/tmp/ccpg user=postgres dbname=ccdb" python3 scripts/ban-evidence.py

Exit code is non-zero if any step does not behave as stated.
"""
from __future__ import annotations

import os
import sys

try:
    import psycopg
except ImportError:  # pragma: no cover - operator hint only
    sys.exit("psycopg 3 is required: pip install 'psycopg[binary]'")

DSN = os.environ.get("CC_DB_DSN", "")
if not DSN:
    sys.exit("Set CC_DB_DSN to a disposable PostgreSQL database with migrations 002-021 applied.")

# Fixed ids so a re-run on the same disposable database is recognisable.
NET = "36000000-0000-4000-8000-0000000000aa"
SCHOOL = "36000000-0000-4000-8000-00000000000a"
STUDENT = "36000000-0000-4000-8000-000000000001"
OTHER = "36000000-0000-4000-8000-000000000002"
MOD = "36000000-0000-4000-8000-000000000003"
ADMIN = "36000000-0000-4000-8000-000000000004"
POST1 = "36000000-0000-4000-8000-0000000000b1"
POST2 = "36000000-0000-4000-8000-0000000000b2"

out: list[str] = []


def log(line: str = "") -> None:
    out.append(line)
    print(line, flush=True)


def fail(line: str) -> None:
    log(f"UNEXPECTED: {line}")
    print("\n".join(out))
    sys.exit(1)


conn = psycopg.connect(DSN, autocommit=True)


def sql(statement: str, params: tuple | None = None):
    """Run inside an implicit transaction so `with conn.transaction()` nests as a savepoint."""
    with conn.transaction():
        cursor = conn.execute(statement, params)
        return cursor.fetchall() if cursor.description else []



def as_mobile(user: str, statement: str):
    """Run one statement as the mobile role, the way PostgREST would."""
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute(
            "select set_config('request.jwt.claims', %s, true)",
            ('{"sub":"%s","role":"authenticated","aal":"aal1","amr":[{"method":"password"}]}' % user,),
        )
        cursor = conn.execute(statement)
        return cursor.fetchall() if cursor.description else []


def as_staff(user: str, statement: str):
    """Run one statement as the gateway role with verified AAL2 claims."""
    with conn.transaction():
        conn.execute("set local role chapchap_gateway")
        conn.execute(
            "select set_config('request.jwt.claims', %s, true)",
            ('{"sub":"%s","role":"authenticated","aal":"aal2","amr":[{"method":"password"},{"method":"totp"}]}' % user,),
        )
        cursor = conn.execute(statement)
        return cursor.fetchall() if cursor.description else []


# ---------------------------------------------------------------- fixtures
def seed() -> None:
    for user in (STUDENT, OTHER, MOD, ADMIN):
        sql("insert into auth.users(id) values (%s) on conflict do nothing", (user,))
    sql("insert into public.chapchap_networks values (%s,'evidence network') on conflict do nothing", (NET,))
    sql(
        "insert into public.chapchap_schools(id,name,network_id,handle_suffix) values (%s,'Evidence School',%s,'.ev')"
        " on conflict do nothing",
        (SCHOOL, NET),
    )
    for user, handle in ((STUDENT, "ev.stu"), (OTHER, "ev.other"), (MOD, "ev.mod"), (ADMIN, "ev.adm")):
        sql(
            "insert into public.chapchap_profiles(id,school_id,handle) values (%s,%s,%s) on conflict do nothing",
            (user, SCHOOL, handle),
        )
    sql(
        "insert into public.chapchap_admins values (%s,'moderator',true),(%s,'admin',true)"
        " on conflict (user_id) do update set role=excluded.role,active=true",
        (MOD, ADMIN),
    )
    sql(
        "insert into public.chapchap_admin_schools values (%s,%s) on conflict do nothing",
        (MOD, SCHOOL),
    )
    sql(
        "insert into public.chapchap_posts(id,author_id,body) values (%s,%s,'evidence post one'),(%s,%s,'evidence post two')"
        " on conflict (id) do update set hidden_at=null, deleted_at=null",
        (POST1, STUDENT, POST2, STUDENT),
    )
    # A previous run may have left the account banned; start from a clean state.
    sql("update cc_private.chapchap_profiles set banned=false where id=%s", (STUDENT,))


def main() -> None:
    seed()
    log("=== Ban enforcement at the API boundary (in-sandbox replay of the Playwright acceptance test)")
    log("Browser unavailable in this sandbox (see docs/evidence/README.md); this script issues the same")
    log("three requests the committed Playwright spec makes, as the same Postgres roles and JWT claims.")
    log()

    log("[1] before the ban - student session")
    rows = as_mobile(STUDENT, f"select id from public.chapchap_profiles where id='{STUDENT}'")
    if len(rows) != 1:
        fail(f"student reads {len(rows)} own profiles before the ban")
    log(f"    select own profile                -> rows: {len(rows)}")
    rows = as_mobile(STUDENT, f"select id from public.chapchap_posts where author_id='{STUDENT}'")
    if len(rows) < 2:
        fail(f"student sees {len(rows)} own posts before the ban")
    log(f"    own posts visible                 -> rows: {len(rows)}")
    log()

    log("[2] the dashboard ban")
    try:
        as_staff(MOD, f"select public.chapchap_admin_profile('{STUDENT}','ban','moderator attempt')")
        fail("a moderator was allowed to ban")
    except psycopg.Error as error:
        log(f"    moderator attempts a ban          -> DENIED: {str(error).splitlines()[0]}")
    as_staff(ADMIN, f"select public.chapchap_admin_profile('{STUDENT}','ban','evidence: replay of the dashboard ban')")
    log("    admin bans the account            -> applied")
    row = sql(
        "select action,target_id,reason from public.chapchap_audit_log where action='profile.ban' and target_id=%s"
        " order by occurred_at desc limit 1",
        (STUDENT,),
    )[0]
    log(f"    audit row                         -> {row[0]} {row[1]} ({row[2]})")
    log()

    log("[3] after the ban - the same student session")
    rows = as_mobile(STUDENT, f"select id from public.chapchap_profiles where id='{STUDENT}'")
    if rows:
        fail("the banned student can still read their profile")
    log(f"    select own profile                -> rows: {len(rows)}")
    try:
        as_mobile(STUDENT, f"insert into public.chapchap_posts(author_id,body) values ('{STUDENT}','after ban')")
        fail("the banned student could still insert a post")
    except psycopg.Error as error:
        log(f"    write                             -> DENIED: {str(error).splitlines()[0]}")
    rows = as_mobile(STUDENT, f"select id from public.chapchap_posts where author_id='{STUDENT}'")
    if rows:
        fail(f"the banned student can still see {len(rows)} posts")
    log(f"    own posts visible                 -> rows: {len(rows)}")
    log()

    log("[4] a different student can still read their own world")
    rows = as_mobile(OTHER, f"select id from public.chapchap_profiles where id='{OTHER}'")
    if len(rows) != 1:
        fail("an unrelated student lost access")
    log(f"    other student sees own profile    -> rows: {len(rows)}")
    log()
    log("RESULT: ban -> writes refused by RLS, posts and profile gone, no collateral damage.")

    target = os.environ.get("CC_EVIDENCE_OUT", "")
    if target:
        with open(target, "w", encoding="utf-8") as handle:
            handle.write("\n".join(out) + "\n")
        print(f"\nwrote {target}")


if __name__ == "__main__":
    main()
