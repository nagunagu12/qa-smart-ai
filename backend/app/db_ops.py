"""Database operations: full backups, verified restores, and moving SQLite data to PostgreSQL.

Full backups contain *every* workspace, not just the main file:
- SQLite: a folder ``<db folder>/backups/<name>-full-<time>/`` with consistent copies (SQLite
  backup API) of the main file and every workspace file, plus ``manifest.json`` (SHA-256 of each
  file and row counts of every table).
- PostgreSQL: ``pg_dump`` custom-format archive of the whole database (all schemas) plus a
  manifest with row counts. Written to QA_SMART_AI_BACKUP_DIR (default ``backend/backups``).

Restores verify the backup first, keep a safety backup of the current data, and check row
counts against the manifest afterwards. Stop the API before restoring.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import unquote, urlsplit, urlunsplit

from backend.app import migrations
from backend.app.database import control_database_path, database_url, is_postgres

DEFAULT_BACKUP_DIR = Path(__file__).resolve().parents[1] / "backups"


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _sqlite_counts(path: Path) -> dict[str, int]:
    connection = sqlite3.connect(path)
    try:
        tables = [row[0] for row in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        return {table: connection.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0] for table in tables}
    finally:
        connection.close()


def _sqlite_copy(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    src, dst = sqlite3.connect(source), sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def _sqlite_workspace_files(main: Path) -> list[Path]:
    folder = main.parent / "workspaces"
    return sorted(folder.glob("*.sqlite3")) if folder.is_dir() else []


# ---- PostgreSQL tools -------------------------------------------------------------------------

def _pg_tool(name: str) -> str:
    folder = os.environ.get("QA_SMART_AI_PG_BIN", "").strip()
    candidates = [Path(folder) / f"{name}.exe", Path(folder) / name] if folder else []
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"{name} was not found. Install the PostgreSQL client tools or set QA_SMART_AI_PG_BIN.")
    return found


def _pg_connection_args(url: str) -> tuple[str, dict[str, str]]:
    """The URL without its password (for the command line) and an environment carrying it."""
    parts = urlsplit(url)
    env = dict(os.environ)
    if parts.password:
        env["PGPASSWORD"] = unquote(parts.password)
    netloc = parts.hostname or ""
    if parts.port:
        netloc = f"{netloc}:{parts.port}"
    if parts.username:
        netloc = f"{parts.username}@{netloc}"
    return urlunsplit((parts.scheme, netloc, parts.path, parts.query, "")), env


def _run(command: list[str], env: dict[str, str]) -> subprocess.CompletedProcess:
    result = subprocess.run(command, env=env, capture_output=True, text=True)
    if result.returncode != 0:
        message = (result.stderr or result.stdout).strip().splitlines()
        raise RuntimeError(f"{Path(command[0]).name} failed: {message[-1] if message else result.returncode}")
    return result


def _pg_counts(url: str) -> dict[str, int]:
    import psycopg

    counts: dict[str, int] = {}
    with psycopg.connect(url, autocommit=True) as connection:
        tables = connection.execute(
            "SELECT table_schema, table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE' "
            "AND table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY 1, 2").fetchall()
        for schema, table in tables:
            counts[f"{schema}.{table}"] = connection.execute(f'SELECT COUNT(*) FROM "{schema}"."{table}"').fetchone()[0]
    return counts


def _backup_dir() -> Path:
    return Path(os.environ.get("QA_SMART_AI_BACKUP_DIR", str(DEFAULT_BACKUP_DIR))).expanduser()


# ---- backup -----------------------------------------------------------------------------------

def backup(label: str = "full") -> dict[str, Any]:
    """Full backup of all accounts and every workspace. Returns {path, manifest}."""
    if is_postgres():
        url = database_url()
        folder = _backup_dir()
        folder.mkdir(parents=True, exist_ok=True)
        archive = folder / f"qa_smart_ai-{label}-{_stamp()}.dump"
        safe_url, env = _pg_connection_args(url)
        counts = _pg_counts(url)
        _run([_pg_tool("pg_dump"), "--format=custom", "--no-owner", "--no-privileges",
              f"--file={archive}", f"--dbname={safe_url}"], env)
        _run([_pg_tool("pg_restore"), "--list", str(archive)], env)  # the archive is readable
        manifest = {"engine": "postgresql", "created_at": datetime.now(timezone.utc).isoformat(),
                    "archive": archive.name, "sha256": _sha256(archive), "row_counts": counts}
        Path(f"{archive}.json").write_text(json.dumps(manifest, indent=2), encoding="utf8")
        return {"path": str(archive), "manifest": manifest}

    main = Path(control_database_path())
    folder = main.parent / "backups" / f"{main.stem}-{label}-{_stamp()}"
    files: dict[str, dict[str, Any]] = {}
    for source, relative in [(main, Path("main.db")),
                             *[(path, Path("workspaces") / path.name) for path in _sqlite_workspace_files(main)]]:
        target = folder / relative
        _sqlite_copy(source, target)
        files[relative.as_posix()] = {"sha256": _sha256(target), "row_counts": _sqlite_counts(target)}
    manifest = {"engine": "sqlite", "created_at": datetime.now(timezone.utc).isoformat(),
                "source": main.name, "files": files}
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf8")
    return {"path": str(folder), "manifest": manifest}


# ---- restore ----------------------------------------------------------------------------------

def restore(backup_path: str | Path) -> dict[str, Any]:
    """Restore a full backup (or, for SQLite, a single-file migration backup). Stop the API first.

    Returns {safety: path of the backup taken of the current data, verified: bool}.
    """
    backup_path = Path(backup_path)
    if is_postgres():
        return _restore_postgres(backup_path)
    if backup_path.is_file():  # a pre-migration backup of the main file
        return {"safety": str(migrations.restore_backup(backup_path)), "verified": True}
    return _restore_sqlite_folder(backup_path)


def _load_manifest(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise FileNotFoundError(f"No manifest at {path}; refusing to restore an unverified backup.")
    return json.loads(path.read_text(encoding="utf8"))


def _restore_sqlite_folder(folder: Path) -> dict[str, Any]:
    manifest = _load_manifest(folder / "manifest.json")
    if manifest.get("engine") != "sqlite":
        raise ValueError("This backup is not a SQLite backup.")
    for relative, expected in manifest["files"].items():
        file = folder / relative
        if not file.is_file() or _sha256(file) != expected["sha256"]:
            raise RuntimeError(f"Backup file {relative} is missing or changed; nothing was restored.")
        check = sqlite3.connect(file)
        try:
            if check.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise RuntimeError(f"Backup file {relative} failed the integrity check; nothing was restored.")
        finally:
            check.close()
    main = Path(control_database_path())
    safety = backup(label="pre-restore")["path"] if main.exists() else None
    workspaces = main.parent / "workspaces"
    # Workspace files not in the backup did not exist then. No restored workspace refers to them
    # (storage names are never reused), and they stay in the safety backup. Move them aside when
    # possible; never delete them.
    if workspaces.is_dir():
        expected_names = {Path(r).name for r in manifest["files"] if r.startswith("workspaces/")}
        aside = main.parent / "backups" / f"set-aside-{_stamp()}"
        for path in _sqlite_workspace_files(main):
            if path.name not in expected_names:
                aside.mkdir(parents=True, exist_ok=True)
                try:
                    shutil.move(str(path), aside / path.name)
                except OSError:
                    pass  # still open somewhere; harmless, see above
    for relative in manifest["files"]:
        target = main if relative == "main.db" else workspaces / Path(relative).name
        # SQLite's backup API writes the restored pages into the live file safely.
        _sqlite_copy(folder / relative, target)
    verified = all(
        _sqlite_counts(main if relative == "main.db" else workspaces / Path(relative).name) == expected["row_counts"]
        for relative, expected in manifest["files"].items())
    return {"safety": safety, "verified": verified}


def _restore_postgres(archive: Path) -> dict[str, Any]:
    import psycopg

    from backend.app import pg

    manifest = _load_manifest(Path(f"{archive}.json"))
    if manifest.get("engine") != "postgresql" or _sha256(archive) != manifest["sha256"]:
        raise RuntimeError("The archive does not match its manifest; nothing was restored.")
    url = database_url()
    safe_url, env = _pg_connection_args(url)
    _run([_pg_tool("pg_restore"), "--list", str(archive)], env)  # readable before touching anything
    safety = backup(label="pre-restore")["path"]
    pg.close_pools()

    def wipe() -> None:
        with psycopg.connect(url, autocommit=True) as connection:
            with connection.transaction():
                schemas = [row[0] for row in connection.execute(
                    "SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' "
                    "AND nspname <> 'information_schema'")]
                for schema in schemas:
                    connection.execute(f'DROP SCHEMA "{schema}" CASCADE')
                connection.execute("CREATE SCHEMA public")

    def load(path: Path) -> None:
        _run([_pg_tool("pg_restore"), "--no-owner", "--no-privileges", "--single-transaction",
              "--exit-on-error", f"--dbname={safe_url}", str(path)], env)

    wipe()
    try:
        load(archive)
    except Exception:
        wipe()
        load(Path(safety))  # put the data back exactly as it was before the attempt
        raise
    verified = _pg_counts(url) == manifest["row_counts"]
    return {"safety": safety, "verified": verified}


# ---- SQLite -> PostgreSQL ---------------------------------------------------------------------

@contextmanager
def _sqlite_environment(path: Path) -> Iterator[None]:
    """Temporarily run the app's SQLite code against ``path`` (CLI use only; single-threaded)."""
    saved = {key: os.environ.get(key) for key in ("QA_SMART_AI_DATABASE_URL", "QA_SMART_AI_DATABASE_PATH")}
    os.environ.pop("QA_SMART_AI_DATABASE_URL", None)
    os.environ["QA_SMART_AI_DATABASE_PATH"] = str(path)
    try:
        yield
    finally:
        for key, value in saved.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


