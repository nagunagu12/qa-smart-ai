"""Authentication, session, CSRF and role-based access tests (real authentication, no overrides)."""
import re
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from backend.app import auth_store
from backend.app.main import app
from backend.app.security import SESSION_COOKIE, hash_password
from backend.tests.conftest import control_db, database_text, workspace_db

pytestmark = pytest.mark.real_auth

PASSWORD = "Synthetic-Passphrase-42"
# /health and /health/ready are for uptime and hosting health checks; they reveal no data (Phase 4).
PUBLIC = {("GET", "/health"), ("GET", "/health/ready"), ("POST", "/api/v1/auth/login"), ("POST", "/api/v1/auth/logout")}


@pytest.fixture
def db(tmp_path, monkeypatch):
    path = tmp_path / "auth.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(path))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    monkeypatch.delenv("QA_SMART_AI_COOKIE_SECURE", raising=False)
    monkeypatch.delenv("QA_SMART_AI_COOKIE_SAMESITE", raising=False)
    return path


def make_user(email, role="QA Tester", *, must_change=False, active=True, password=PASSWORD, workspace_id=1):
    """role: 'Admin' (account Admin) or a workspace role (Manager / QA Tester / Viewer) in workspace_id."""
    account_role = "Admin" if role == "Admin" else "Member"
    user = auth_store.create_user(email=email, display_name=email.split("@")[0], role=account_role,
                                  password_hash=hash_password(password), must_change_password=must_change)
    if role != "Admin":
        auth_store.set_member(workspace_id, user["id"], role, added_by=None)
    if not active:
        auth_store.update_user(user["id"], {"is_active": False})
    return user


def sign_in(email, password=PASSWORD):
    client = TestClient(app)
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return client


def case(case_id="TC-AUTH-1"):
    return {"test_case_id": case_id, "module_name": "Auth", "test_scenario": "S", "test_case_title": "T",
            "test_case_description": "D", "preconditions": "P", "test_steps": "1", "test_data": "X",
            "expected_result": "E", "actual_result": "", "testing_type": "Functional", "priority": "Low",
            "status": "Not Executed"}


# ---- every endpoint is protected -------------------------------------------------------------

def test_every_endpoint_except_health_and_sign_in_requires_a_session(db):
    client = TestClient(app)
    operations = [(method.upper(), path) for path, spec in app.openapi()["paths"].items() for method in spec]
    assert len(operations) >= 50
    checked = 0
    for method, path in operations:
        if (method, path) in PUBLIC:
            continue
        concrete = re.sub(r"\{[^}]+\}", "1", path)
        response = client.request(method, concrete, json={})
        assert response.status_code == 401, f"{method} {path} -> {response.status_code}"
        checked += 1
    assert checked == len(operations) - len(PUBLIC)


def test_health_stays_public(db):
    assert TestClient(app).get("/health").status_code == 200


# ---- sign-in ----------------------------------------------------------------------------------

def test_sign_in_sets_a_secure_session_cookie_and_returns_no_secrets(db):
    make_user("tester@example.test")
    response = TestClient(app).post("/api/v1/auth/login",
                                    json={"email": "  Tester@Example.TEST ", "password": PASSWORD})
    assert response.status_code == 200
    cookie = response.headers["set-cookie"]
    assert f"{SESSION_COOKIE}=" in cookie and "HttpOnly" in cookie and "SameSite=lax" in cookie and "Path=/" in cookie
    body = response.json()
    assert body["user"]["email"] == "tester@example.test" and body["user"]["role"] == "Member"
    assert body["effective_role"] == "QA Tester" and body["workspace"]["name"] == "Default workspace"
    assert body["csrf_token"]
    assert PASSWORD not in response.text and "argon2" not in response.text and "password_hash" not in response.text


def test_secure_cookie_flag_follows_configuration(db, monkeypatch):
    monkeypatch.setenv("QA_SMART_AI_COOKIE_SECURE", "true")
    make_user("secure@example.test")
    cookie = TestClient(app).post("/api/v1/auth/login",
                                  json={"email": "secure@example.test", "password": PASSWORD}).headers["set-cookie"]
    assert "Secure" in cookie


def test_samesite_none_without_secure_is_refused(db, monkeypatch):
    from backend.app.security import cookie_samesite

    monkeypatch.setenv("QA_SMART_AI_COOKIE_SAMESITE", "none")
    with pytest.raises(RuntimeError):
        cookie_samesite()


