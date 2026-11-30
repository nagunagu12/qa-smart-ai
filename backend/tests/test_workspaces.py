"""Phase 2: workspaces, membership roles, data isolation, migrations, backup and restore."""
import hashlib
import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend.app import auth_store, migrations
from backend.app.database import is_postgres
from backend.app.main import app
from backend.app.security import hash_password

pytestmark = pytest.mark.real_auth

PASSWORD = "Synthetic-Passphrase-42"


@pytest.fixture
def db(tmp_path, monkeypatch):
    path = tmp_path / "control.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(path))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    return path


def account(email, *, admin=False, memberships=None):
    user = auth_store.create_user(email=email, display_name=email.split("@")[0], role="Admin" if admin else "Member",
                                  password_hash=hash_password(PASSWORD), must_change_password=False)
    for workspace_id, role in (memberships or {}).items():
        auth_store.set_member(workspace_id, user["id"], role, added_by=None)
    return user


def sign_in(email):
    client = TestClient(app)
    response = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return client


def select(client, workspace_id):
    response = client.post(f"/api/v1/workspaces/{workspace_id}/select")
    assert response.status_code == 200, response.text
    return response.json()


def case(case_id, title="Synthetic case"):
    return {"test_case_id": case_id, "module_name": "Iso", "test_scenario": "S", "test_case_title": title,
            "test_case_description": "D", "preconditions": "P", "test_steps": "1", "test_data": "X",
            "expected_result": "E", "actual_result": "", "testing_type": "Functional", "priority": "Low",
            "status": "Not Executed"}


def seed_workspace_data(client, prefix):
    """One record of every kind in the client's selected workspace; returns their IDs."""
    assert client.post("/api/v1/test-cases", json=case(f"TC-{prefix}-1", f"{prefix} case")).status_code == 201
    execution = client.post(f"/api/v1/test-cases/TC-{prefix}-1/executions", json={
        "status": "Fail", "actual_result": f"{prefix} failure", "tester_name": "Synthetic",
        "environment": "QA", "evidence": "ref"}).json()
    bug = client.post("/api/v1/bugs/manual", json={"project_name": prefix, "module_name": "Iso",
                                                    "bug_title": f"{prefix} bug", "bug_description": "D"}).json()
    draft = client.post("/api/v1/voice-analyses/analyze", json={
        "project_name": prefix, "campaign_name": "C", "call_id": f"CALL-{prefix}", "call_date": "2026-11-27",
        "language": "English", "test_scenario": "S", "expected_behavior_or_business_rules": "R",
        "transcript": "00:01 Agent: hello"}).json()
    voice = client.post("/api/v1/voice-analyses", json={key: draft[key] for key in
                                                       ("analysis_id", "call", "result", "provider", "is_mock")}).json()
    return {"case": f"TC-{prefix}-1", "execution": execution["execution_id"], "bug": bug["bug_id"],
            "voice": voice["analysis_id"]}


# ---- migrations, backup, restore ------------------------------------------------------------------

def _phase1_database(path):
    """A database exactly as Phase 1 left it: v1 auth schema with Phase 1 roles and QA records."""
    connection = sqlite3.connect(path)
    migrations._v1_authentication(connection)
    stamp = "2026-11-27T00:00:00+00:00"
    for index, (email, role) in enumerate([("a@example.test", "Admin"), ("t@example.test", "QA Tester"),
                                           ("v@example.test", "Viewer")], start=1):
        connection.execute(
            "INSERT INTO users (id, email, display_name, role, password_hash, is_active, must_change_password, "
            "created_at, updated_at, password_changed_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, ?)",
            (index, email, email, role, hash_password(PASSWORD), stamp, stamp, stamp))
    connection.execute("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, last_seen_at) "
                       "VALUES ('x', 1, 'c', ?, ?)", (stamp, stamp))
    connection.execute("CREATE TABLE test_cases (test_case_id TEXT PRIMARY KEY, test_case_title TEXT)")
    connection.executemany("INSERT INTO test_cases VALUES (?, ?)", [("TC-OLD-1", "kept"), ("TC-OLD-2", "kept too")])
    connection.commit()
    connection.close()