def _bring_copy_up_to_date(main: Path) -> list[tuple[int, str, Path]]:
    """Upgrade the *copy* to the current schema with the app's own SQLite code."""
    from backend.app import (auth_store, bug_report_store, execution_store, settings_store,
                             test_case_store, voice_analyzer_store)
    from backend.app.database import reset_workspace_database, use_workspace_database, workspace_database_path

    with _sqlite_environment(main):
        auth_store.ensure_schema()
        connection = sqlite3.connect(main)
        try:
            workspaces = connection.execute("SELECT id, storage FROM workspaces ORDER BY id").fetchall()
        finally:
            connection.close()
        result = []
        for workspace_id, storage in workspaces:
            path = Path(workspace_database_path(storage))
            token = use_workspace_database(path)
            try:
                for store in (test_case_store, execution_store, bug_report_store, voice_analyzer_store):
                    store._connect().close()
                settings_store.has_saved_settings()
            finally:
                reset_workspace_database(token)
            result.append((workspace_id, storage, path))
    from backend.app.database import close_idle_connections

    close_idle_connections()  # release the copies so the temporary folder can be removed
    return result


def _rows(connection, table: str, columns: list[str]) -> list[tuple]:
    column_list = ", ".join(f'"{c}"' for c in columns)
    return [tuple(row) for row in connection.execute(f'SELECT {column_list} FROM "{table}"')]


