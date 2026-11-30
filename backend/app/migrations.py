"""Versioned migrations for the control database (accounts, sessions, workspaces).

QA data tables are created by their stores; QA records are never moved or rewritten here.

* Before applying any pending migration to a database that already contains tables, a
  consistent backup is written to ``<database folder>/backups/`` (SQLite online backup API).
* ``restore_backup`` puts a backup back in place after first backing up the current file.
* Rollback procedure: stop the API, run ``python -m backend.app.manage db-restore --backup <file>``,
  then run the application version that matches the restored schema.
"""
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from backend.app.database import control_database_path


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---- migration steps ---------------------------------------------------------------------------

def _run_statements(connection: sqlite3.Connection, script: str) -> None:
    """Run statements one by one (executescript would commit the migration's transaction)."""
    for statement in script.split(";"):
        if statement.strip():
            connection.execute(statement)


def _v1_authentication(connection: sqlite3.Connection) -> None:
    """Phase 1 schema: users, sessions, sign-in attempts, audit events."""
    _run_statements(
        connection,
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('Admin', 'QA Tester', 'Viewer')),
            password_hash TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
            must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            password_changed_at TEXT NOT NULL,
            last_login_at TEXT
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            csrf_token TEXT NOT NULL,
            created_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            ip_address TEXT NOT NULL DEFAULT '',
            user_agent TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
        CREATE TABLE IF NOT EXISTS login_attempts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            succeeded INTEGER NOT NULL CHECK (succeeded IN (0, 1)),
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON login_attempts(email, created_at);
        CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts(ip_address, created_at);
        CREATE TABLE IF NOT EXISTS auth_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event TEXT NOT NULL,
            user_id INTEGER,
            actor_user_id INTEGER,
            email TEXT NOT NULL DEFAULT '',
            ip_address TEXT NOT NULL DEFAULT '',
            detail TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );
        """
    )


def _v2_workspaces(connection: sqlite3.Connection) -> None:
    """Workspaces, memberships, account roles Admin/Member, and the Default workspace.

    Phase 1 roles map to: Admin -> account Admin + Manager of Default; QA Tester -> Member +
    QA Tester of Default; Viewer -> Member + Viewer of Default. Existing QA records stay in the
    main database file, which becomes the Default workspace's storage.
    """
    stamp = _now()
    connection.execute(
        """
        CREATE TABLE workspaces (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE COLLATE NOCASE,
            description TEXT NOT NULL DEFAULT '',
            storage TEXT NOT NULL UNIQUE,
            is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            created_by INTEGER
        )
        """
    )
    connection.execute(
        "INSERT INTO workspaces (id, name, description, storage, created_at, updated_at) "
        "VALUES (1, 'Default workspace', 'Existing records from before workspaces were introduced.', 'main', ?, ?)",
        (stamp, stamp),
    )
    connection.execute(
        """
        CREATE TABLE workspace_members (
            workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            role TEXT NOT NULL CHECK (role IN ('Manager', 'QA Tester', 'Viewer')),
            added_at TEXT NOT NULL,
            added_by INTEGER,
            PRIMARY KEY (workspace_id, user_id)
        )
        """
    )
    connection.execute("CREATE INDEX idx_workspace_members_user ON workspace_members(user_id)")
    connection.execute(
        """
        INSERT INTO workspace_members (workspace_id, user_id, role, added_at)
        SELECT 1, id, CASE role WHEN 'Admin' THEN 'Manager' ELSE role END, ? FROM users
        """,
        (stamp,),
    )
    # Rebuild users with account roles Admin/Member (SQLite cannot alter a CHECK constraint).
    connection.execute(
        """
        CREATE TABLE users_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('Admin', 'Member')),
            password_hash TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
            must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            password_changed_at TEXT NOT NULL,
            last_login_at TEXT,
            last_workspace_id INTEGER
        )
        """
    )
    connection.execute(
        """
        INSERT INTO users_v2 (id, email, display_name, role, password_hash, is_active,
                              must_change_password, created_at, updated_at, password_changed_at,
                              last_login_at, last_workspace_id)
        SELECT id, email, display_name, CASE role WHEN 'Admin' THEN 'Admin' ELSE 'Member' END,
               password_hash, is_active, must_change_password, created_at, updated_at,
               password_changed_at, last_login_at, 1
        FROM users
        """
    )
    connection.execute("DROP TABLE users")
    connection.execute("ALTER TABLE users_v2 RENAME TO users")
    # Sessions remember the selected workspace. Role meanings changed, so everyone signs in again.
    connection.execute("ALTER TABLE sessions ADD COLUMN workspace_id INTEGER")
    connection.execute("DELETE FROM sessions")


MIGRATIONS = [
    (1, "authentication tables", _v1_authentication),
    (2, "workspaces, memberships and account roles", _v2_workspaces),
]
LATEST_VERSION = MIGRATIONS[-1][0]


# ---- runner -----------------------------------------------------------------------------------

def _table_names(connection: sqlite3.Connection) -> set[str]:
    return {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def applied_versions(connection: sqlite3.Connection) -> list[int]:
    connection.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations ("
        "version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)"
    )
    versions = [row[0] for row in connection.execute("SELECT version FROM schema_migrations ORDER BY version")]
    if not versions and "users" in _table_names(connection):
        # A Phase 1 database created before migrations were tracked: its schema is version 1.
        connection.execute("INSERT INTO schema_migrations VALUES (1, ?, ?)", (MIGRATIONS[0][1], _now()))
        connection.commit()
        versions = [1]
    return versions


def _recorded_versions(connection: sqlite3.Connection) -> list[int]:
    """Versions already applied, without writing anything (used before the backup is taken)."""
    tables = _table_names(connection)
    if "schema_migrations" in tables:
        versions = [row[0] for row in connection.execute("SELECT version FROM schema_migrations ORDER BY version")]
        if versions:
            return versions
    return [1] if "users" in tables else []


def backup_database(path: Path | None = None, *, label: str = "manual") -> Path:
    """Consistent copy via SQLite's online backup API; returns the backup path."""
    source_path = Path(path or control_database_path())
    target = source_path.parent / "backups" / f"{source_path.stem}.{label}-{_stamp()}{source_path.suffix or '.db'}"
    target.parent.mkdir(parents=True, exist_ok=True)
    source = sqlite3.connect(source_path)
    destination = sqlite3.connect(target)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    return target


