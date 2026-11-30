import os
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path


DEFAULT_DATABASE_PATH = Path(__file__).resolve().parents[1] / "qa_smart_ai.db"
DATABASE_URL_ENV = "QA_SMART_AI_DATABASE_URL"


def database_url() -> str:
    """PostgreSQL URL when configured (QA_SMART_AI_DATABASE_URL); empty means SQLite.

    In production a URL without sslmode gets sslmode=require, so the connection is always encrypted.
    """
    url = os.environ.get(DATABASE_URL_ENV, "").strip()
    if url and os.environ.get("QA_SMART_AI_ENV", "").strip().lower() == "production" and "sslmode=" not in url:
        url += ("&" if "?" in url else "?") + "sslmode=require"
    return url


def is_postgres() -> bool:
    return database_url().startswith(("postgresql://", "postgres://"))


def database_engine() -> str:
    return "postgresql" if is_postgres() else "sqlite"

# Opening an existing SQLite file is comparatively expensive (several milliseconds on Windows),
# so each worker thread keeps a few idle connections per database file and reuses them.
_MAX_IDLE_PER_DATABASE = 4
_MAX_DATABASES_PER_THREAD = 4
_local = threading.local()


class _ReusableConnection(sqlite3.Connection):
    """A connection whose close() returns it to the current thread's idle pool.

    close() keeps the normal contract for callers: any uncommitted transaction is rolled back.
    """

    _pool_key: str | None = None

    def close(self) -> None:  # noqa: D401 - same contract as sqlite3.Connection.close
        if self.in_transaction:
            self.rollback()
        idle = _idle_connections().get(self._pool_key) if self._pool_key else None
        if idle is not None and len(idle) < _MAX_IDLE_PER_DATABASE and self not in idle:
            idle.append(self)
        else:
            super().close()


def _idle_connections() -> dict[str, list[_ReusableConnection]]:
    pools = getattr(_local, "pools", None)
    if pools is None:
        pools = {}
        _local.pools = pools
    return pools


class WorkspaceNotSelected(RuntimeError):
    """Raised when QA data is accessed during a request without a workspace (fail closed)."""


# Workspace isolation: each workspace's QA data lives in its own SQLite file. The Default
# workspace uses the main database file, which also holds accounts, sessions and workspaces
# (the "control" data). During a request the selected workspace's file is set here.
_REQUIRED = object()
_workspace_database: ContextVar[object] = ContextVar("workspace_database", default=None)


def control_database_path():
    """The main database file: accounts, sessions, workspaces, and the Default workspace's data.

    With PostgreSQL this is the ``public`` schema (the Default workspace has its own schema).
    """
    if is_postgres():
        from backend.app import pg

        return pg.PgTarget(database_url(), pg.CONTROL_SCHEMA)
    return Path(
        os.environ.get("QA_SMART_AI_DATABASE_PATH", str(DEFAULT_DATABASE_PATH))
    ).expanduser()


def workspace_database_path(storage: str):
    """Where a workspace's QA data lives ('main' = the main database file)."""
    if is_postgres():
        from backend.app import pg

        return pg.PgTarget(database_url(), pg.schema_for_storage(storage))
    if storage == "main":
        return control_database_path()
    if not storage or "/" in storage or "\\" in storage or storage.startswith("."):
        raise ValueError("Invalid workspace storage name.")
    return control_database_path().parent / "workspaces" / storage


def require_workspace_for_request():
    """Mark the current request as needing a workspace before any QA data access."""
    return _workspace_database.set(_REQUIRED)


def use_workspace_database(path: Path):
    return _workspace_database.set(path)


def reset_workspace_database(token) -> None:
    _workspace_database.reset(token)


def resolve_database_path():
    """Database for QA data: the request's workspace, or the Default workspace outside requests."""
    selected = _workspace_database.get()
    if selected is _REQUIRED:
        raise WorkspaceNotSelected("No workspace is selected for this request.")
    if selected is None:
        return workspace_database_path("main")
    return selected  # type: ignore[return-value]


def _open_connection(database_path: Path, key: str) -> _ReusableConnection:
    database_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(database_path, timeout=5, factory=_ReusableConnection)
    connection._pool_key = key
    connection.row_factory = sqlite3.Row
    return connection


def close_idle_connections() -> None:
    """Close this thread's idle SQLite connections (so files can be moved or deleted)."""
    pools = _idle_connections()
    for idle in pools.values():
        for connection in idle:
            sqlite3.Connection.close(connection)
    pools.clear()


def get_connection(database_path=None) -> sqlite3.Connection:
    database_path = database_path or resolve_database_path()
    if not isinstance(database_path, Path):
        from backend.app import pg

        return pg.connect(database_path)  # type: ignore[return-value]
    key = str(database_path)
    pools = _idle_connections()
    idle = pools.get(key)
    if idle is None:
        if len(pools) >= _MAX_DATABASES_PER_THREAD:
            # Forget the oldest database's idle connections (tests switch files often).
            oldest = next(iter(pools))
            for stale in pools.pop(oldest):
                sqlite3.Connection.close(stale)
        idle = pools[key] = []

    connection = idle.pop() if idle else _open_connection(database_path, key)
    connection.execute("PRAGMA foreign_keys = ON")
    journal_mode = os.environ.get("QA_SMART_AI_SQLITE_JOURNAL_MODE", "").strip().upper()
    if journal_mode in {"WAL", "DELETE"}:
        # Opt-in only. WAL lets readers and the writer proceed concurrently.
        connection.execute(f"PRAGMA journal_mode = {journal_mode}")
    return connection


@contextmanager
def connection_scope(database_path=None) -> Iterator[sqlite3.Connection]:
    """Commit on success, roll back on error, then close (returning the connection for reuse)."""
    connection = get_connection(database_path)
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def control_connection_scope():
    """Connection to the main (control) database: accounts, sessions, workspaces."""
    return connection_scope(control_database_path())