def _fingerprint(rows: list[tuple]) -> str:
    return hashlib.sha256("\n".join(sorted(repr(row) for row in rows)).encode()).hexdigest()


def import_sqlite(source: str | Path) -> dict[str, Any]:
    """Copy a SQLite installation (main file + workspace files) into the configured PostgreSQL database.

    The source files are only read: a consistent copy is taken and upgraded in a temporary folder.
    The target must be empty. Everything is written in one transaction and then verified table by
    table (row count and content fingerprint). Sessions are not copied: everyone signs in again.
    """
    import psycopg

    from backend.app import pg, pg_schema

    if not is_postgres():
        raise RuntimeError("Set QA_SMART_AI_DATABASE_URL to the target PostgreSQL database first.")
    source = Path(source)
    if not source.is_file():
        raise FileNotFoundError(f"SQLite database not found: {source}")
    source_files = [source, *_sqlite_workspace_files(source)]
    source_hashes = {str(path): _sha256(path) for path in source_files}
    url = database_url()

    # Empty = no user data. A database the app has only started on holds just the migration
    # records and the Default workspace row, which the import replaces.
    occupied = [table for table, count in _pg_counts(url).items()
                if count and table != "public.schema_migrations" and not (table == "public.workspaces" and count <= 1)]
    if occupied:
        raise RuntimeError("The target PostgreSQL database is not empty; import refused (nothing changed).")

    report: dict[str, Any] = {"tables": {}, "workspaces": 0}
    with tempfile.TemporaryDirectory(prefix="qa-import-", ignore_cleanup_errors=True) as scratch:
        main_copy = Path(scratch) / source.name
        _sqlite_copy(source, main_copy)
        for path in source_files[1:]:
            _sqlite_copy(path, Path(scratch) / "workspaces" / path.name)
        workspaces = _bring_copy_up_to_date(main_copy)

        target = pg.PgTarget(url, pg.CONTROL_SCHEMA)
        with psycopg.connect(url, autocommit=True) as raw:
            with raw.transaction():
                pg.ddl_lock(raw)
                raw.execute('SET LOCAL search_path TO "public"')
                for version, name, step in pg_schema.MIGRATIONS:
                    if version not in pg_schema.applied_versions(raw):
                        step(raw)
                        raw.execute("INSERT INTO public.schema_migrations VALUES (%s, %s, %s)",
                                    (version, name, pg_schema._now()))
                raw.execute("DELETE FROM workspace_members")
                raw.execute("DELETE FROM workspaces")
                plan = [("public", main_copy, table) for table in pg_schema.CONTROL_TABLE_ORDER]
                for _workspace_id, storage, path in workspaces:
                    schema = pg.schema_for_storage(storage)
                    pg_schema.create_workspace_schema(raw, schema)
                    raw.execute('SET LOCAL search_path TO "public"')
                    plan += [(schema, Path(path), table) for table in pg_schema.WORKSPACE_TABLE_ORDER]
                for schema, sqlite_path, table in plan:
                    copied = _copy_table(raw, sqlite_path, schema, table)
                    report["tables"][f"{schema}.{table}"] = copied
                report["workspaces"] = len(workspaces)
        # Verify after commit, reading back from PostgreSQL.
        with psycopg.connect(url, autocommit=True) as check:
            for key, copied in report["tables"].items():
                schema, table = key.split(".", 1)
                rows = _rows(check, f'{schema}"."{table}', copied["columns"]) if copied["columns"] else []
                copied["verified"] = len(rows) == copied["rows"] and _fingerprint(rows) == copied["fingerprint"]
    pg.close_pools()
    report["source_unchanged"] = all(_sha256(Path(p)) == h for p, h in source_hashes.items())
    report["verified"] = report["source_unchanged"] and all(t["verified"] for t in report["tables"].values())
    report["target"] = str(target)
    return report