def migrate(path: Path | None = None) -> dict[str, object]:
    """Apply pending migrations (backing up first when the database already has data)."""
    target = path or control_database_path()
    if not isinstance(target, (str, Path)):  # PostgreSQL
        from backend.app import pg_schema

        return pg_schema.migrate(target)
    database = Path(target)
    database.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(database, timeout=30, isolation_level=None)
    try:
        had_data = bool(_table_names(connection) - {"sqlite_sequence"})
        # Read-only until the backup exists, so the backup is the database exactly as it was.
        pending = [m for m in MIGRATIONS if m[0] not in _recorded_versions(connection)]
        backup = None
        if pending and had_data:
            connection.close()
            backup = backup_database(database, label=f"before-v{pending[0][0]}")
            connection = sqlite3.connect(database, timeout=30, isolation_level=None)
        if pending:
            applied_versions(connection)  # creates the tracking table and records a Phase 1 baseline
        for version, name, step in pending:
            connection.execute("PRAGMA foreign_keys = OFF")
            connection.execute("BEGIN IMMEDIATE")
            try:
                if version in applied_versions(connection):  # another process got here first
                    connection.execute("ROLLBACK")
                    continue
                step(connection)
                connection.execute("INSERT INTO schema_migrations VALUES (?, ?, ?)", (version, name, _now()))
                problems = connection.execute("PRAGMA foreign_key_check").fetchall()
                if problems:
                    raise RuntimeError(f"Migration {version} left {len(problems)} foreign-key problems.")
                connection.execute("COMMIT")
            except Exception:
                connection.execute("ROLLBACK")
                raise
            finally:
                connection.execute("PRAGMA foreign_keys = ON")
        return {"applied": [m[0] for m in pending], "backup": str(backup) if backup else None,
                "version": max(applied_versions(connection), default=0)}
    finally:
        connection.close()


def restore_backup(backup: Path, path: Path | None = None) -> Path:
    """Replace the database with a backup. The current file is backed up first. Stop the API first."""
    database = Path(path or control_database_path())
    backup = Path(backup)
    if not backup.is_file():
        raise FileNotFoundError(f"Backup not found: {backup}")
    check = sqlite3.connect(backup)
    try:
        if check.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise RuntimeError("The backup failed SQLite's integrity check; nothing was changed.")
    finally:
        check.close()
    safety = backup_database(database, label="pre-restore") if database.exists() else None
    shutil.copyfile(backup, database)
    return safety
