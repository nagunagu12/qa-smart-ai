import sqlite3
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    database_path = tmp_path / "test-executions.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(database_path))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as test_client:
        yield test_client


def valid_case(**overrides):
    case = {
        "test_case_id": "TC-EXEC-001",
        "module_name": "Authentication",
        "test_scenario": "Valid sign-in",
        "test_case_title": "A valid user signs in",
        "test_case_description": "Verify account access.",
        "preconditions": "A registered account is available.",
        "test_steps": "1. Enter credentials.\n2. Submit the form.",
        "test_data": "Synthetic account fixture.",
        "expected_result": "The user reaches the landing page.",
        "actual_result": "",
        "testing_type": "Functional",
        "priority": "High",
        "status": "Not Executed",
    }
    return {**case, **overrides}


def valid_execution(**overrides):
    execution = {
        "status": "Pass",
        "actual_result": "The user reached the landing page.",
        "observation": "The welcome heading was visible.",
        "execution_notes": "Synthetic verification run.",
        "tester_name": "QA Tester",
        "environment": "QA",
        "evidence": "Synthetic reference: local-run-001",
    }
    return {**execution, **overrides}


def create_case(client):
    response = client.post("/api/v1/test-cases", json=valid_case())
    assert response.status_code == 201
    return response.json()


def test_execution_history_preserves_pass_fail_pass_transitions(client):
    create_case(client)
    pass_one = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(),
    )
    fail = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(
            status="Fail",
            actual_result="The confirmation was not displayed.",
            evidence="Synthetic reference: local-run-002",
        ),
    )
    pass_two = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(
            actual_result="The user reached the landing page on retest.",
            evidence="Synthetic reference: local-run-003",
        ),
    )

    assert [pass_one.status_code, fail.status_code, pass_two.status_code] == [201, 201, 201]
    latest = client.get("/api/v1/test-cases/TC-EXEC-001")
    assert latest.json()["status"] == "Pass"
    assert latest.json()["actual_result"] == "The user reached the landing page on retest."
    assert latest.json()["is_archived"] is False

    history = client.get("/api/v1/test-cases/TC-EXEC-001/executions")
    assert history.status_code == 200
    assert history.json()["total"] == 3
    assert [item["status"] for item in history.json()["items"]] == [
        "Pass",
        "Fail",
        "Pass",
    ]
    assert history.json()["items"][1]["actual_result"] == "The confirmation was not displayed."
    assert history.json()["items"][1]["test_case_snapshot"]["test_case_title"] == "A valid user signs in"
    assert all(item["execution_id"] for item in history.json()["items"])
    assert all(datetime.fromisoformat(item["executed_at"]) for item in history.json()["items"])


def test_case_edit_and_ai_resave_preserve_latest_result_and_history_snapshot(client):
    create_case(client)
    recorded = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(),
    )
    updated = client.put(
        "/api/v1/test-cases/TC-EXEC-001",
        json=valid_case(test_case_title="Edited title after execution"),
    )
    saved = client.post(
        "/api/v1/test-cases/bulk",
        json={
            "test_cases": [
                valid_case(test_case_title="AI-resaved title after execution"),
            ],
        },
    )

    assert recorded.status_code == 201
    assert updated.status_code == 200
    assert saved.status_code == 200
    latest = client.get("/api/v1/test-cases/TC-EXEC-001").json()
    history = client.get("/api/v1/test-cases/TC-EXEC-001/executions").json()
    assert latest["test_case_title"] == "AI-resaved title after execution"
    assert latest["status"] == "Pass"
    assert latest["actual_result"] == valid_execution()["actual_result"]
    assert history["items"][0]["test_case_snapshot"]["test_case_title"] == "A valid user signs in"


@pytest.mark.parametrize(
    "overrides",
    [
        {"status": "Not Executed"},
        {"status": "Unknown"},
        {"actual_result": ""},
        {"actual_result": "   "},
        {"tester_name": ""},
        {"environment": "Staging"},
        {"evidence": ""},
    ],
)
def test_execution_rejects_missing_result_metadata_or_evidence(client, overrides):
    create_case(client)
    response = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(**overrides),
    )

    assert response.status_code == 422
    case = client.get("/api/v1/test-cases/TC-EXEC-001").json()
    assert case["status"] == "Not Executed"
    assert case["actual_result"] == ""
    assert client.get("/api/v1/test-cases/TC-EXEC-001/executions").json()["total"] == 0


