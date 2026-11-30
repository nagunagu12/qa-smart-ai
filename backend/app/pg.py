"""PostgreSQL support.

The stores were written for SQLite. Rather than fork every query, this module gives them a
connection that behaves like ``sqlite3.Connection`` (same transaction rules, rows readable by
name or position, ``lastrowid``, ``sqlite3.IntegrityError`` on constraint violations) and
translates the few SQLite-specific constructs the stores use into PostgreSQL.

Isolation: account data lives in the ``public`` schema. Each workspace's QA data lives in its own
schema (``ws_default`` for the Default workspace, ``ws_<id>_<random>`` for the others). A
connection's ``search_path`` is set to exactly one schema, so a workspace connection cannot see
account tables or any other workspace's tables.
"""
from __future__ import annotations

import hashlib
import os
import re
import sqlite3
import threading
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Iterable
from urllib.parse import urlsplit, urlunsplit

import psycopg
from psycopg import errors as pg_errors
from psycopg.types.numeric import FloatLoader
from psycopg_pool import ConnectionPool, PoolTimeout

CONTROL_SCHEMA = "public"
DEFAULT_WORKSPACE_SCHEMA = "ws_default"

_STORAGE_PATTERN = re.compile(r"ws-(\d+)(?:-([0-9a-f]{16}))?\.sqlite3")


def redact_url(url: str) -> str:
    """The URL without its password, safe for logs, keys and messages."""
    parts = urlsplit(url)
    host = parts.hostname or ""
    if parts.port:
        host = f"{host}:{parts.port}"
    user = f"{parts.username}@" if parts.username else ""
    return urlunsplit((parts.scheme, f"{user}{host}", parts.path, "", ""))


@dataclass(frozen=True)
class PgTarget:
    """A schema in a PostgreSQL database: where one workspace's (or the account) data lives."""

    url: str
    schema: str

    def __str__(self) -> str:
        return f"{redact_url(self.url)}#{self.schema}"

    def resolve(self) -> "PgTarget":  # Path-compatible for cache keys
        return self

    def exists(self) -> bool:
        with psycopg.connect(self.url, autocommit=True) as connection:
            row = connection.execute(
                "SELECT 1 FROM information_schema.schemata WHERE schema_name = %s", (self.schema,)
            ).fetchone()
        return row is not None


def schema_for_storage(storage: str) -> str:
    if storage == "main":
        return DEFAULT_WORKSPACE_SCHEMA
    match = _STORAGE_PATTERN.fullmatch(storage or "")
    if not match:
        raise ValueError("Invalid workspace storage name.")
    workspace_id, suffix = match.groups()
    return f"ws_{workspace_id}_{suffix}" if suffix else f"ws_{workspace_id}"


# ---- rows --------------------------------------------------------------------------------------

class Row(tuple):
    """Like sqlite3.Row: index by position or (case-insensitive) column name; supports keys()."""

    _names: tuple[str, ...]
    _index: dict[str, int]

    def __new__(cls, values: Iterable[Any], names: tuple[str, ...], index: dict[str, int]):
        row = super().__new__(cls, values)
        row._names = names
        row._index = index
        return row

    def __getitem__(self, key):  # type: ignore[override]
        # Hot path (reports read tens of thousands of fields): exact name first, no lower().
        if key.__class__ is str:
            index = self._index.get(key)
            if index is None:
                index = self._index[key.lower()]
            return tuple.__getitem__(self, index)
        return tuple.__getitem__(self, key)

    def keys(self) -> list[str]:
        return list(self._names)


def _row_factory(cursor):
    if cursor.description is None:
        return lambda values: values
    names = tuple(column.name for column in cursor.description)
    index: dict[str, int] = {}
    for position, name in enumerate(names):
        index.setdefault(name, position)  # like sqlite3.Row: the first column of a name wins
        index.setdefault(name.lower(), position)  # ... and names match case-insensitively
    return lambda values: Row(values, names, index)


# ---- SQL translation ---------------------------------------------------------------------------

