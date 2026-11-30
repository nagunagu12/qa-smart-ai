"""Phase 4: production safeguards: settings validation, TLS to the database, security headers,
readiness, first-Admin bootstrap and secret-free logs."""
import pytest
from fastapi.testclient import TestClient

from backend.app import auth_store, production
from backend.app.database import database_url, is_postgres
from backend.app.main import app
from backend.app.security import SESSION_COOKIE

STRONG = "Synthetic-Bootstrap-Passphrase-42"
SECURE_ENV = {
    "QA_SMART_AI_ENV": "production",
    "QA_SMART_AI_COOKIE_SECURE": "true",
    "QA_SMART_AI_COOKIE_SAMESITE": "lax",
    "QA_SMART_AI_API_DOCS": "false",
    "QA_SMART_AI_ALLOWED_ORIGINS": "https://qa-smart-ai.example.test",
    "AI_PROVIDER": "mock",
}


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "prod.sqlite3"))
    for name in ("QA_SMART_AI_ENV", "QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD"):
        monkeypatch.delenv(name, raising=False)
    return tmp_path / "prod.sqlite3"


def _production(monkeypatch, **overrides):
    for key, value in {**SECURE_ENV, **overrides}.items():
        if value is None:
            monkeypatch.delenv(key, raising=False)
        else:
            monkeypatch.setenv(key, value)


# ---- settings validation ---------------------------------------------------------------------

def test_secure_production_settings_pass(db, monkeypatch):
    _production(monkeypatch, QA_SMART_AI_DATABASE_URL="postgresql://u:pw@db.internal:5432/qa?sslmode=require")
    assert production.settings_problems() == []


@pytest.mark.parametrize("override, fragment", [
    ({"QA_SMART_AI_DATABASE_URL": None}, "must point at PostgreSQL"),
    ({"QA_SMART_AI_DATABASE_URL": "postgresql://u:pw@db/qa?sslmode=disable"}, "must use TLS"),
    ({"QA_SMART_AI_DATABASE_URL": "postgresql://u:pw@db/qa?sslmode=prefer"}, "must use TLS"),
    ({"QA_SMART_AI_COOKIE_SECURE": "false"}, "COOKIE_SECURE must be true"),
    ({"QA_SMART_AI_COOKIE_SAMESITE": "none"}, "SAMESITE must be lax or strict"),
    ({"QA_SMART_AI_API_DOCS": "true"}, "API_DOCS must be false"),
    ({"QA_SMART_AI_ALLOWED_ORIGINS": None}, "must list the site's HTTPS origin"),
    ({"QA_SMART_AI_ALLOWED_ORIGINS": "http://localhost:5173"}, "only HTTPS origins"),
    ({"QA_SMART_AI_ALLOWED_ORIGINS": "https://*.example.test"}, "is invalid"),
    ({"AI_PROVIDER": "openai-compatible", "LLM_API_KEY": None}, "without LLM_API_KEY"),
    ({"QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL": "admin@example.test"}, "or neither"),
    ({"QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL": "admin@example.test", "QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD": "short"}, "too weak"),
])
def test_each_unsafe_production_setting_is_reported(db, monkeypatch, override, fragment):
    _production(monkeypatch, QA_SMART_AI_DATABASE_URL="postgresql://u:pw@db.internal:5432/qa?sslmode=require")
    _production(monkeypatch, **override)
    problems = production.settings_problems()
    assert any(fragment in problem for problem in problems), problems
    assert not any("pw@" in problem or "pw" == problem for problem in problems)  # no secret values


def test_the_api_refuses_to_start_in_production_with_unsafe_settings(db, monkeypatch):
    _production(monkeypatch, QA_SMART_AI_API_DOCS="true")  # and SQLite: two problems
    with pytest.raises(RuntimeError, match="Refusing to start in production"):
        with TestClient(app):
            pass


def test_development_mode_is_not_restricted(db, monkeypatch):
    monkeypatch.delenv("QA_SMART_AI_ENV", raising=False)
    production.enforce_production_settings()  # no exception
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200


