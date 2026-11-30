"""Run a command with the local PostgreSQL test server's URL in its environment.

The credentials come from %LOCALAPPDATA%/qa-smart-ai/postgres/credentials.json (outside the
project, never committed) and are passed only through the child's environment, never printed.

    python -I qa-evidence/scripts/with_pg.py test   -- <command...>   # sets QA_SMART_AI_TEST_DATABASE_URL (server)
    python -I qa-evidence/scripts/with_pg.py app:DB -- <command...>   # sets QA_SMART_AI_DATABASE_URL for database DB
    python -I qa-evidence/scripts/with_pg.py create:DB                 # create an empty database DB
    python -I qa-evidence/scripts/with_pg.py drop:DB                   # drop a test database DB (qa_* names only)
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote

CREDENTIALS = Path(os.environ["LOCALAPPDATA"]) / "qa-smart-ai" / "postgres" / "credentials.json"


def url(database: str) -> str:
    c = json.loads(CREDENTIALS.read_text(encoding="utf8"))
    return f"postgresql://{quote(c['user'])}:{quote(c['password'], safe='')}@{c['host']}:{c['port']}/{database}"


def main() -> int:
    mode, *rest = sys.argv[1:]
    command = rest[rest.index("--") + 1:] if "--" in rest else []
    env = dict(os.environ)
    if mode == "test":
        env["QA_SMART_AI_TEST_DATABASE_URL"] = url("postgres")
    elif mode.startswith(("app:", "create:", "drop:")):
        kind, database = mode.split(":", 1)
        if not re.fullmatch(r"qa_[a-z0-9_]{1,50}", database):
            raise SystemExit("Database names must look like qa_<letters/digits/_>.")
        if kind in {"create", "drop"}:
            import psycopg

            with psycopg.connect(url("postgres"), autocommit=True) as admin:
                if kind == "create":
                    admin.execute(f'CREATE DATABASE "{database}"')
                else:
                    admin.execute(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE)')
            print(f"{kind}d database {database}")
            return 0
        env["QA_SMART_AI_DATABASE_URL"] = url(database)
    else:
        raise SystemExit(__doc__)
    if command and Path(command[0]).exists():
        command[0] = str(Path(command[0]).resolve())  # Windows needs a native path here
    return subprocess.call(command, env=env)


if __name__ == "__main__":
    sys.exit(main())
