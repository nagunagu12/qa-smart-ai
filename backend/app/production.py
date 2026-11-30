"""Production safeguards (Phase 4).

QA_SMART_AI_ENV=production turns on:
- a startup check that refuses to run with insecure settings (the deploy then fails its health
  check instead of serving traffic insecurely);
- HSTS and a strict Content-Security-Policy on API responses (other security headers are always on);
- PostgreSQL connections that must use TLS (sslmode=require is added when the URL has none).

Also here: the readiness check used by the hosting health check, and an optional one-time
bootstrap of the first Admin from environment variables (for hosts without a shell).
"""
from __future__ import annotations

import logging
import os
from urllib.parse import parse_qs, urlsplit

logger = logging.getLogger("qa_smart_ai")

SECURE_SSLMODES = {"require", "verify-ca", "verify-full"}


def is_production() -> bool:
    return os.environ.get("QA_SMART_AI_ENV", "").strip().lower() == "production"


def _flag(name: str, default: str) -> bool:
    return os.environ.get(name, default).strip().lower() in {"1", "true", "yes", "on"}


def sslmode_of(url: str) -> str | None:
    values = parse_qs(urlsplit(url).query).get("sslmode")
    return values[-1].lower() if values else None


def settings_problems() -> list[str]:
    """Every reason the current settings are unsafe for production (no secret values included)."""
    from backend.app.database import database_url, is_postgres
    from backend.app.main import parse_allowed_origins

    problems: list[str] = []
    if not is_postgres():
        problems.append("QA_SMART_AI_DATABASE_URL must point at PostgreSQL (SQLite is for local use).")
    else:
        mode = sslmode_of(database_url())
        if mode not in SECURE_SSLMODES:
            problems.append("The database connection must use TLS: sslmode must be require, verify-ca or verify-full.")
    if not _flag("QA_SMART_AI_COOKIE_SECURE", "false"):
        problems.append("QA_SMART_AI_COOKIE_SECURE must be true (cookies only over HTTPS).")
    if os.environ.get("QA_SMART_AI_COOKIE_SAMESITE", "lax").strip().lower() not in {"lax", "strict"}:
        problems.append("QA_SMART_AI_COOKIE_SAMESITE must be lax or strict (use the same-origin /api rewrite).")
    if _flag("QA_SMART_AI_API_DOCS", "true"):
        problems.append("QA_SMART_AI_API_DOCS must be false on an internet-facing deployment.")
    raw_origins = os.environ.get("QA_SMART_AI_ALLOWED_ORIGINS")
    try:
        origins = parse_allowed_origins(raw_origins) if raw_origins is not None else []
    except ValueError as error:
        problems.append(f"QA_SMART_AI_ALLOWED_ORIGINS is invalid: {error}")
        origins = []
    if not origins:
        problems.append("QA_SMART_AI_ALLOWED_ORIGINS must list the site's HTTPS origin(s).")
    elif any(not origin.startswith("https://") for origin in origins):
        problems.append("QA_SMART_AI_ALLOWED_ORIGINS may contain only HTTPS origins in production.")
    provider = os.environ.get("AI_PROVIDER", "mock").strip().lower()
    if provider not in {"", "mock"} and not os.environ.get("LLM_API_KEY", "").strip():
        problems.append("A real AI provider is configured without LLM_API_KEY.")
    email = os.environ.get("QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "").strip()
    password = os.environ.get("QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD", "")
    if bool(email) != bool(password):
        problems.append("Set both QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL and _PASSWORD, or neither.")
    elif email:
        from backend.app.security import password_problems

        issues = password_problems(password, email=email)
        if issues:
            problems.append("The bootstrap Admin password is too weak: " + " ".join(issues))
    return problems


def enforce_production_settings() -> None:
    if not is_production():
        return
    problems = settings_problems()
    if problems:
        raise RuntimeError("Refusing to start in production with unsafe settings:\n- " + "\n- ".join(problems))


# ---- security headers ------------------------------------------------------------------------

BASE_HEADERS = (
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=(), payment=()"),
    (b"cross-origin-opener-policy", b"same-origin"),
)
PRODUCTION_HEADERS = (
    (b"strict-transport-security", b"max-age=31536000; includeSubDomains"),
    # The API serves JSON and CSV only; nothing should ever render or frame it.
    (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"),
)


class SecurityHeadersMiddleware:
    """Adds security headers to every response; API data is never cached by browsers or proxies."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.inner(scope, receive, send)
            return
        extra = list(BASE_HEADERS) + (list(PRODUCTION_HEADERS) if is_production() else [])
        if scope.get("path", "").startswith("/api/"):
            extra.append((b"cache-control", b"no-store"))

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                existing = {name.lower() for name, _ in message.get("headers", [])}
                message["headers"] = list(message.get("headers", [])) + [
                    (name, value) for name, value in extra if name not in existing]
            await send(message)

        await self.inner(scope, receive, send_with_headers)


# ---- readiness and startup ---------------------------------------------------------------------

def readiness() -> tuple[bool, dict[str, str]]:
    """Database reachable and migrated. Details stay generic (nothing about hosts or users)."""
    from backend.app import auth_store, migrations
    from backend.app.database import control_connection_scope

    try:
        auth_store.ensure_schema()
        with control_connection_scope() as connection:
            versions = [row[0] for row in connection.execute("SELECT version FROM schema_migrations")]
    except Exception:  # noqa: BLE001 - any failure means not ready
        logger.exception("Readiness check failed")
        return False, {"status": "unavailable", "database": "unreachable"}
    if max(versions, default=0) < migrations.LATEST_VERSION:
        return False, {"status": "unavailable", "database": "migrations pending"}
    return True, {"status": "ready", "database": "ok"}


def bootstrap_first_admin() -> str:
    """Create the first Admin from environment variables when no account exists yet.

    Returns what happened ('created', 'skipped: accounts exist', 'not configured'). The Admin must
    change the password at first sign-in. Remove the variables after the first deploy.
    """
    from backend.app import auth_store
    from backend.app.security import hash_password, password_problems

    email = os.environ.get("QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    password = os.environ.get("QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD", "")
    if not email or not password:
        return "not configured"
    if password_problems(password, email=email):
        raise RuntimeError("The bootstrap Admin password does not meet the password policy.")
    auth_store.ensure_schema()
    if auth_store.list_users():
        logger.warning("Bootstrap Admin variables are set but accounts already exist; remove the variables.")
        return "skipped: accounts exist"
    name = os.environ.get("QA_SMART_AI_BOOTSTRAP_ADMIN_NAME", "").strip() or "Administrator"
    import sqlite3

    try:
        user = auth_store.create_user(email=email, display_name=name, role="Admin",
                                      password_hash=hash_password(password), must_change_password=True)
    except sqlite3.IntegrityError:  # another API process created it at the same moment
        return "skipped: accounts exist"
    auth_store.record_event("user_created", user_id=user["id"], email=email, detail="bootstrap Admin (environment)")
    logger.warning("Bootstrap Admin %s created; it must change its password at first sign-in. "
                   "Remove the QA_SMART_AI_BOOTSTRAP_ADMIN_* variables now.", email)
    return "created"


def startup_summary() -> str:
    from backend.app.database import control_database_path, database_engine
    from backend.app.version import APP_VERSION

    mode = "production" if is_production() else "development"
    return f"QA Smart AI API {APP_VERSION} starting in {mode} mode; database {database_engine()} at {control_database_path()}"