def _qa_fingerprint(path):
    connection = sqlite3.connect(path)
    rows = connection.execute("SELECT * FROM test_cases ORDER BY 1").fetchall()
    connection.close()
    return hashlib.sha256(repr(rows).encode()).hexdigest()


def test_phase1_database_migrates_with_backup_role_mapping_and_untouched_records(db):
    _phase1_database(db)
    before = _qa_fingerprint(db)
    result = migrations.migrate(db)
    assert result["applied"] == [2] and result["version"] == 2
    assert result["backup"] and (db.parent / "backups").exists()
    connection = sqlite3.connect(db)
    users = dict(connection.execute("SELECT email, role FROM users").fetchall())
    members = dict(connection.execute(
        "SELECT u.email, m.role FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = 1").fetchall())
    workspace = connection.execute("SELECT id, name, storage FROM workspaces").fetchall()
    sessions = connection.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]
    versions = [row[0] for row in connection.execute("SELECT version FROM schema_migrations ORDER BY version")]
    connection.close()
    assert users == {"a@example.test": "Admin", "t@example.test": "Member", "v@example.test": "Member"}
    assert members == {"a@example.test": "Manager", "t@example.test": "QA Tester", "v@example.test": "Viewer"}
    assert workspace == [(1, "Default workspace", "main")]
    assert sessions == 0 and versions == [1, 2]
    assert _qa_fingerprint(db) == before  # QA records byte-for-byte unchanged
    backup = sqlite3.connect(result["backup"])
    assert dict(backup.execute("SELECT email, role FROM users").fetchall())["t@example.test"] == "QA Tester"
    backup.close()


