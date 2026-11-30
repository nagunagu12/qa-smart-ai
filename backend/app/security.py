"""Password hashing, session cookies, CSRF protection, workspace selection and access control."""
import os
import secrets
from dataclasses import dataclass
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, status

from backend.app import auth_store
from backend.app.database import use_workspace_database, workspace_database_path
from backend.app.auth_schemas import PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, WRITE_ROLES


SESSION_COOKIE = "qa_session"
CSRF_HEADER = "X-CSRF-Token"
UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
# Paths a user who must change their password may still call.
PASSWORD_CHANGE_ALLOWED = frozenset({"/api/v1/auth/me", "/api/v1/auth/logout", "/api/v1/auth/change-password"})
_NO_WORKSPACE = HTTPException(status_code=403, detail="You do not have access to any workspace. Ask an administrator to add you to one.")
TOUCH_INTERVAL = timedelta(minutes=5)
FAILURE_WINDOW = timedelta(minutes=15)
MAX_FAILURES_PER_EMAIL = 5
MAX_FAILURES_PER_IP = 20

_hasher = PasswordHasher()  # Argon2id with the library's recommended parameters
_DUMMY_HASH = _hasher.hash("timing-equaliser-not-a-real-password")


# ---- configuration -------------------------------------------------------------------------

def _env_bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def cookie_secure() -> bool:
    return _env_bool("QA_SMART_AI_COOKIE_SECURE", False)


def cookie_samesite() -> str:
    value = os.environ.get("QA_SMART_AI_COOKIE_SAMESITE", "lax").strip().lower()
    if value not in {"lax", "strict", "none"}:
        raise RuntimeError("QA_SMART_AI_COOKIE_SAMESITE must be lax, strict, or none.")
    if value == "none" and not cookie_secure():
        raise RuntimeError("SameSite=None requires QA_SMART_AI_COOKIE_SECURE=true.")
    return value


def idle_timeout() -> timedelta:
    return timedelta(minutes=int(os.environ.get("QA_SMART_AI_SESSION_IDLE_MINUTES", "120")))


def session_lifetime() -> timedelta:
    return timedelta(hours=int(os.environ.get("QA_SMART_AI_SESSION_MAX_HOURS", "12")))


# ---- passwords -------------------------------------------------------------------------

def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """Constant-effort verification: an unknown user still costs one Argon2 verification."""
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_problems(password: str, *, email: str = "") -> list[str]:
    problems: list[str] = []
    if len(password) < PASSWORD_MIN_LENGTH:
        problems.append(f"Use at least {PASSWORD_MIN_LENGTH} characters.")
    if len(password) > PASSWORD_MAX_LENGTH:
        problems.append(f"Use at most {PASSWORD_MAX_LENGTH} characters.")
    if not password.strip():
        problems.append("The password cannot be blank.")
    local = email.partition("@")[0].lower()
    if len(local) >= 4 and local in password.lower():
        problems.append("The password must not contain your email name.")
    if len(set(password)) < 5:
        problems.append("Use a less repetitive password.")
    return problems


def require_valid_password(password: str, *, email: str = "") -> None:
    problems = password_problems(password, email=email)
    if problems:
        raise HTTPException(status_code=422, detail=" ".join(problems))


# ---- sessions ----------------------------------------------------------------------------

def new_token() -> str:
    return secrets.token_urlsafe(32)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else ""


@dataclass(frozen=True)
class Principal:
    user_id: int
    email: str
    display_name: str
    role: str  # account role: Admin or Member
    must_change_password: bool
    token_hash: str
    csrf_token: str
    workspace_id: int | None = None
    workspace_name: str = ""
    workspace_storage: str = ""
    workspace_role: str | None = None  # effective role in the selected workspace

    @property
    def is_admin(self) -> bool:
        return self.role == "Admin"

    @property
    def can_write(self) -> bool:
        return self.workspace_role in WRITE_ROLES

    @property
    def can_manage_workspace(self) -> bool:
        return self.workspace_role == "Manager"


_UNAUTHENTICATED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue."
)