# Tables whose integer key is generated: an INSERT returns it so ``cursor.lastrowid`` works.
IDENTITY_COLUMNS = {
    "users": "id", "workspaces": "id", "auth_events": "id", "login_attempts": "id",
    "test_executions": "execution_id", "bug_retests": "retest_id",
    "bug_status_history": "event_id", "bug_execution_links": "link_id",
}
_INSERT_TABLE = re.compile(r"^\s*INSERT\s+INTO\s+\"?(\w+)\"?", re.IGNORECASE)
_OPERAND = r"((?:[\w.]+\([^()]*\))|[\w.]+)"  # a column, or a function call without nested parentheses
_JSON_EXTRACT = re.compile(r"json_extract\(\s*([\w.]+)\s*,\s*'\$\.(\w+)'\s*\)", re.IGNORECASE)
_LIKE_NOCASE = re.compile(rf"{_OPERAND}\s+LIKE\s+\?(\s+ESCAPE\s+'\\')?\s+COLLATE\s+NOCASE", re.IGNORECASE)
_EQ_NOCASE = re.compile(rf"{_OPERAND}\s*=\s*\?\s+COLLATE\s+NOCASE", re.IGNORECASE)
_ORDER_NOCASE = re.compile(rf"{_OPERAND}\s+COLLATE\s+NOCASE", re.IGNORECASE)
_PLAIN_LIKE = re.compile(r"(?<![\w])LIKE(?![\w])", re.IGNORECASE)
_SQLITE_TIMESTAMP = "to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')"


def _bind_parameters(sql: str) -> str:
    """'?' -> '%s' outside string literals; literal '%' doubled (psycopg placeholder syntax)."""
    out: list[str] = []
    in_string = False
    for char in sql:
        if char == "'":
            in_string = not in_string
            out.append(char)
        elif char == "%":
            out.append("%%")
        elif char == "?" and not in_string:
            out.append("%s")
        else:
            out.append(char)
    return "".join(out)


@lru_cache(maxsize=2048)
def translate(sql: str) -> tuple[str, str | None]:
    """SQLite SQL used by the stores -> PostgreSQL. Returns (sql, identity column to return)."""
    text = _JSON_EXTRACT.sub(r"jsonb_extract_path_text(\1::jsonb,'\2')", sql)
    # SQLite's LIKE is case-insensitive for ASCII; PostgreSQL's is not.
    text = _LIKE_NOCASE.sub(lambda m: f"{m.group(1)} ILIKE ?{m.group(2) or ''}", text)
    text = _PLAIN_LIKE.sub("ILIKE", text)
    text = text.replace("IILIKE", "ILIKE")
    text = _EQ_NOCASE.sub(r"lower(\1) = lower(?)", text)
    text = _ORDER_NOCASE.sub(r"lower(\1)", text)
    # SQLite's null-safe comparisons with a bound value.
    text = re.sub(r"\bIS\s+NOT\s+\?", "IS DISTINCT FROM ?", text, flags=re.IGNORECASE)
    text = re.sub(r"\bIS\s+\?", "IS NOT DISTINCT FROM ?", text, flags=re.IGNORECASE)
    text = re.sub(r"\bCURRENT_TIMESTAMP\b", _SQLITE_TIMESTAMP, text)
    text = re.sub(r"\bAS\s+REAL\b", "AS DOUBLE PRECISION", text, flags=re.IGNORECASE)
    returning = None
    match = _INSERT_TABLE.match(text)
    if match and "RETURNING" not in text.upper():
        returning = IDENTITY_COLUMNS.get(match.group(1).lower())
        if returning:
            text = f"{text.rstrip().rstrip(';')} RETURNING {returning}"
    return _bind_parameters(text), returning


# ---- connections -------------------------------------------------------------------------------

_pools: dict[str, ConnectionPool] = {}
_pools_lock = threading.Lock()
_ready_schemas: set[tuple[str, str]] = set()
_ready_lock = threading.Lock()
_WRITE_PREFIXES = ("INSERT", "UPDATE", "DELETE", "REPLACE")


def _configure(connection: psycopg.Connection) -> None:
    connection.adapters.register_loader("numeric", FloatLoader)  # SQLite returns REAL, not Decimal
    connection.row_factory = _row_factory


