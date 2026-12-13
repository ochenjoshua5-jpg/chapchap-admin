#!/usr/bin/env python3
"""Run the proposed migrations and pgTAP suites against a DISPOSABLE database.

Never point this at production. It refuses databases whose name does not look
disposable and requires an explicit opt-in flag, because it applies DDL.

    export CC_DISPOSABLE_DB=postgresql://postgres@localhost:5432/postgres
    export CC_ALLOW_DDL=1
    python3 scripts/db-test.py            # rollback 019/018, apply 018+019, run tests

For the isolated, no-cloud reproduction used for the committed evidence, see
docs/evidence/README.md (embedded PostgreSQL, Unix socket only).
"""
import glob
import os
import sys

try:
    import psycopg
except ImportError:  # pragma: no cover - environment guidance
    sys.exit("pip install 'psycopg[binary]' first")

dsn = os.environ.get("CC_DISPOSABLE_DB", "")
if not dsn:
    sys.exit("Set CC_DISPOSABLE_DB to a disposable database URL")
if os.environ.get("CC_ALLOW_DDL") != "1":
    sys.exit("Refusing to run DDL: set CC_ALLOW_DDL=1 (disposable database only)")
name = dsn.rsplit("/", 1)[-1].split("?")[0]
if not any(marker in name for marker in ("test", "stage", "scratch", "ci", "tmp")):
    sys.exit(f"Refusing {name!r}: database name must contain test/stage/scratch/ci/tmp")
if os.environ.get("PRODUCTION") or os.environ.get("VERCEL_ENV") == "production":
    sys.exit("Refusing: production environment detected")

connection = psycopg.connect(dsn, autocommit=True)


def run(sql: str) -> None:
    result = connection.execute(sql)
    while True:
        if result.description:
            for row in result:
                print(row[0])
        if not result.nextset():
            break


def files(folder: str, reverse: bool = False) -> list[str]:
    return sorted(glob.glob(os.path.join(os.path.dirname(__file__), "..", "db", folder, "*.sql")), reverse=reverse)


def main() -> None:
    for path in files("rollback", reverse=True):
        print(f"-- rollback {os.path.basename(path)}")
        run(open(path, encoding="utf8").read())
    for folder in ("proposed", "tests"):
        for path in files(folder):
            print(f"-- apply {folder}/{os.path.basename(path)}")
            run(open(path, encoding="utf8").read())


if __name__ == "__main__":
    main()