def current_principal(request: Request) -> Principal:
    """Authenticate the request from its session cookie and enforce CSRF on unsafe methods."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise _UNAUTHENTICATED
    principal = principal_for_token(token)
    if request.method in UNSAFE_METHODS:
        supplied = request.headers.get(CSRF_HEADER, "")
        if not secrets.compare_digest(supplied, principal.csrf_token):
            raise HTTPException(status_code=403, detail="The request could not be verified. Refresh the page and try again.")
    if principal.must_change_password and request.url.path not in PASSWORD_CHANGE_ALLOWED:
        raise HTTPException(status_code=403, detail="Change your temporary password to continue.")
    return principal


def principal_for_token(token: str) -> Principal:
    """Validate a session token (existence, active account, expiry) and resolve its workspace."""
    session = auth_store.get_session(token)
    if session is None or not session["is_active"]:
        raise _UNAUTHENTICATED
    moment = auth_store.now()
    last_seen = auth_store.parse(session["last_seen_at"])
    if moment - last_seen > idle_timeout() or moment - auth_store.parse(session["created_at"]) > session_lifetime():
        auth_store.delete_session(session["token_hash"])
        raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
    if moment - last_seen > TOUCH_INTERVAL:
        auth_store.touch_session(session["token_hash"])  # throttled to avoid a write per request
    session = _with_valid_workspace(session)
    is_admin = session["role"] == "Admin"
    workspace_role = session.get("workspace_role") or ("Manager" if is_admin and session.get("workspace_storage") else None)
    return Principal(
        user_id=session["id"],
        email=session["email"],
        display_name=session["display_name"],
        role=session["role"],
        must_change_password=bool(session["must_change_password"]),
        token_hash=session["token_hash"],
        csrf_token=session["csrf_token"],
        workspace_id=session.get("session_workspace_id") if session.get("workspace_storage") else None,
        workspace_name=session.get("workspace_name") or "",
        workspace_storage=session.get("workspace_storage") or "",
        workspace_role=workspace_role,
    )


def _workspace_usable(session: dict) -> bool:
    if not session.get("session_workspace_id") or not session.get("workspace_storage"):
        return False
    if session.get("workspace_archived"):
        return False
    return session["role"] == "Admin" or session.get("workspace_role") is not None


def _with_valid_workspace(session: dict) -> dict:
    """Keep the session's workspace if still accessible; otherwise move to one that is."""
    if _workspace_usable(session):
        return session
    target = auth_store.fallback_workspace(
        session["id"], is_admin=session["role"] == "Admin", preferred=session.get("last_workspace_id"),
    )
    if target is None:
        return {**session, "session_workspace_id": None, "workspace_storage": None,
                "workspace_name": None, "workspace_role": None}
    auth_store.select_session_workspace(session["token_hash"], session["id"], target)
    refreshed = auth_store.get_session_by_hash(session["token_hash"])
    return refreshed if refreshed and _workspace_usable(refreshed) else {
        **session, "session_workspace_id": None, "workspace_storage": None, "workspace_role": None}


# ---- role-based access -------------------------------------------------------------------

_FORBIDDEN = HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your role does not allow this action.")


async def workspace_principal(principal: Principal = Depends(current_principal)) -> Principal:
    """Bind this request to the selected workspace's database (async so the binding reaches the
    endpoint's worker thread). Requests with no accessible workspace are refused."""
    if not principal.workspace_id or not principal.workspace_storage:
        raise _NO_WORKSPACE
    use_workspace_database(workspace_database_path(principal.workspace_storage))
    return principal


def qa_access(request: Request, principal: Principal = Depends(workspace_principal)) -> Principal:
    """QA modules: every workspace role may read; Manager and QA Tester may change data or run AI."""
    if request.method in UNSAFE_METHODS and not principal.can_write:
        raise _FORBIDDEN
    return principal


def settings_access(request: Request, principal: Principal = Depends(workspace_principal)) -> Principal:
    """Workspace settings: every workspace role may read; only its Manager (or an Admin) may change them."""
    if request.method in UNSAFE_METHODS and not principal.can_manage_workspace:
        raise _FORBIDDEN
    return principal


def admin_access(principal: Principal = Depends(current_principal)) -> Principal:
    if not principal.is_admin:
        raise _FORBIDDEN
    return principal
