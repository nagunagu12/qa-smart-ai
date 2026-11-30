"""Phase 3: PostgreSQL support, full backup/restore, and SQLite -> PostgreSQL import.

Engine-agnostic tests run on SQLite by default and on PostgreSQL when
QA_SMART_AI_TEST_DATABASE_URL is set; ``postgres_only`` tests need that server.
"""
import hashlib
import json
import socket
import sqlite3
import threading
from pathlib import Path

import pytest

from backend.app import auth_store, db_ops, pg, reports_store
from backend.app.database import is_postgres, workspace_database_path
from backend.tests.test_workspaces import account, case, select, seed_workspace_data, sign_in

pytestmark = pytest.mark.real_auth


@pytest.fixture
def db(tmp_path, monkeypatch):
    path = tmp_path / "control.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(path))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    monkeypatch.setenv("QA_SMART_AI_BACKUP_DIR", str(tmp_path / "pg-backups"))
    return path


def _snapshot(client) -> dict:
    """What a user sees of the selected workspace: every module's records and the report summary."""
    snapshot = {}
    for name, path in [("cases", "/api/v1/test-cases/export"), ("executions", "/api/v1/executions/export"),
                       ("bugs", "/api/v1/bugs/export"), ("voice", "/api/v1/voice-analyses/export"),
                       ("bug_summary", "/api/v1/bugs/summary"), ("report", "/api/v1/reports/summary")]:
        response = client.get(path)
        assert response.status_code == 200, (path, response.text)
        snapshot[name] = response.text
    report = json.loads(snapshot["report"])
    report.pop("generated_at", None)  # the time the report was built, not stored data
    snapshot["report"] = report
    snapshot["settings"] = client.get("/api/v1/settings").json()["settings"]
    return snapshot


def _two_workspaces_with_data():
    account("admin@example.test", admin=True)
    admin = sign_in("admin@example.test")
    seed_workspace_data(admin, "DEF")
    other = admin.post("/api/v1/workspaces", json={"name": "Second"}).json()
    select(admin, other["id"])
    seed_workspace_data(admin, "SEC")
    settings = admin.get("/api/v1/settings").json()["settings"]
    settings["workspace_name"] = "Second team"
    assert admin.put("/api/v1/settings", json=settings).status_code == 200
    return admin, other


# ---- SQL translation (no server needed) -------------------------------------------------------

@pytest.mark.parametrize("sqlite_sql, postgres_sql", [
    ("SELECT * FROM t WHERE a = ? AND b IS NOT ?", "SELECT * FROM t WHERE a = %s AND b IS DISTINCT FROM %s"),
    ("x LIKE ? ESCAPE '\\' COLLATE NOCASE", "x ILIKE %s ESCAPE '\\'"),
    ("status = ? COLLATE NOCASE", "lower(status) = lower(%s)"),
    ("ORDER BY u.display_name COLLATE NOCASE, email", "ORDER BY lower(u.display_name), email"),
    ("json_extract(result_json, '$.suggested_status') = ? COLLATE NOCASE",
     "lower(jsonb_extract_path_text(result_json::jsonb,'suggested_status')) = lower(%s)"),
    ("SELECT '50%' AS p, ? AS q", "SELECT '50%%' AS p, %s AS q"),
    ("SELECT 'what?' FROM t", "SELECT 'what?' FROM t"),
])
def test_sqlite_sql_is_translated_for_postgresql(sqlite_sql, postgres_sql):
    assert pg.translate(sqlite_sql)[0] == postgres_sql


def test_inserts_into_generated_key_tables_return_the_new_id():
    sql, returning = pg.translate("INSERT INTO bug_retests (bug_id) VALUES (?)")
    assert returning == "retest_id" and sql.endswith("RETURNING retest_id")
    assert pg.translate("INSERT INTO test_cases (test_case_id) VALUES (?)")[1] is None


def test_rows_behave_like_sqlite_rows():
    names = ("created_at", "Name", "created_at")
    index = {}
    for position, name in enumerate(names):
        index.setdefault(name.lower(), position)
    row = pg.Row(("session", "x", "user"), names, index)
    assert row["created_at"] == "session"  # first column of a duplicated name, as sqlite3.Row
    assert row["name"] == row["NAME"] == row[1] == "x" and list(row.keys()) == list(names)
    assert dict(zip(row.keys(), row))["Name"] == "x"


