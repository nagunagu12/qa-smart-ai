"""Read requests must not need SQLite's write lock.

Under concurrent use another request may hold the write lock while it saves. Read-only
requests (lists, reports) must still succeed instead of failing with "database is locked".
"""
import sqlite3

import pytest
pytestmark = pytest.mark.sqlite_only  # SQLite connection reuse, file locking and legacy schemas
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def database(tmp_path, monkeypatch):
    path = tmp_path / "concurrency.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(path))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as client:
        assert client.get("/api/v1/settings").status_code == 200
        # Create the schema and one record of each kind before taking the lock.
        assert client.post("/api/v1/test-cases", json={
            "test_case_id": "TC-LOCK-1", "module_name": "Lock", "test_scenario": "S",
            "test_case_title": "T", "test_case_description": "D", "preconditions": "P",
            "test_steps": "1", "test_data": "X", "expected_result": "E", "actual_result": "",
            "testing_type": "Functional", "priority": "Low", "status": "Not Executed",
        }).status_code == 201
        assert client.post("/api/v1/bugs/manual", json={
            "project_name": "P", "module_name": "M", "bug_title": "T", "bug_description": "D",
        }).status_code == 201
        # Touch every store once so all tables exist, as they do after first use.
        assert client.get("/api/v1/reports/summary").status_code == 200
        yield client, path


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/test-cases/manage",
        "/api/v1/test-cases/TC-LOCK-1",
        "/api/v1/bugs/manage",
        "/api/v1/reports/summary",
    ],
)
def test_reads_succeed_while_another_connection_holds_the_write_lock(database, path):
    client, db_path = database
    writer = sqlite3.connect(db_path, timeout=0)
    try:
        writer.execute("BEGIN IMMEDIATE")  # hold the write lock like an in-flight save
        response = client.get(path)
    finally:
        writer.rollback()
        writer.close()

    assert response.status_code == 200, response.text


def test_current_schemas_do_not_trigger_a_table_rebuild(tmp_path, monkeypatch):
    from backend.app import bug_report_store, test_case_store

    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "schema.sqlite3"))
    cases = test_case_store._connect()
    bugs = bug_report_store._connect()
    try:
        assert test_case_store._requires_case_status_migration(cases) is False
        assert bug_report_store._requires_lifecycle_migration(bugs) is False
    finally:
        cases.close()
        bugs.close()


def test_legacy_status_constraints_still_trigger_migration(tmp_path):
    from backend.app import bug_report_store, test_case_store

    connection = sqlite3.connect(tmp_path / "legacy.sqlite3")
    connection.row_factory = sqlite3.Row
    connection.execute(
        "CREATE TABLE test_cases (status TEXT CHECK (status IN ('Not Executed', 'Pass', 'Fail')))"
    )
    connection.execute(
        "CREATE TABLE bug_reports (status TEXT CHECK (status IN ('Draft', 'Open', 'Resolved')))"
    )
    try:
        assert test_case_store._requires_case_status_migration(connection) is True
        assert bug_report_store._requires_lifecycle_migration(connection) is True
    finally:
        connection.close()