def test_production_database_connections_default_to_tls(monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_ENV", "production")
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", "postgresql://u:pw@db.internal:5432/qa")
    assert database_url().endswith("?sslmode=require")
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", "postgresql://u:pw@db:5432/qa?application_name=x")
    assert database_url().endswith("&sslmode=require")
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", "postgresql://u:pw@db:5432/qa?sslmode=verify-full")
    assert database_url().endswith("sslmode=verify-full")  # an explicit stricter mode is kept
    monkeypatch.setenv("QA_SMART_AI_ENV", "development")
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", "postgresql://u:pw@localhost:5432/qa")
    assert "sslmode" not in database_url()


# ---- security headers --------------------------------------------------------------------------

def test_security_headers_on_every_response_and_no_caching_of_api_data(db):
    client = TestClient(app)
    health = client.get("/health")
    api = client.post("/api/v1/auth/login", json={"email": "x@example.test", "password": "Wrong-Password-99"})
    for response in (health, api):
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["referrer-policy"] == "no-referrer"
        assert "camera=()" in response.headers["permissions-policy"]
    assert api.headers["cache-control"] == "no-store"
    assert "strict-transport-security" not in health.headers  # development: plain HTTP on localhost


def test_production_adds_hsts_and_a_deny_all_content_security_policy(db, monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_ENV", "production")
    response = TestClient(app).get("/health")
    assert response.headers["strict-transport-security"] == "max-age=31536000; includeSubDomains"
    assert response.headers["content-security-policy"].startswith("default-src 'none'")


@pytest.mark.real_auth
def test_production_session_cookie_is_secure_httponly_and_samesite_lax(db, monkeypatch):
    from backend.app.security import hash_password

    monkeypatch.setenv("QA_SMART_AI_COOKIE_SECURE", "true")
    auth_store.create_user(email="cookie@example.test", display_name="Cookie", role="Admin",
                           password_hash=hash_password(STRONG), must_change_password=False)
    response = TestClient(app, base_url="https://testserver").post(
        "/api/v1/auth/login", json={"email": "cookie@example.test", "password": STRONG})
    header = response.headers["set-cookie"]
    assert header.startswith(f"{SESSION_COOKIE}=")
    for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/"):
        assert flag.lower() in header.lower(), header


# ---- readiness ---------------------------------------------------------------------------------

def test_readiness_reports_a_reachable_migrated_database(db):
    response = TestClient(app).get("/health/ready")
    assert response.status_code == 200 and response.json() == {"status": "ready", "database": "ok"}


@pytest.mark.sqlite_only
def test_readiness_fails_without_details_when_the_database_is_unreachable(db, monkeypatch, tmp_path):
    folder = tmp_path / "not-a-database"
    folder.mkdir()
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(folder))  # a directory cannot be opened
    response = TestClient(app).get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "database": "unreachable"}


@pytest.mark.postgres_only
def test_readiness_fails_without_details_when_postgresql_is_unreachable(db, monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", "postgresql://nobody:secret@127.0.0.1:1/none?connect_timeout=1")  # not-a-secret
    auth_store._initialized.clear()
    response = TestClient(app).get("/health/ready")
    assert response.status_code == 503 and "secret" not in response.text and "127.0.0.1" not in response.text


# ---- first Admin bootstrap ---------------------------------------------------------------------

def test_bootstrap_creates_the_first_admin_once_with_a_forced_password_change(db, monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "Owner@Example.test")
    monkeypatch.setenv("QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD", STRONG)
    assert production.bootstrap_first_admin() == "created"
    users = auth_store.list_users()
    assert [(u["email"], u["role"], u["must_change_password"]) for u in users] == [("owner@example.test", "Admin", True)]
    assert production.bootstrap_first_admin() == "skipped: accounts exist"
    assert len(auth_store.list_users()) == 1


def test_bootstrap_does_nothing_without_variables_or_when_accounts_exist(db, monkeypatch):
    assert production.bootstrap_first_admin() == "not configured"
    from backend.app.security import hash_password

    auth_store.create_user(email="existing@example.test", display_name="E", role="Admin",
                           password_hash=hash_password(STRONG), must_change_password=False)
    monkeypatch.setenv("QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "second@example.test")
    monkeypatch.setenv("QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD", STRONG)
    assert production.bootstrap_first_admin() == "skipped: accounts exist"
    assert [u["email"] for u in auth_store.list_users()] == ["existing@example.test"]


def test_bootstrap_rejects_a_weak_password(db, monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "owner@example.test")
    monkeypatch.setenv("QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD", "owner12345")
    with pytest.raises(RuntimeError, match="password policy"):
        production.bootstrap_first_admin()
    assert auth_store.list_users() == []


# ---- logs ---------------------------------------------------------------------------------------

def test_startup_summary_never_contains_the_database_password(monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", "postgresql://qa_user:Very-Secret-Pw@db.internal:5432/qa")  # not-a-secret
    summary = production.startup_summary()
    assert "Very-Secret-Pw" not in summary and "qa_user@db.internal:5432/qa" in summary
    assert is_postgres()