def _pool(url: str) -> ConnectionPool:
    pool = _pools.get(url)
    if pool is not None:
        return pool
    with _pools_lock:
        pool = _pools.get(url)
        if pool is None:
            max_size = int(os.environ.get("QA_SMART_AI_PG_POOL_MAX", "20"))
            pool = ConnectionPool(
                url,
                # A warm minimum: the pool grows one connection at a time, so starting from one
                # made the first burst of requests wait (measured ~1.5 s at 10 users).
                min_size=min(max_size, int(os.environ.get("QA_SMART_AI_PG_POOL_MIN", "10"))),
                max_size=max_size,
                kwargs={"autocommit": True},
                configure=_configure,
                timeout=float(os.environ.get("QA_SMART_AI_PG_POOL_TIMEOUT", "15")),
                open=True,
                name="qa-smart-ai",
            )
            try:
                pool.wait(timeout=10.0)  # the warm connections are open before first use
            except PoolTimeout:
                pass  # still usable; connections keep opening in the background
            _pools[url] = pool
    return pool


def close_pools() -> None:
    """Close every pool (tests and shutdown)."""
    with _pools_lock:
        for pool in _pools.values():
            pool.close()
        _pools.clear()
    with _ready_lock:
        _ready_schemas.clear()


def _lock_key(name: str) -> int:
    return int.from_bytes(hashlib.sha256(name.encode()).digest()[:8], "big", signed=True)


class Cursor:
    def __init__(self, cursor: psycopg.Cursor | None, lastrowid: int | None = None):
        self._cursor = cursor
        self.lastrowid = lastrowid

    @property
    def rowcount(self) -> int:
        return self._cursor.rowcount if self._cursor is not None else -1

    def fetchone(self):
        if self._cursor is None or self._cursor.description is None:
            return None
        return self._cursor.fetchone()

    def fetchall(self) -> list:
        if self._cursor is None or self._cursor.description is None:
            return []
        return self._cursor.fetchall()

    def __iter__(self):
        return iter(self.fetchall())


def _sqlite_values(parameters: Iterable[Any]) -> list[Any]:
    """Bind values as sqlite3 does: booleans are stored as 0/1 integers."""
    return [int(value) if isinstance(value, bool) else value for value in parameters]


def _raise_translated(error: Exception):
    if isinstance(error, pg_errors.IntegrityError):
        message = getattr(getattr(error, "diag", None), "message_primary", None) or str(error)
        raise sqlite3.IntegrityError(message) from error
    if isinstance(error, (psycopg.OperationalError, PoolTimeout)):
        raise sqlite3.OperationalError(str(error).splitlines()[0]) from error
    raise error