def _schema_and_rows(path):
    connection = sqlite3.connect(path)
    tables = sorted(row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'"))
    content = {table: connection.execute(f'SELECT * FROM "{table}" ORDER BY 1').fetchall() for table in tables}
    connection.close()
    return tables, content


@pytest.mark.parametrize("phase", ["pre-auth", "phase1"])
def test_backup_is_the_database_exactly_as_it_was_before_migrating(db, phase):
    """Nothing, not even the migration tracking table, may be written before the backup is taken."""
    if phase == "phase1":
        _phase1_database(db)
    else:
        connection = sqlite3.connect(db)
        connection.execute("CREATE TABLE test_cases (test_case_id TEXT PRIMARY KEY, test_case_title TEXT)")
        connection.execute("INSERT INTO test_cases VALUES ('TC-PRE-1', 'kept')")
        connection.commit()
        connection.close()
    original = _schema_and_rows(db)
    result = migrations.migrate(db)
    assert result["backup"]
    assert _schema_and_rows(result["backup"]) == original
    assert "schema_migrations" not in original[0]


def test_migration_is_idempotent_and_does_not_back_up_when_nothing_is_pending(db):
    first = migrations.migrate(db)
    second = migrations.migrate(db)
    assert first["applied"] == [1, 2] and first["backup"] is None  # brand-new database: nothing to back up
    assert second["applied"] == [] and second["backup"] is None


def test_restore_rolls_back_to_the_pre_migration_database_and_saves_the_current_one(db):
    _phase1_database(db)
    result = migrations.migrate(db)
    safety = migrations.restore_backup(result["backup"], db)
    connection = sqlite3.connect(db)
    tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    role = connection.execute("SELECT role FROM users WHERE email = 't@example.test'").fetchone()[0]
    connection.close()
    assert "workspaces" not in tables and role == "QA Tester"
    assert safety.exists()
    assert "workspaces" in {row[0] for row in sqlite3.connect(safety).execute("SELECT name FROM sqlite_master")}


def test_restore_refuses_a_corrupt_backup_and_changes_nothing(db, tmp_path):
    migrations.migrate(db)
    before = db.read_bytes()
    corrupt = tmp_path / "corrupt.sqlite3"
    corrupt.write_bytes(b"SQLite format 3\x00" + b"\x00" * 200)
    with pytest.raises(Exception):
        migrations.restore_backup(corrupt, db)
    assert db.read_bytes() == before


@pytest.mark.sqlite_only  # inspects SQLite schema/files directly
def test_cli_backup_status_and_restore(db, capsys):
    from backend.app import manage

    _phase1_database(db)
    manage.main(["migrate"])
    manage.main(["db-backup"])
    manage.main(["db-status"])
    output = capsys.readouterr().out
    assert "Schema version 2" in output and "v2" in output and "Backups (2)" in output
    backup = sorted((db.parent / "backups").glob("*before-v2*"))[0]
    manage.main(["db-restore", "--backup", str(backup), "--check-ports"])
    assert "Restored" in capsys.readouterr().out


# ---- data isolation across every module -------------------------------------------------------------

def test_records_are_isolated_between_workspaces_in_every_module(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Mobile QA"}).json()
    default_ids = seed_workspace_data(admin, "DEF")

    select(admin, other["id"])
    assert admin.get("/api/v1/test-cases/manage").json()["total"] == 0
    assert admin.get("/api/v1/test-cases").json() == [] or admin.get("/api/v1/test-cases").json().get("items") == []
    assert admin.get("/api/v1/executions/manage").json()["total"] == 0
    assert admin.get("/api/v1/bugs/manage").json()["total"] == 0
    assert admin.get("/api/v1/bugs/summary").json()["total_bugs"] == 0
    assert admin.get("/api/v1/voice-analyses/manage").json()["total"] == 0
    summary = admin.get("/api/v1/reports/summary").json()["summary"]
    assert summary["total_test_cases"] == 0 and summary["open_bugs"] == 0 and summary["total_executions"] == 0
    for path in (f"/api/v1/test-cases/{default_ids['case']}", f"/api/v1/test-cases/{default_ids['case']}/executions",
                 f"/api/v1/bugs/{default_ids['bug']}", f"/api/v1/voice-analyses/{default_ids['voice']}"):
        assert admin.get(path).status_code == 404, path  # existence is not revealed
    assert admin.put(f"/api/v1/test-cases/{default_ids['case']}", json=case(default_ids["case"], "hijack")).status_code == 404
    assert admin.post(f"/api/v1/test-cases/{default_ids['case']}/archive").status_code == 404
    assert admin.post(f"/api/v1/bugs/{default_ids['bug']}/transition",
                      json={"status": "In Progress", "changed_by": "x", "notes": ""}).status_code == 404
    for path in ("/api/v1/test-cases/export", "/api/v1/executions/export", "/api/v1/bugs/export",
                 "/api/v1/voice-analyses/export", "/api/v1/reports/export.csv?report_type=test-executions"):
        text = admin.get(path).text
        assert "DEF" not in text, path

    other_ids = seed_workspace_data(admin, "MOB")  # the same kinds of records, now in the other workspace
    select(admin, 1)
    assert admin.get("/api/v1/test-cases/manage").json()["total"] == 1
    assert admin.get(f"/api/v1/test-cases/{other_ids['case']}").status_code == 404
    assert admin.get(f"/api/v1/bugs/{other_ids['bug']}").status_code == 404
    assert "MOB" not in admin.get("/api/v1/reports/export.csv?report_type=bug-summary").text


def test_the_same_test_case_id_can_exist_independently_in_two_workspaces(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Web QA"}).json()
    assert admin.post("/api/v1/test-cases", json=case("TC-SHARED", "default version")).status_code == 201
    select(admin, other["id"])
    assert admin.post("/api/v1/test-cases", json=case("TC-SHARED", "web version")).status_code == 201
    assert admin.get("/api/v1/test-cases/TC-SHARED").json()["test_case_title"] == "web version"
    select(admin, 1)
    assert admin.get("/api/v1/test-cases/TC-SHARED").json()["test_case_title"] == "default version"


def test_settings_are_independent_per_workspace(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Voice QA"}).json()
    settings = admin.get("/api/v1/settings").json()["settings"]
    assert admin.put("/api/v1/settings", json={**settings, "workspace_name": "Default team"}).status_code == 200
    select(admin, other["id"])
    assert admin.get("/api/v1/settings").json()["settings"]["workspace_name"] != "Default team"


@pytest.mark.sqlite_only  # inspects SQLite schema/files directly
def test_workspace_data_lives_in_its_own_file_and_leaves_the_main_file_alone(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    seed_workspace_data(admin, "DEF")
    before = _qa_fingerprint(db)
    other = admin.post("/api/v1/workspaces", json={"name": "Separate"}).json()
    select(admin, other["id"])
    seed_workspace_data(admin, "SEP")
    storage = auth_store.get_workspace(other["id"])["storage"]
    assert storage.startswith(f"ws-{other['id']}-") and (db.parent / "workspaces" / storage).exists()
    assert _qa_fingerprint(db) == before


def test_a_new_workspace_never_opens_another_workspaces_leftover_file(db):
    """After a rollback the workspace IDs can be handed out again; the new workspace must start empty."""
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    first = admin.post("/api/v1/workspaces", json={"name": "Later rolled back"}).json()
    select(admin, first["id"])
    seed_workspace_data(admin, "OLD")
    select(admin, 1)
    # What restoring a backup taken before that workspace existed does to the control database:
    # its row disappears (the data file stays on disk) and the same ID can be issued again.
    with auth_store.connection_scope() as connection:
        connection.execute("DELETE FROM workspaces WHERE id = ?", (first["id"],))
        if is_postgres():
            connection.execute("SELECT setval(pg_get_serial_sequence('workspaces', 'id'), 1)")
        else:
            connection.execute("DELETE FROM sqlite_sequence WHERE name = 'workspaces'")
    auth_store.clear_session_cache()
    again = admin.post("/api/v1/workspaces", json={"name": "Brand new"}).json()
    assert again["id"] == first["id"]  # the ID really is reused, so the scenario is exercised
    select(admin, again["id"])
    listed = admin.get("/api/v1/test-cases").json()
    assert listed == [] or listed.get("items") == []
    assert admin.get("/api/v1/test-cases/TC-OLD-1").status_code == 404
    assert admin.get("/api/v1/bugs").json() in ([], {"items": [], "total": 0}) or not admin.get("/api/v1/bugs").json().get("items")


# ---- access control ---------------------------------------------------------------------------------

def test_members_cannot_open_or_probe_workspaces_they_do_not_belong_to(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    secret = admin.post("/api/v1/workspaces", json={"name": "Restricted"}).json()
    account("tester@example.test", memberships={1: "QA Tester"})
    tester = sign_in("tester@example.test")
    names = [w["name"] for w in tester.get("/api/v1/workspaces").json()]
    assert names == ["Default workspace"]
    assert tester.post(f"/api/v1/workspaces/{secret['id']}/select").status_code == 404
    assert tester.post("/api/v1/workspaces/99999/select").status_code == 404  # same answer: no enumeration
    assert tester.get(f"/api/v1/workspaces/{secret['id']}/members").status_code == 404
    assert tester.get("/api/v1/auth/me").json()["workspace"]["id"] == 1


def test_accounts_without_any_workspace_cannot_reach_qa_data(db):
    account("admin@example.test", admin=True)
    account("orphan@example.test")
    orphan = sign_in("orphan@example.test")
    me = orphan.get("/api/v1/auth/me").json()
    assert me["workspace"] is None and me["workspaces"] == []
    for path in ("/api/v1/test-cases/manage", "/api/v1/reports/summary", "/api/v1/settings"):
        assert orphan.get(path).status_code == 403


def test_roles_apply_per_workspace_and_follow_the_selection(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Second"}).json()
    account("mixed@example.test", memberships={1: "QA Tester", other["id"]: "Viewer"})
    mixed = sign_in("mixed@example.test")
    assert mixed.post("/api/v1/test-cases", json=case("TC-MIXED-1")).status_code == 201
    info = select(mixed, other["id"])
    assert info["effective_role"] == "Viewer"
    assert mixed.post("/api/v1/test-cases", json=case("TC-MIXED-2")).status_code == 403
    assert mixed.get("/api/v1/test-cases/manage").status_code == 200


def test_managers_manage_only_their_own_workspace_and_cannot_create_workspaces(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Other team"}).json()
    account("manager@example.test", memberships={1: "Manager"})
    member = account("member@example.test")
    manager = sign_in("manager@example.test")
    added = manager.post("/api/v1/workspaces/1/members", json={"email": "member@example.test", "role": "QA Tester"})
    assert added.status_code == 201 and any(m["email"] == "member@example.test" for m in added.json())
    assert manager.patch(f"/api/v1/workspaces/1/members/{member['id']}", json={"role": "Viewer"}).status_code == 200
    assert manager.post(f"/api/v1/workspaces/{other['id']}/members",
                        json={"email": "member@example.test", "role": "Viewer"}).status_code == 404
    assert manager.post("/api/v1/workspaces", json={"name": "Not allowed"}).status_code == 403
    assert manager.get("/api/v1/users").status_code == 403
    settings = manager.get("/api/v1/settings").json()["settings"]
    assert manager.put("/api/v1/settings", json=settings).status_code == 200  # Managers run their workspace's settings
    assert manager.delete(f"/api/v1/workspaces/1/members/{member['id']}").status_code == 204


def test_qa_testers_and_viewers_cannot_manage_members(db):
    account("admin@example.test", admin=True)
    account("tester@example.test", memberships={1: "QA Tester"})
    account("viewer@example.test", memberships={1: "Viewer"})
    for email in ("tester@example.test", "viewer@example.test"):
        client = sign_in(email)
        assert client.get("/api/v1/workspaces/1/members").status_code == 403
        assert client.post("/api/v1/workspaces/1/members", json={"email": "admin@example.test", "role": "Manager"}).status_code == 403


def test_each_workspace_keeps_at_least_one_manager(db):
    account("admin@example.test", admin=True)
    manager = account("manager@example.test", memberships={1: "Manager"})
    admin = sign_in("admin@example.test")
    assert admin.patch(f"/api/v1/workspaces/1/members/{manager['id']}", json={"role": "Viewer"}).status_code == 409
    assert admin.delete(f"/api/v1/workspaces/1/members/{manager['id']}").status_code == 409


def test_removing_a_member_takes_effect_immediately(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Temp access"}).json()
    member = account("temp@example.test", memberships={1: "QA Tester", other["id"]: "QA Tester"})
    temp = sign_in("temp@example.test")
    select(temp, other["id"])
    assert temp.post("/api/v1/test-cases", json=case("TC-TEMP-1")).status_code == 201
    assert admin.delete(f"/api/v1/workspaces/{other['id']}/members/{member['id']}").status_code == 204
    assert temp.get("/api/v1/auth/me").json()["workspace"]["id"] == 1  # moved back to a workspace they can open
    assert temp.get("/api/v1/test-cases/TC-TEMP-1").status_code == 404


def test_archived_workspaces_cannot_be_selected_and_default_cannot_be_archived(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Old project"}).json()
    select(admin, other["id"])
    assert admin.patch(f"/api/v1/workspaces/{other['id']}", json={"is_archived": True}).status_code == 200
    assert admin.get("/api/v1/auth/me").json()["workspace"]["id"] == 1
    assert admin.post(f"/api/v1/workspaces/{other['id']}/select").status_code == 409
    assert admin.patch("/api/v1/workspaces/1", json={"is_archived": True}).status_code == 409


def test_workspace_names_are_unique_and_switching_needs_the_csrf_token(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    assert admin.post("/api/v1/workspaces", json={"name": "Unique"}).status_code == 201
    assert admin.post("/api/v1/workspaces", json={"name": "unique"}).status_code == 409
    token = admin.headers.pop("X-CSRF-Token")
    assert admin.post("/api/v1/workspaces/1/select").status_code == 403
    admin.headers["X-CSRF-Token"] = token


def test_admin_creates_a_member_directly_into_a_workspace(db):
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    other = admin.post("/api/v1/workspaces", json={"name": "Onboarding"}).json()
    created = admin.post("/api/v1/users", json={"email": "new@example.test", "display_name": "New", "role": "Member",
                                               "temporary_password": "Temporary-Pass-55", "workspace_id": other["id"],
                                               "workspace_role": "QA Tester"})
    assert created.status_code == 201
    roles = {m["email"]: m["role"] for m in admin.get(f"/api/v1/workspaces/{other['id']}/members").json()}
    assert roles == {"new@example.test": "QA Tester"}
    assert admin.post("/api/v1/users", json={"email": "bad@example.test", "display_name": "Bad", "role": "Member",
                                             "temporary_password": "Temporary-Pass-55", "workspace_id": other["id"]}).status_code == 422


def test_qa_data_access_without_a_selected_workspace_fails_closed():
    from backend.app.database import (
        WorkspaceNotSelected, require_workspace_for_request, reset_workspace_database, resolve_database_path,
    )

    token = require_workspace_for_request()
    try:
        with pytest.raises(WorkspaceNotSelected):
            resolve_database_path()
    finally:
        reset_workspace_database(token)