def test_storage_names_map_to_safe_schema_names():
    assert pg.schema_for_storage("main") == "ws_default"
    assert pg.schema_for_storage("ws-2-0123456789abcdef.sqlite3") == "ws_2_0123456789abcdef"
    for bad in ("", "../x", 'ws-2"; DROP SCHEMA public;--', "ws-2-XYZ.sqlite3"):
        with pytest.raises(ValueError):
            pg.schema_for_storage(bad)


# ---- full backup and restore (both engines) ---------------------------------------------------

def test_full_backup_and_restore_bring_back_every_workspace_exactly(db):
    admin, other = _two_workspaces_with_data()
    select(admin, 1)
    before_default = _snapshot(admin)
    select(admin, other["id"])
    before_other = _snapshot(admin)

    result = db_ops.backup()
    manifest = result["manifest"]
    assert manifest["engine"] == ("postgresql" if is_postgres() else "sqlite")

    # Changes after the backup: new records, a new workspace with data, a deleted-by-archive bug.
    assert admin.post("/api/v1/test-cases", json=case("TC-AFTER-1")).status_code == 201
    later = admin.post("/api/v1/workspaces", json={"name": "Created later"}).json()
    select(admin, later["id"])
    seed_workspace_data(admin, "LATE")

    restored = db_ops.restore(result["path"])
    assert restored["verified"] and restored["safety"]
    _forget_caches()
    admin = sign_in("admin@example.test")
    names = [w["name"] for w in admin.get("/api/v1/workspaces").json()]
    assert names == ["Default workspace", "Second"]  # the later workspace did not exist at backup time
    select(admin, 1)
    assert _snapshot(admin) == before_default
    select(admin, other["id"])
    assert _snapshot(admin) == before_other
    assert admin.get("/api/v1/test-cases/TC-AFTER-1").status_code == 404


def test_restore_refuses_a_changed_backup_and_changes_nothing(db):
    admin, _ = _two_workspaces_with_data()
    result = db_ops.backup()
    select(admin, 1)
    before = _snapshot(admin)
    path = Path(result["path"])
    victim = path if path.is_file() else path / "main.db"
    victim.write_bytes(victim.read_bytes()[:-512] + b"\x00" * 512)  # corrupt the end of the backup
    with pytest.raises(RuntimeError):
        db_ops.restore(path)
    _forget_caches()
    admin = sign_in("admin@example.test")
    select(admin, 1)
    assert _snapshot(admin) == before


def test_cli_restore_refuses_while_the_api_is_running(db, capsys):
    from backend.app import manage

    _two_workspaces_with_data()
    manage.main(["db-backup"])
    assert "Full" in capsys.readouterr().out
    backup = db_ops.backup()["path"]
    with socket.socket() as listener:  # stands in for a running API
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        port = listener.getsockname()[1]
        with pytest.raises(SystemExit, match="Stop it before restoring"):
            manage.main(["db-restore", "--backup", backup, "--check-ports", str(port)])


def _forget_caches():
    auth_store.clear_session_cache()
    reports_store._initialized_sources.clear()


# ---- PostgreSQL only --------------------------------------------------------------------------

@pytest.mark.postgres_only
def test_a_workspace_connection_cannot_reach_account_tables_or_other_workspaces(db):
    from backend.app.database import connection_scope

    admin, other = _two_workspaces_with_data()
    other_storage = auth_store.get_workspace(other["id"])["storage"]
    with connection_scope(workspace_database_path("main")) as connection:
        assert connection.execute("SELECT current_schemas(false)").fetchone()[0] == ["ws_default"]
        for table in ("users", "sessions", "workspaces"):
            with pytest.raises(Exception, match="does not exist"):
                connection.execute(f"SELECT * FROM {table}")
            connection.rollback()
    with connection_scope(workspace_database_path(other_storage)) as connection:
        ids = [row[0] for row in connection.execute("SELECT test_case_id FROM test_cases")]
    assert ids == ["TC-SEC-1"]


