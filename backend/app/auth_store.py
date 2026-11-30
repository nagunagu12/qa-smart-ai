"""Persistence for accounts, sessions, sign-in attempts, audit events, workspaces and members.

Everything here lives in the control (main) database. Schema changes are versioned in
``migrations.py``; existing QA tables and records are never modified.
"""
import hashlib
import secrets
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from backend.app import migrations
from backend.app.database import control_connection_scope as connection_scope
from backend.app.database import control_database_path as resolve_database_path
from backend.app.database import workspace_database_path


_USER_COLUMNS = (
    "id, email, display_name, role, is_active, must_change_password, created_at, last_login_at, "
    "last_workspace_id"
)
_initialized: set[str] = set()
_lock = threading.Lock()

# Short-lived cache of validated sessions, so most requests skip a database read.
# Every change that affects a session (sign-out, password change/reset, role change,
# deactivation) clears the affected entries immediately in this process. Another API
# process could keep honouring a revoked session for at most SESSION_CACHE_SECONDS.
SESSION_CACHE_SECONDS = 5.0
_session_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_session_cache_lock = threading.Lock()


def _cache_key(token_hash: str) -> str:
    return f"{resolve_database_path()}|{token_hash}"


def _forget_sessions(*, token_hash: str | None = None, user_id: int | None = None) -> None:
    with _session_cache_lock:
        for key, (_expires, session) in list(_session_cache.items()):
            if (token_hash is not None and key.endswith(f"|{token_hash}")) or (
                user_id is not None and session.get("id") == user_id
            ):
                _session_cache.pop(key, None)


def clear_session_cache() -> None:
    with _session_cache_lock:
        _session_cache.clear()


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(moment: datetime) -> str:
    return moment.isoformat()


def parse(value: str) -> datetime:
    return datetime.fromisoformat(value)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def ensure_schema() -> None:
    key = str(resolve_database_path().resolve())
    if key in _initialized:
        return
    with _lock:
        if key in _initialized:
            return
        migrations.migrate(resolve_database_path())
        _initialized.add(key)