@pytest.mark.parametrize("status", ["Pass", "Fail", "Blocked", "UTR"])
def test_all_supported_completed_outcomes_are_recorded(client, status):
    create_case(client)
    response = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(status=status),
    )

    assert response.status_code == 201
    assert response.json()["status"] == status
    assert response.json()["actual_result"] == valid_execution()["actual_result"]
    assert response.json()["tester_name"] == "QA Tester"
    assert response.json()["environment"] == "QA"
    assert response.json()["evidence"] == "Synthetic reference: local-run-001"


def test_archived_cases_retain_history_and_cannot_be_executed(client):
    create_case(client)
    completed = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(status="Fail"),
    )
    archived = client.post("/api/v1/test-cases/TC-EXEC-001/archive")
    blocked = client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(),
    )
    history = client.get("/api/v1/test-cases/TC-EXEC-001/executions")
    restored = client.post("/api/v1/test-cases/TC-EXEC-001/restore")

    assert completed.status_code == 201
    assert archived.status_code == 204
    assert blocked.status_code == 409
    assert history.json()["total"] == 1
    assert history.json()["items"][0]["status"] == "Fail"
    assert restored.status_code == 204
    assert client.get("/api/v1/test-cases/TC-EXEC-001").json()["status"] == "Fail"


def test_execution_search_filter_pagination_and_export(client):
    create_case(client)
    client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(status="Pass"),
    )
    client.post(
        "/api/v1/test-cases/TC-EXEC-001/executions",
        json=valid_execution(
            status="UTR",
            actual_result="Unable to reproduce with the provided synthetic test data.",
            evidence="Synthetic reference: local-run-002",
        ),
    )

    filtered = client.get(
        "/api/v1/executions/manage",
        params={"q": "valid user", "status": "UTR", "environment": "QA"},
    )
    exported = client.get(
        "/api/v1/executions/export",
        params={"status": "UTR", "environment": "QA"},
    )

    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["status"] == "UTR"
    assert len(exported.json()) == 1


def test_execution_and_test_case_commit_atomically(client, monkeypatch):
    create_case(client)
    def fail_latest_status(*_args, **_kwargs):
        raise sqlite3.OperationalError("synthetic write failure")

    monkeypatch.setattr(
        "backend.app.execution_store._update_test_case_latest_result",
        fail_latest_status,
    )
    with pytest.raises(sqlite3.OperationalError, match="synthetic write failure"):
        from backend.app.execution_store import record_execution
        from backend.app.execution_schemas import ExecutionCreate

        record_execution("TC-EXEC-001", ExecutionCreate.model_validate(valid_execution()))

    assert client.get("/api/v1/test-cases/TC-EXEC-001").json()["status"] == "Not Executed"
    assert client.get("/api/v1/test-cases/TC-EXEC-001/executions").json()["total"] == 0


@pytest.mark.sqlite_only  # inspects SQLite schema/files directly
def test_existing_not_executed_database_migrates_without_losing_case(tmp_path, monkeypatch):
    database_path = tmp_path / "module-4.sqlite3"
    connection = sqlite3.connect(database_path)
    connection.execute(
        """
        CREATE TABLE test_cases (
            test_case_id TEXT PRIMARY KEY,
            module_name TEXT NOT NULL,
            test_scenario TEXT NOT NULL,
            test_case_title TEXT NOT NULL,
            test_case_description TEXT NOT NULL DEFAULT '',
            preconditions TEXT NOT NULL,
            test_steps TEXT NOT NULL,
            test_data TEXT NOT NULL,
            expected_result TEXT NOT NULL,
            actual_result TEXT NOT NULL DEFAULT '',
            testing_type TEXT NOT NULL DEFAULT 'Functional',
            priority TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Not Executed' CHECK (status = 'Not Executed'),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        INSERT INTO test_cases (
            test_case_id, module_name, test_scenario, test_case_title,
            test_case_description, preconditions, test_steps, test_data,
            expected_result, actual_result, testing_type, priority, status,
            created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "TC-OLD-001",
            "Legacy",
            "Existing case",
            "Existing title",
            "Existing description",
            "Existing precondition",
            "Existing steps",
            "Existing data",
            "Existing expectation",
            "",
            "Functional",
            "Medium",
            "Not Executed",
            "2026-01-01T00:00:00+00:00",
            "2026-01-01T00:00:00+00:00",
        ),
    )
    connection.commit()
    connection.close()

    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(database_path))
    with TestClient(app) as test_client:
        legacy = test_client.get("/api/v1/test-cases/TC-OLD-001")
        recorded = test_client.post(
            "/api/v1/test-cases/TC-OLD-001/executions",
            json=valid_execution(),
        )

    assert legacy.status_code == 200
    assert legacy.json()["test_case_title"] == "Existing title"
    assert recorded.status_code == 201
    assert recorded.json()["status"] == "Pass"