def _copy_table(raw, sqlite_path: Path, schema: str, table: str) -> dict[str, Any]:
    from backend.app import pg

    source = sqlite3.connect(sqlite_path)
    try:
        exists = source.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
        source_columns = [row[1] for row in source.execute(f'PRAGMA table_info("{table}")')] if exists else []
        target_columns = [row[0] for row in raw.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = %s AND table_name = %s "
            "ORDER BY ordinal_position", (schema, table))]
        columns = [c for c in target_columns if c in source_columns]
        rows = _rows(source, table, columns) if columns else []
    finally:
        source.close()
    if rows:
        column_list = ", ".join(f'"{c}"' for c in columns)
        placeholders = ", ".join(["%s"] * len(columns))
        with raw.cursor() as cursor:
            cursor.executemany(
                f'INSERT INTO "{schema}"."{table}" ({column_list}) OVERRIDING SYSTEM VALUE VALUES ({placeholders})', rows)
    identity = pg.IDENTITY_COLUMNS.get(table)
    if identity:
        raw.execute(
            f"SELECT setval(pg_get_serial_sequence('\"{schema}\".\"{table}\"', '{identity}'), "
            f'COALESCE((SELECT MAX("{identity}") FROM "{schema}"."{table}"), 1), '
            f'(SELECT MAX("{identity}") FROM "{schema}"."{table}") IS NOT NULL)')
    return {"rows": len(rows), "columns": columns, "fingerprint": _fingerprint(rows)}