class Connection:
    """A pooled PostgreSQL connection that follows sqlite3.Connection's transaction rules."""

    def __init__(self, pool: Any, raw: psycopg.Connection, target: PgTarget):
        self._pool = pool
        self._raw = raw
        self.target = target
        self.in_transaction = False
        self.row_factory = None  # accepted for compatibility; rows always behave like sqlite3.Row

    # transactions ------------------------------------------------------------------------------
    def _begin(self, *, exclusive: bool) -> None:
        if not self.in_transaction:
            self._raw.execute("BEGIN")
            self.in_transaction = True
        if exclusive:
            # SQLite's BEGIN IMMEDIATE serialises writers; do the same per schema.
            self._raw.execute("SELECT pg_advisory_xact_lock(%s)", (_lock_key(f"write:{self.target.schema}"),))

    def commit(self) -> None:
        if self.in_transaction:
            self._raw.execute("COMMIT")
            self.in_transaction = False

    def rollback(self) -> None:
        if self.in_transaction:
            self._raw.execute("ROLLBACK")
            self.in_transaction = False

    def __enter__(self) -> "Connection":
        return self

    def __exit__(self, exc_type, exc, traceback) -> bool:
        if exc_type is None:
            self.commit()
        else:
            self.rollback()
        return False

    # statements -------------------------------------------------------------------------------
    def execute(self, sql: str, parameters: Iterable[Any] = ()) -> Cursor:
        if self._raw is None:
            raise sqlite3.ProgrammingError("Cannot operate on a closed database.")
        statement = sql.strip().upper()
        if statement.startswith("PRAGMA"):
            return Cursor(None)  # SQLite-only tuning; PostgreSQL always enforces foreign keys
        if statement in {"BEGIN", "BEGIN DEFERRED", "BEGIN IMMEDIATE", "BEGIN EXCLUSIVE"}:
            self._begin(exclusive=statement != "BEGIN" and statement != "BEGIN DEFERRED")
            return Cursor(None)
        if statement in {"COMMIT", "END"}:
            self.commit()
            return Cursor(None)
        if statement == "ROLLBACK":
            self.rollback()
            return Cursor(None)
        if statement.startswith(_WRITE_PREFIXES):
            self._begin(exclusive=False)
        query, returning = translate(sql)
        cursor = self._raw.cursor()
        try:
            cursor.execute(query, _sqlite_values(parameters))
        except Exception as error:  # noqa: BLE001 - translated below
            if self.in_transaction:
                # Leave the transaction usable for the caller's rollback, as SQLite does.
                pass
            _raise_translated(error)
        lastrowid = None
        if returning:
            row = cursor.fetchone()
            lastrowid = row[0] if row else None
        return Cursor(cursor, lastrowid)

    def executemany(self, sql: str, sequence: Iterable[Iterable[Any]]) -> Cursor:
        statement = sql.strip().upper()
        if statement.startswith(_WRITE_PREFIXES):
            self._begin(exclusive=False)
        query, returning = translate(sql)
        if returning:
            query = query[: query.rfind(" RETURNING ")]
        cursor = self._raw.cursor()
        try:
            cursor.executemany(query, [_sqlite_values(row) for row in sequence])
        except Exception as error:  # noqa: BLE001
            _raise_translated(error)
        return Cursor(cursor)

    def close(self) -> None:
        if self._raw is None:
            return
        raw, self._raw = self._raw, None
        try:
            if self.in_transaction:
                raw.execute("ROLLBACK")
        finally:
            self.in_transaction = False
            self._pool.putconn(raw)


class _Overflow:
    """Stands in for the pool when it is exhausted: the extra connection is closed on release."""

    @staticmethod
    def putconn(raw: psycopg.Connection) -> None:
        raw.close()


def connect(target: PgTarget) -> Connection:
    pool = _pool(target.url)
    try:
        # Some store operations read through a second connection while holding the first. If every
        # pooled connection is held that way, waiting would deadlock, so after a short wait an extra,
        # unpooled connection is opened instead (closed again when released).
        raw = pool.getconn(timeout=float(os.environ.get("QA_SMART_AI_PG_POOL_WAIT", "0.25")))
        owner: Any = pool
    except PoolTimeout:
        try:
            raw = psycopg.connect(target.url, autocommit=True)
        except psycopg.OperationalError as error:
            raise sqlite3.OperationalError("The database is busy; please retry.") from error
        _configure(raw)
        owner = _Overflow
    pool = owner
    try:
        if raw.info.transaction_status != psycopg.pq.TransactionStatus.IDLE:
            raw.execute("ROLLBACK")
        if target.schema != CONTROL_SCHEMA:
            _ensure_workspace_schema(raw, target)
        raw.execute(f'SET search_path TO "{target.schema}"')
    except Exception:
        pool.putconn(raw)
        raise
    return Connection(pool, raw, target)


# ---- schemas -----------------------------------------------------------------------------------

def _ensure_workspace_schema(raw: psycopg.Connection, target: PgTarget) -> None:
    key = (target.url, target.schema)
    if key in _ready_schemas:
        return
    from backend.app import pg_schema

    with _ready_lock:
        if key in _ready_schemas:
            return
        with raw.transaction():
            raw.execute("SELECT pg_advisory_xact_lock(%s)", (_lock_key("ddl"),))
            pg_schema.create_workspace_schema(raw, target.schema)
        _ready_schemas.add(key)


def forget_schema(target: PgTarget) -> None:
    with _ready_lock:
        _ready_schemas.discard((target.url, target.schema))


def ddl_lock(raw: psycopg.Connection) -> None:
    raw.execute("SELECT pg_advisory_xact_lock(%s)", (_lock_key("ddl"),))