def _public(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    user = dict(row)
    user["is_active"] = bool(user["is_active"])
    user["must_change_password"] = bool(user["must_change_password"])
    return user


# ---- users -------------------------------------------------------------------------------

def count_active_admins(connection: sqlite3.Connection) -> int:
    return connection.execute(
        "SELECT COUNT(*) FROM users WHERE role = 'Admin' AND is_active = 1"
    ).fetchone()[0]


def find_user_for_login(email: str) -> dict[str, Any] | None:
    ensure_schema()
    with connection_scope() as connection:
        row = connection.execute(
            f"SELECT {_USER_COLUMNS}, password_hash FROM users WHERE email = ?", (email,)
        ).fetchone()
    return dict(row) if row else None


def get_user(user_id: int) -> dict[str, Any] | None:
    ensure_schema()
    with connection_scope() as connection:
        row = connection.execute(
            f"SELECT {_USER_COLUMNS} FROM users WHERE id = ?", (user_id,)
        ).fetchone()
    return _public(row)


def list_users() -> list[dict[str, Any]]:
    ensure_schema()
    with connection_scope() as connection:
        rows = connection.execute(
            f"SELECT {_USER_COLUMNS} FROM users ORDER BY role, display_name COLLATE NOCASE, email"
        ).fetchall()
    return [_public(row) for row in rows]


def create_user(
    *, email: str, display_name: str, role: str, password_hash: str, must_change_password: bool
) -> dict[str, Any]:
    ensure_schema()
    stamp = iso(now())
    with connection_scope() as connection:
        cursor = connection.execute(
            """
            INSERT INTO users (email, display_name, role, password_hash, is_active,
                               must_change_password, created_at, updated_at, password_changed_at)
            VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
            """,
            (email, display_name, role, password_hash, int(must_change_password), stamp, stamp, stamp),
        )
        user_id = cursor.lastrowid
    return get_user(user_id)


def update_user(user_id: int, changes: dict[str, Any]) -> dict[str, Any] | None:
    """Apply changes; refuses to remove the last active Admin. Returns the updated user."""
    ensure_schema()
    _forget_sessions(user_id=user_id)
    allowed = {"display_name", "role", "is_active"}
    fields = {key: value for key, value in changes.items() if key in allowed and value is not None}
    with connection_scope() as connection:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute("SELECT role, is_active FROM users WHERE id = ?", (user_id,)).fetchone()
        if current is None:
            return None
        losing_admin = current["role"] == "Admin" and current["is_active"] and (
            fields.get("role", "Admin") != "Admin" or fields.get("is_active", True) is False
        )
        if losing_admin and count_active_admins(connection) <= 1:
            raise ValueError("At least one active Admin account is required.")
        if fields:
            assignments = ", ".join(f"{column} = ?" for column in fields)
            values = [int(v) if isinstance(v, bool) else v for v in fields.values()]
            connection.execute(
                f"UPDATE users SET {assignments}, updated_at = ? WHERE id = ?",
                (*values, iso(now()), user_id),
            )
    return get_user(user_id)


def set_password(user_id: int, password_hash: str, *, must_change_password: bool) -> None:
    _forget_sessions(user_id=user_id)
    ensure_schema()
    stamp = iso(now())
    with connection_scope() as connection:
        connection.execute(
            """
            UPDATE users SET password_hash = ?, must_change_password = ?,
                   password_changed_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (password_hash, int(must_change_password), stamp, stamp, user_id),
        )


def get_password_hash(user_id: int) -> str | None:
    ensure_schema()
    with connection_scope() as connection:
        row = connection.execute("SELECT password_hash FROM users WHERE id = ?", (user_id,)).fetchone()
    return row["password_hash"] if row else None


def record_login(user_id: int) -> None:
    with connection_scope() as connection:
        connection.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (iso(now()), user_id))


# ---- sessions ----------------------------------------------------------------------------

def create_session(
    *, token: str, user_id: int, csrf_token: str, ip_address: str, user_agent: str,
    workspace_id: int | None = None,
) -> None:
    ensure_schema()
    stamp = iso(now())
    with connection_scope() as connection:
        connection.execute(
            """
            INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, last_seen_at,
                                  ip_address, user_agent, workspace_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (hash_token(token), user_id, csrf_token, stamp, stamp, ip_address[:64], user_agent[:256],
             workspace_id),
        )


def get_session(token: str) -> dict[str, Any] | None:
    return get_session_by_hash(hash_token(token))


def get_session_by_hash(token_hash: str) -> dict[str, Any] | None:
    key = _cache_key(token_hash)
    cached = _session_cache.get(key)
    if cached and cached[0] > time.monotonic():
        return dict(cached[1])
    ensure_schema()
    with connection_scope() as connection:
        row = connection.execute(
            f"""
            SELECT sessions.token_hash, sessions.csrf_token, sessions.created_at,
                   sessions.last_seen_at, sessions.workspace_id AS session_workspace_id, {", ".join("users." + c.strip() for c in _USER_COLUMNS.split(","))}
                   , w.name AS workspace_name, w.storage AS workspace_storage,
                   w.is_archived AS workspace_archived, m.role AS workspace_role
            FROM sessions JOIN users ON users.id = sessions.user_id
            LEFT JOIN workspaces w ON w.id = sessions.workspace_id
            LEFT JOIN workspace_members m ON m.workspace_id = sessions.workspace_id AND m.user_id = users.id
            WHERE sessions.token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
    if row is None:
        return None
    session = dict(row)
    with _session_cache_lock:
        _session_cache[key] = (time.monotonic() + SESSION_CACHE_SECONDS, session)
    return dict(session)


def touch_session(token_hash: str) -> None:
    _forget_sessions(token_hash=token_hash)
    with connection_scope() as connection:
        connection.execute(
            "UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?", (iso(now()), token_hash)
        )


def delete_session(token_hash: str) -> None:
    _forget_sessions(token_hash=token_hash)
    ensure_schema()
    with connection_scope() as connection:
        connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))


def revoke_user_sessions(user_id: int, *, keep_token_hash: str | None = None) -> int:
    _forget_sessions(user_id=user_id)
    ensure_schema()
    with connection_scope() as connection:
        cursor = connection.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?",
            (user_id, keep_token_hash),
        )
        return cursor.rowcount


def purge_expired(idle: timedelta, lifetime: timedelta) -> None:
    clear_session_cache()
    moment = now()
    with connection_scope() as connection:
        connection.execute(
            "DELETE FROM sessions WHERE last_seen_at < ? OR created_at < ?",
            (iso(moment - idle), iso(moment - lifetime)),
        )
        connection.execute(
            "DELETE FROM login_attempts WHERE created_at < ?", (iso(moment - timedelta(days=1)),)
        )


# ---- sign-in attempts and audit ------------------------------------------------------------

def recent_failures(*, email: str | None = None, ip_address: str | None = None, window: timedelta) -> int:
    ensure_schema()
    column, value = ("email", email) if email is not None else ("ip_address", ip_address)
    with connection_scope() as connection:
        return connection.execute(
            f"SELECT COUNT(*) FROM login_attempts WHERE {column} = ? AND succeeded = 0 AND created_at >= ?",
            (value, iso(now() - window)),
        ).fetchone()[0]


def record_attempt(*, email: str, ip_address: str, succeeded: bool) -> None:
    ensure_schema()
    with connection_scope() as connection:
        if succeeded:
            connection.execute("DELETE FROM login_attempts WHERE email = ? AND succeeded = 0", (email,))
        connection.execute(
            "INSERT INTO login_attempts (email, ip_address, succeeded, created_at) VALUES (?, ?, ?, ?)",
            (email, ip_address[:64], int(succeeded), iso(now())),
        )


def record_event(
    event: str, *, user_id: int | None = None, actor_user_id: int | None = None,
    email: str = "", ip_address: str = "", detail: str = ""
) -> None:
    ensure_schema()
    with connection_scope() as connection:
        connection.execute(
            """
            INSERT INTO auth_events (event, user_id, actor_user_id, email, ip_address, detail, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (event, user_id, actor_user_id, email, ip_address[:64], detail[:500], iso(now())),
        )


# ---- workspaces and membership -------------------------------------------------------------

WORKSPACE_ROLES = ("Manager", "QA Tester", "Viewer")
_WORKSPACE_COLUMNS = "id, name, description, storage, is_archived, created_at, updated_at"


def _workspace(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    workspace = dict(row)
    workspace["is_archived"] = bool(workspace["is_archived"])
    return workspace


def get_workspace(workspace_id: int) -> dict[str, Any] | None:
    ensure_schema()
    with connection_scope() as connection:
        row = connection.execute(f"SELECT {_WORKSPACE_COLUMNS} FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
    return _workspace(row)


def membership_role(workspace_id: int, user_id: int) -> str | None:
    ensure_schema()
    with connection_scope() as connection:
        row = connection.execute(
            "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?", (workspace_id, user_id)
        ).fetchone()
    return row["role"] if row else None


def accessible_workspaces(user_id: int, *, is_admin: bool) -> list[dict[str, Any]]:
    """Workspaces the user may open, with their role. Admins may open every workspace."""
    ensure_schema()
    with connection_scope() as connection:
        rows = connection.execute(
            f"""
            SELECT w.id, w.name, w.description, w.is_archived, m.role,
                   (SELECT COUNT(*) FROM workspace_members c WHERE c.workspace_id = w.id) AS member_count
            FROM workspaces w
            LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?
            WHERE (? = 1 OR m.user_id IS NOT NULL)
            ORDER BY w.is_archived, w.name COLLATE NOCASE
            """,
            (user_id, int(is_admin)),
        ).fetchall()
    result = []
    for row in rows:
        item = dict(row)
        item["is_archived"] = bool(item["is_archived"])
        result.append(item)
    return result


def create_workspace(name: str, description: str, *, created_by: int | None) -> dict[str, Any]:
    ensure_schema()
    stamp = iso(now())
    with connection_scope() as connection:
        cursor = connection.execute(
            "INSERT INTO workspaces (name, description, storage, created_at, updated_at, created_by) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (name, description, f"pending-{hash_token(name + stamp)[:12]}", stamp, stamp, created_by),
        )
        workspace_id = cursor.lastrowid
        connection.execute("UPDATE workspaces SET storage = ? WHERE id = ?",
                           (_new_storage_name(workspace_id), workspace_id))
    return get_workspace(workspace_id)


def _new_storage_name(workspace_id: int) -> str:
    """A file name no other workspace has used. IDs alone are not enough: after a database restore, or
    with several control databases in one folder, a new workspace could otherwise open an older
    workspace's file and see its records."""
    while True:
        storage = f"ws-{workspace_id}-{secrets.token_hex(8)}.sqlite3"
        if not workspace_database_path(storage).exists():
            return storage


def update_workspace(workspace_id: int, changes: dict[str, Any]) -> dict[str, Any] | None:
    ensure_schema()
    fields = {k: (int(v) if isinstance(v, bool) else v) for k, v in changes.items()
              if k in {"name", "description", "is_archived"} and v is not None}
    if workspace_id == 1 and fields.get("is_archived"):
        raise ValueError("The Default workspace cannot be archived.")
    if fields:
        assignments = ", ".join(f"{column} = ?" for column in fields)
        with connection_scope() as connection:
            connection.execute(f"UPDATE workspaces SET {assignments}, updated_at = ? WHERE id = ?",
                               (*fields.values(), iso(now()), workspace_id))
        if fields.get("is_archived"):
            clear_session_cache()
    return get_workspace(workspace_id)


def list_members(workspace_id: int) -> list[dict[str, Any]]:
    ensure_schema()
    with connection_scope() as connection:
        rows = connection.execute(
            """
            SELECT u.id AS user_id, u.email, u.display_name, u.role AS account_role, u.is_active,
                   m.role, m.added_at
            FROM workspace_members m JOIN users u ON u.id = m.user_id
            WHERE m.workspace_id = ?
            ORDER BY CASE m.role WHEN 'Manager' THEN 0 WHEN 'QA Tester' THEN 1 ELSE 2 END,
                     u.display_name COLLATE NOCASE
            """,
            (workspace_id,),
        ).fetchall()
    return [{**dict(row), "is_active": bool(row["is_active"])} for row in rows]


def _managers(connection: sqlite3.Connection, workspace_id: int) -> int:
    return connection.execute(
        "SELECT COUNT(*) FROM workspace_members WHERE workspace_id = ? AND role = 'Manager'", (workspace_id,)
    ).fetchone()[0]


def set_member(workspace_id: int, user_id: int, role: str, *, added_by: int | None) -> None:
    """Add a member or change their role; refuses to remove the workspace's last Manager."""
    ensure_schema()
    if role not in WORKSPACE_ROLES:
        raise ValueError("Unknown workspace role.")
    with connection_scope() as connection:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute(
            "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?", (workspace_id, user_id)
        ).fetchone()
        if current and current["role"] == "Manager" and role != "Manager" and _managers(connection, workspace_id) <= 1:
            raise ValueError("Each workspace needs at least one Manager.")
        connection.execute(
            """
            INSERT INTO workspace_members (workspace_id, user_id, role, added_at, added_by)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(workspace_id, user_id) DO UPDATE SET role = excluded.role
            """,
            (workspace_id, user_id, role, iso(now()), added_by),
        )
    _forget_sessions(user_id=user_id)


def remove_member(workspace_id: int, user_id: int) -> bool:
    ensure_schema()
    with connection_scope() as connection:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute(
            "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?", (workspace_id, user_id)
        ).fetchone()
        if current is None:
            return False
        if current["role"] == "Manager" and _managers(connection, workspace_id) <= 1:
            raise ValueError("Each workspace needs at least one Manager.")
        connection.execute("DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?", (workspace_id, user_id))
    _forget_sessions(user_id=user_id)
    return True


def select_session_workspace(token_hash: str, user_id: int, workspace_id: int) -> None:
    ensure_schema()
    with connection_scope() as connection:
        connection.execute("UPDATE sessions SET workspace_id = ? WHERE token_hash = ?", (workspace_id, token_hash))
        connection.execute("UPDATE users SET last_workspace_id = ? WHERE id = ?", (workspace_id, user_id))
    _forget_sessions(token_hash=token_hash)


def fallback_workspace(user_id: int, *, is_admin: bool, preferred: int | None) -> int | None:
    """Workspace to use when the session has none (or lost access): preferred, else first available."""
    options = [w for w in accessible_workspaces(user_id, is_admin=is_admin) if not w["is_archived"]]
    ids = [w["id"] for w in options]
    if preferred in ids:
        return preferred
    return ids[0] if ids else None