def test_wrong_password_and_unknown_email_get_the_same_generic_error(db):
    make_user("known@example.test")
    client = TestClient(app)
    wrong = client.post("/api/v1/auth/login", json={"email": "known@example.test", "password": "Not-The-Password-1"})
    unknown = client.post("/api/v1/auth/login", json={"email": "nobody@example.test", "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"detail": "Email or password is incorrect."}


def test_inactive_user_cannot_sign_in(db):
    make_user("admin@example.test", "Admin")
    make_user("gone@example.test", active=False)
    response = TestClient(app).post("/api/v1/auth/login", json={"email": "gone@example.test", "password": PASSWORD})
    assert response.status_code == 401


def test_repeated_failures_are_rate_limited_even_with_the_right_password(db):
    make_user("target@example.test")
    client = TestClient(app)
    for _ in range(5):
        assert client.post("/api/v1/auth/login",
                           json={"email": "target@example.test", "password": "Wrong-Password-99"}).status_code == 401
    blocked = client.post("/api/v1/auth/login", json={"email": "target@example.test", "password": PASSWORD})
    assert blocked.status_code == 429


def test_each_sign_in_issues_a_new_session_token(db):
    make_user("fixation@example.test")
    first = TestClient(app).post("/api/v1/auth/login", json={"email": "fixation@example.test", "password": PASSWORD})
    second = TestClient(app).post("/api/v1/auth/login", json={"email": "fixation@example.test", "password": PASSWORD})
    assert first.cookies[SESSION_COOKIE] != second.cookies[SESSION_COOKIE]


# ---- storage --------------------------------------------------------------------------------

def test_passwords_and_session_tokens_are_stored_only_as_hashes(db):
    make_user("store@example.test")
    client = TestClient(app)
    token = client.post("/api/v1/auth/login",
                        json={"email": "store@example.test", "password": PASSWORD}).cookies[SESSION_COOKIE]
    with control_db() as connection:
        password_hash = connection.execute("SELECT password_hash FROM users").fetchone()[0]
        stored = [row[0] for row in connection.execute("SELECT token_hash FROM sessions")]
    assert password_hash.startswith("$argon2id$") and PASSWORD not in password_hash
    assert token not in stored and len(stored) == 1
    dump = database_text(db)
    assert PASSWORD not in dump and token not in dump


# ---- CSRF, sign-out, expiry --------------------------------------------------------------------

def test_state_changing_requests_require_the_csrf_token(db):
    make_user("csrf@example.test")
    client = sign_in("csrf@example.test")
    token = client.headers.pop("X-CSRF-Token")
    assert client.post("/api/v1/test-cases", json=case()).status_code == 403
    assert client.post("/api/v1/test-cases", json=case(), headers={"X-CSRF-Token": "forged"}).status_code == 403
    assert client.post("/api/v1/test-cases", json=case(), headers={"X-CSRF-Token": token}).status_code == 201
    assert client.get("/api/v1/test-cases/manage").status_code == 200  # reads need no token


def test_sign_out_ends_the_session(db):
    make_user("bye@example.test")
    client = sign_in("bye@example.test")
    stolen = client.cookies[SESSION_COOKIE]
    assert client.post("/api/v1/auth/logout").status_code == 204
    assert TestClient(app, cookies={SESSION_COOKIE: stolen}).get("/api/v1/auth/me").status_code == 401


@pytest.mark.parametrize("column, age", [("last_seen_at", timedelta(hours=3)), ("created_at", timedelta(hours=13))])
def test_idle_and_absolute_session_expiry(db, column, age):
    make_user("old@example.test")
    client = sign_in("old@example.test")
    with control_db() as connection:
        connection.execute(f"UPDATE sessions SET {column} = ?", (auth_store.iso(auth_store.now() - age),))
    auth_store.clear_session_cache()  # simulate elapsed time beyond the 5-second session cache
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 401 and "expired" in response.json()["detail"]


# ---- temporary passwords and password changes ----------------------------------------------------

def test_temporary_password_must_be_changed_before_anything_else(db):
    make_user("new@example.test", must_change=True)
    client = sign_in("new@example.test")
    assert client.get("/api/v1/auth/me").json()["user"]["must_change_password"] is True
    assert client.get("/api/v1/test-cases/manage").status_code == 403
    changed = client.post("/api/v1/auth/change-password",
                          json={"current_password": PASSWORD, "new_password": "Brand-New-Passphrase-7"})
    assert changed.status_code == 200 and changed.json()["user"]["must_change_password"] is False
    assert client.get("/api/v1/test-cases/manage").status_code == 200


@pytest.mark.parametrize(
    "current, new, status",
    [("Wrong-Current-Pass-1", "Brand-New-Passphrase-7", 400), (PASSWORD, PASSWORD, 422),
     (PASSWORD, "short", 422), (PASSWORD, "policy-pass-123", 422), (PASSWORD, "aaaaaaaaaaaaaaaa", 422)],
)
def test_password_change_validation(db, current, new, status):
    make_user("policy@example.test")
    client = sign_in("policy@example.test")
    assert client.post("/api/v1/auth/change-password",
                       json={"current_password": current, "new_password": new}).status_code == status


def test_password_change_signs_out_other_sessions_but_keeps_this_one(db):
    make_user("multi@example.test")
    laptop, phone = sign_in("multi@example.test"), sign_in("multi@example.test")
    assert laptop.post("/api/v1/auth/change-password",
                       json={"current_password": PASSWORD, "new_password": "Brand-New-Passphrase-7"}).status_code == 200
    assert laptop.get("/api/v1/auth/me").status_code == 200
    assert phone.get("/api/v1/auth/me").status_code == 401


# ---- role-based access -------------------------------------------------------------------------

ROLE_MATRIX = [
    # (method, path, json, {role: expected status})
    ("GET", "/api/v1/test-cases/manage", None, {"Admin": 200, "Manager": 200, "QA Tester": 200, "Viewer": 200}),
    ("GET", "/api/v1/reports/summary", None, {"Admin": 200, "Manager": 200, "QA Tester": 200, "Viewer": 200}),
    ("GET", "/api/v1/bugs/manage", None, {"Admin": 200, "Manager": 200, "QA Tester": 200, "Viewer": 200}),
    ("GET", "/api/v1/settings", None, {"Admin": 200, "Manager": 200, "QA Tester": 200, "Viewer": 200}),
    ("GET", "/api/v1/test-cases/export", None, {"Admin": 200, "Manager": 200, "QA Tester": 200, "Viewer": 200}),
    ("POST", "/api/v1/test-cases", "case", {"Admin": 201, "Manager": 201, "QA Tester": 201, "Viewer": 403}),
    ("POST", "/api/v1/ai/test-cases/generate",
     {"feature_name": "F", "feature_description": "D", "acceptance_criteria": "A",
      "testing_type": "Functional", "number_of_cases": 1}, {"Admin": 200, "Manager": 200, "QA Tester": 200, "Viewer": 403}),
    ("POST", "/api/v1/bugs/manual", {"project_name": "P", "module_name": "M", "bug_title": "T", "bug_description": "D"},
     {"Admin": 201, "Manager": 201, "QA Tester": 201, "Viewer": 403}),
    ("POST", "/api/v1/settings/test-connection", None, {"Admin": 200, "Manager": 200, "QA Tester": 403, "Viewer": 403}),
    ("POST", "/api/v1/settings/reset", None, {"Admin": 200, "Manager": 200, "QA Tester": 403, "Viewer": 403}),
    ("GET", "/api/v1/users", None, {"Admin": 200, "Manager": 403, "QA Tester": 403, "Viewer": 403}),
]


@pytest.mark.parametrize("role", ["Admin", "Manager", "QA Tester", "Viewer"])
def test_role_permissions(db, role):
    make_user("first.admin@example.test", "Admin")
    email = f"{role.replace(' ', '').lower()}@example.test"
    if role != "Admin":
        make_user(email, role)
    client = sign_in("first.admin@example.test" if role == "Admin" else email)
    for index, (method, path, body, expected) in enumerate(ROLE_MATRIX):
        payload = case(f"TC-{role[:2].upper()}-{index}") if body == "case" else body
        response = client.request(method, path, json=payload)
        assert response.status_code == expected[role], f"{role} {method} {path} -> {response.status_code} {response.text[:120]}"


def test_viewer_cannot_change_settings_or_users(db):
    make_user("admin@example.test", "Admin")
    make_user("viewer@example.test", "Viewer")
    viewer = sign_in("viewer@example.test")
    settings = viewer.get("/api/v1/settings").json()["settings"]
    assert viewer.put("/api/v1/settings", json=settings).status_code == 403
    assert viewer.post("/api/v1/users", json={"email": "x@example.test", "display_name": "X", "role": "Admin",
                                              "temporary_password": "Temporary-Pass-55"}).status_code == 403


# ---- user management ---------------------------------------------------------------------------

def test_admin_creates_users_with_temporary_passwords(db):
    make_user("admin@example.test", "Admin")
    admin = sign_in("admin@example.test")
    created = admin.post("/api/v1/users", json={"email": " New.Tester@Example.TEST", "display_name": "New Tester",
                                                "role": "Member", "temporary_password": "Temporary-Pass-55",
                                                "workspace_id": 1, "workspace_role": "QA Tester"})
    assert created.status_code == 201
    user = created.json()
    assert user["email"] == "new.tester@example.test" and user["must_change_password"] is True
    assert "Temporary-Pass-55" not in created.text and "argon2" not in created.text and "password_hash" not in created.text
    duplicate = admin.post("/api/v1/users", json={"email": "new.tester@example.test", "display_name": "Dup",
                                                  "role": "Member", "temporary_password": "Temporary-Pass-55"})
    assert duplicate.status_code == 409
    weak = admin.post("/api/v1/users", json={"email": "weak@example.test", "display_name": "Weak",
                                             "role": "Member", "temporary_password": "short"})
    assert weak.status_code == 422
    listing = admin.get("/api/v1/users")
    assert listing.status_code == 200 and "argon2" not in listing.text and len(listing.json()) == 2


def test_role_change_deactivation_and_reset_revoke_sessions(db):
    make_user("admin@example.test", "Admin")
    tester = make_user("tester@example.test")
    admin = sign_in("admin@example.test")
    for change in ({"role": "Admin"}, {"is_active": False}):  # account role change and deactivation
        session = sign_in("tester@example.test")
        assert admin.patch(f"/api/v1/users/{tester['id']}", json=change).status_code == 200
        assert session.get("/api/v1/auth/me").status_code == 401
    admin.patch(f"/api/v1/users/{tester['id']}", json={"is_active": True, "role": "Member"})
    session = sign_in("tester@example.test")
    reset = admin.post(f"/api/v1/users/{tester['id']}/reset-password", json={"temporary_password": "Another-Temp-Pass-8"})
    assert reset.status_code == 200 and reset.json()["must_change_password"] is True
    assert session.get("/api/v1/auth/me").status_code == 401
    assert TestClient(app).post("/api/v1/auth/login", json={"email": "tester@example.test",
                                                            "password": PASSWORD}).status_code == 401


def test_the_last_active_admin_cannot_be_removed(db):
    admin_user = make_user("only.admin@example.test", "Admin")
    admin = sign_in("only.admin@example.test")
    assert admin.patch(f"/api/v1/users/{admin_user['id']}", json={"role": "Member"}).status_code == 409
    assert admin.patch(f"/api/v1/users/{admin_user['id']}", json={"is_active": False}).status_code == 409
    second = make_user("second.admin@example.test", "Admin")
    assert admin.patch(f"/api/v1/users/{second['id']}", json={"role": "Member"}).status_code == 200


def test_audit_log_records_events_without_secrets(db):
    make_user("audit@example.test")
    client = TestClient(app)
    client.post("/api/v1/auth/login", json={"email": "audit@example.test", "password": "Wrong-Password-99"})
    token = client.post("/api/v1/auth/login",
                        json={"email": "audit@example.test", "password": PASSWORD}).cookies[SESSION_COOKIE]
    with control_db() as connection:
        events = [row[0] for row in connection.execute("SELECT event FROM auth_events ORDER BY id")]
        text = "\n".join(str(tuple(row)) for row in connection.execute("SELECT * FROM auth_events"))
    assert events[-2:] == ["login_failure", "login_success"]
    assert PASSWORD not in text and "Wrong-Password-99" not in text and token not in text


# ---- existing data and CORS ----------------------------------------------------------------------

def test_existing_qa_records_are_preserved_when_auth_tables_are_added(db, monkeypatch):
    # Create QA records with authentication bypassed, as an existing database would contain.
    from backend.app.security import Principal, current_principal

    app.dependency_overrides[current_principal] = lambda: Principal(0, "a@example.test", "A", "Admin", False, "t", "c", 1, "Default workspace", "main", "Manager")
    try:
        legacy = TestClient(app)
        assert legacy.post("/api/v1/test-cases", json=case("TC-LEGACY-1")).status_code == 201
    finally:
        app.dependency_overrides.pop(current_principal, None)
    with workspace_db() as connection:
        before = [tuple(row) for row in connection.execute("SELECT * FROM test_cases ORDER BY 1")]
    auth_store._initialized.clear()
    make_user("admin@example.test", "Admin")
    admin = sign_in("admin@example.test")
    assert admin.get("/api/v1/test-cases/TC-LEGACY-1").status_code == 200
    with workspace_db() as connection:
        assert [tuple(row) for row in connection.execute("SELECT * FROM test_cases ORDER BY 1")] == before


def test_cors_allows_credentials_only_for_configured_origins(db):
    client = TestClient(app)
    allowed = client.options("/api/v1/auth/me", headers={"Origin": "http://127.0.0.1:5173",
                                                         "Access-Control-Request-Method": "GET"})
    assert allowed.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
    assert allowed.headers.get("access-control-allow-credentials") == "true"
    foreign = client.options("/api/v1/auth/me", headers={"Origin": "https://evil.example",
                                                         "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in foreign.headers


def test_first_admin_is_created_from_the_command_line_without_printing_the_password(db, monkeypatch, capsys):
    from backend.app import manage

    monkeypatch.setenv("BOOTSTRAP_PASSWORD", PASSWORD)
    manage.main(["create-user", "--email", "Boss@Example.TEST", "--name", "Boss", "--role", "Admin",
                 "--password-env", "BOOTSTRAP_PASSWORD"])
    output = capsys.readouterr().out
    assert "boss@example.test" in output and PASSWORD not in output
    assert sign_in("boss@example.test").get("/api/v1/users").status_code == 200

    monkeypatch.setenv("WEAK_PASSWORD", "short")
    with pytest.raises(SystemExit):
        manage.main(["create-user", "--email", "weak@example.test", "--name", "Weak",
                     "--password-env", "WEAK_PASSWORD"])


def test_api_docs_can_be_disabled_for_internet_facing_deployments(tmp_path):
    import os
    import subprocess
    import sys

    script = (
        "from fastapi.testclient import TestClient\n"
        "from backend.app.main import app\n"
        "c = TestClient(app)\n"
        "print(c.get('/docs').status_code, c.get('/openapi.json').status_code, c.get('/health').status_code)\n"
    )
    env = {**os.environ, "QA_SMART_AI_API_DOCS": "false", "QA_SMART_AI_DATABASE_PATH": str(tmp_path / "docs.sqlite3")}
    output = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, env=env, check=True,
                            cwd=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
    assert output.stdout.split() == ["404", "404", "200"]


def test_session_cache_reflects_changes_in_this_process_immediately(db):
    admin_user = make_user("cache.admin@example.test", "Admin")
    target = make_user("cache.target@example.test")
    admin = sign_in("cache.admin@example.test")
    session = sign_in("cache.target@example.test")
    assert session.get("/api/v1/auth/me").status_code == 200  # now cached
    assert admin.patch(f"/api/v1/users/{target['id']}", json={"is_active": False}).status_code == 200
    assert session.get("/api/v1/auth/me").status_code == 401
    assert admin_user["role"] == "Admin"


def test_revocation_by_another_process_is_honoured_within_the_cache_window(db, monkeypatch):
    make_user("window@example.test")
    client = sign_in("window@example.test")
    assert client.get("/api/v1/auth/me").status_code == 200  # cached
    with control_db() as connection:
        connection.execute("DELETE FROM sessions")  # e.g. revoked by another API process
    clock = [auth_store.time.monotonic()]
    monkeypatch.setattr(auth_store.time, "monotonic", lambda: clock[0])
    assert client.get("/api/v1/auth/me").status_code == 200  # still inside the documented window
    clock[0] += auth_store.SESSION_CACHE_SECONDS + 0.1
    assert client.get("/api/v1/auth/me").status_code == 401