@pytest.mark.postgres_only
def test_sqlite_installation_is_imported_into_postgresql_without_loss(db, monkeypatch, tmp_path):
    postgres_url = pg_url = __import__("os").environ["QA_SMART_AI_DATABASE_URL"]
    # 1. Build a SQLite installation through the app: two workspaces, every module, settings.
    monkeypatch.delenv("QA_SMART_AI_DATABASE_URL")
    admin, other = _two_workspaces_with_data()
    select(admin, 1)
    sqlite_default = _snapshot(admin)
    select(admin, other["id"])
    sqlite_other = _snapshot(admin)
    sources = [db, *sorted((db.parent / "workspaces").glob("*.sqlite3"))]
    hashes = {p: hashlib.sha256(p.read_bytes()).hexdigest() for p in sources}

    # 2. Import into the empty PostgreSQL database.
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", pg_url)
    _forget_caches()
    report = db_ops.import_sqlite(db)
    assert report["verified"] and report["source_unchanged"] and report["workspaces"] == 2
    assert all(t["verified"] for t in report["tables"].values())
    assert {p: hashlib.sha256(p.read_bytes()).hexdigest() for p in sources} == hashes

    # 3. Same people, same passwords, same data, same isolation - now served from PostgreSQL.
    _forget_caches()
    admin = sign_in("admin@example.test")
    select(admin, 1)
    assert _snapshot(admin) == sqlite_default
    select(admin, other["id"])
    assert _snapshot(admin) == sqlite_other
    # New records get fresh IDs after the imported ones.
    assert admin.post("/api/v1/workspaces", json={"name": "After import"}).json()["id"] == other["id"] + 1
    assert postgres_url.startswith("postgresql")


@pytest.mark.postgres_only
def test_import_refuses_a_postgresql_database_that_already_has_data(db, monkeypatch):
    pg_url = __import__("os").environ["QA_SMART_AI_DATABASE_URL"]
    account("someone@example.test", admin=True)  # data in PostgreSQL
    monkeypatch.delenv("QA_SMART_AI_DATABASE_URL")
    account("sqlite@example.test", admin=True)
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", pg_url)
    with pytest.raises(RuntimeError, match="not empty"):
        db_ops.import_sqlite(db)
    assert [u["email"] for u in auth_store.list_users()] == ["someone@example.test"]


def test_concurrent_creates_of_one_test_case_id_admit_exactly_one(db):
    """The case-insensitive unique ID holds under a race (SQLite: write lock; PostgreSQL: unique index)."""
    from backend.app import test_case_store
    from backend.app.test_case_schemas import ManagedTestCaseInput

    outcomes: list[str] = []
    start = threading.Barrier(10)

    def worker(n: int) -> None:
        start.wait()
        try:
            test_case_store.create_test_case(ManagedTestCaseInput(**case("TC-RACE-1", f"attempt {n}")))
            outcomes.append("created")
        except sqlite3.IntegrityError:
            outcomes.append("duplicate")

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(10)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(outcomes) == ["created"] + ["duplicate"] * 9


@pytest.mark.postgres_only
def test_twenty_concurrent_writers_lose_nothing(db):
    from backend.app import execution_store, test_case_store
    from backend.app.execution_schemas import ExecutionCreate
    from backend.app.test_case_schemas import ManagedTestCaseInput

    errors: list[Exception] = []

    def worker(n: int) -> None:
        try:
            for i in range(5):
                case_id = f"TC-W{n:02d}-{i}"
                test_case_store.create_test_case(ManagedTestCaseInput(**case(case_id)))
                execution_store.record_execution(case_id, ExecutionCreate(
                    status="Pass", actual_result="ok", tester_name="Synthetic", environment="QA", evidence="e"))
        except Exception as error:  # noqa: BLE001
            errors.append(error)

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(20)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    from backend.app.database import connection_scope

    with connection_scope(workspace_database_path("main")) as connection:
        assert connection.execute("SELECT COUNT(*) FROM test_cases").fetchone()[0] == 100
        assert connection.execute("SELECT COUNT(*) FROM test_executions").fetchone()[0] == 100
        assert connection.execute("SELECT COUNT(DISTINCT execution_id) FROM test_executions").fetchone()[0] == 100


@pytest.mark.postgres_only
def test_postgresql_migrations_are_recorded_and_idempotent(db):
    from backend.app import migrations
    from backend.app.database import control_database_path

    first = migrations.migrate(control_database_path())
    second = migrations.migrate(control_database_path())
    assert first["version"] == second["version"] == 2 and second["applied"] == []
    assert auth_store.get_workspace(1)["name"] == "Default workspace"
