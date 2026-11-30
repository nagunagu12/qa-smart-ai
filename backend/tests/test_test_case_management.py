import sqlite3
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    database_path = tmp_path / "test-cases.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(database_path))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as test_client:
        yield test_client


def valid_case(**overrides):
    case = {
        "test_case_id": "TC-MANUAL-001",
        "module_name": "Checkout",
        "test_scenario": "Valid card payment",
        "test_case_title": "A valid card completes payment",
        "test_case_description": "Verify a customer can complete a card payment.",
        "preconditions": "A signed-in customer has a valid card.",
        "test_steps": "1. Add a valid card.\n2. Submit payment.",
        "test_data": "Card fixture: valid",
        "expected_result": "The payment succeeds and a receipt appears.",
        "actual_result": "",
        "testing_type": "Functional",
        "priority": "High",
        "status": "Not Executed",
    }
    return {**case, **overrides}


def test_create_read_update_archive_restore_and_persist_test_case(client):
    created = client.post("/api/v1/test-cases", json=valid_case())

    assert created.status_code == 201
    result = created.json()
    assert result["test_case_id"] == "TC-MANUAL-001"
    assert result["actual_result"] == ""
    assert result["status"] == "Not Executed"
    assert result["created_at"]
    assert result["updated_at"]

    fetched = client.get("/api/v1/test-cases/TC-MANUAL-001")
    assert fetched.status_code == 200
    assert fetched.json()["test_case_description"] == valid_case()["test_case_description"]

    updated = client.put(
        "/api/v1/test-cases/TC-MANUAL-001",
        json=valid_case(test_case_title="Updated payment test", priority="Low"),
    )
    assert updated.status_code == 200
    assert updated.json()["test_case_title"] == "Updated payment test"
    assert updated.json()["priority"] == "Low"
    assert updated.json()["created_at"] == result["created_at"]
    assert updated.json()["updated_at"] >= result["updated_at"]

    listed = client.get("/api/v1/test-cases")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["test_case_title"] == "Updated payment test"

    archived = client.delete("/api/v1/test-cases/TC-MANUAL-001")
    assert archived.status_code == 204
    assert client.get("/api/v1/test-cases/TC-MANUAL-001").json()["is_archived"] is True
    assert client.get("/api/v1/test-cases/manage").json()["total"] == 0
    archived_list = client.get(
        "/api/v1/test-cases/manage",
        params={"archived": True},
    )
    assert archived_list.json()["total"] == 1
    assert client.post("/api/v1/test-cases/TC-MANUAL-001/restore").status_code == 204
    assert client.get("/api/v1/test-cases/manage").json()["total"] == 1


def test_duplicate_ids_are_rejected_case_insensitively(client):
    assert client.post("/api/v1/test-cases", json=valid_case()).status_code == 201
    duplicate = client.post(
        "/api/v1/test-cases",
        json=valid_case(test_case_id="tc-manual-001"),
    )

    assert duplicate.status_code == 409
    assert client.get("/api/v1/test-cases").json()[0]["test_case_id"] == "TC-MANUAL-001"


def test_ai_bulk_save_cannot_create_case_insensitive_duplicate(client):
    created = client.post("/api/v1/test-cases", json=valid_case())
    generated = {
        **valid_case(test_case_id="tc-manual-001"),
        "module_name": "Generated duplicate",
    }

    assert created.status_code == 201
    response = client.post(
        "/api/v1/test-cases/bulk",
        json={"test_cases": [generated]},
    )

    assert response.status_code == 409
    assert response.json()["detail"] == "A test case with this ID already exists."
    assert len(client.get("/api/v1/test-cases").json()) == 1


@pytest.mark.parametrize(
    "overrides",
    [
        {"test_case_id": "  "},
        {"module_name": ""},
        {"test_scenario": " "},
        {"test_case_title": ""},
        {"test_case_description": ""},
        {"test_steps": ""},
        {"expected_result": ""},
        {"testing_type": "Security"},
        {"priority": "Urgent"},
        {"actual_result": "Passed"},
        {"status": "Passed"},
        {"unexpected": "field"},
    ],
)
def test_create_rejects_missing_invalid_or_execution_values(client, overrides):
    response = client.post("/api/v1/test-cases", json=valid_case(**overrides))

    assert response.status_code == 422
    assert client.get("/api/v1/test-cases").json() == []


def test_list_search_filter_and_pagination(client):
    cases = [
        valid_case(
            test_case_id="TC-CHECKOUT-01",
            module_name="Checkout",
            testing_type="Functional",
            priority="High",
        ),
        valid_case(
            test_case_id="TC-LOGIN-02",
            module_name="Authentication",
            test_case_title="Invalid password is rejected",
            testing_type="Negative",
            priority="Low",
        ),
        valid_case(
            test_case_id="TC-CHECKOUT-03",
            module_name="Checkout",
            test_case_title="Payment amount boundary is checked",
            testing_type="Boundary",
            priority="Medium",
        ),
    ]
    for case in cases:
        assert client.post("/api/v1/test-cases", json=case).status_code == 201

    filtered = client.get(
        "/api/v1/test-cases/manage",
        params={"q": "checkout", "module": "Checkout", "page": 1, "page_size": 1},
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 2
    assert len(filtered.json()["items"]) == 1
    assert filtered.json()["page"] == 1

    second_page = client.get(
        "/api/v1/test-cases/manage",
        params={"module": "Checkout", "page": 2, "page_size": 1},
    )
    assert second_page.json()["total"] == 2
    assert second_page.json()["items"][0]["test_case_id"] != filtered.json()["items"][0]["test_case_id"]

    by_type = client.get(
        "/api/v1/test-cases/manage",
        params={"testing_type": "Negative", "priority": "Low"},
    )
    assert by_type.json()["total"] == 1
    assert by_type.json()["items"][0]["test_case_id"] == "TC-LOGIN-02"


def test_management_routes_reject_missing_records_and_id_changes(client):
    assert client.get("/api/v1/test-cases/TC-MISSING").status_code == 404
    assert client.put(
        "/api/v1/test-cases/TC-MISSING",
        json=valid_case(test_case_id="TC-OTHER"),
    ).status_code == 400
    assert client.put(
        "/api/v1/test-cases/TC-MISSING",
        json=valid_case(test_case_id="TC-MISSING"),
    ).status_code == 404
    assert client.delete("/api/v1/test-cases/TC-MISSING").status_code == 404


def test_export_returns_all_matching_cases_not_only_a_page(client):
    for index in range(11):
        created = client.post(
            "/api/v1/test-cases",
            json=valid_case(
                test_case_id=f"TC-EXPORT-{index:02}",
                module_name="Export suite",
            ),
        )
        assert created.status_code == 201

    page = client.get(
        "/api/v1/test-cases/manage",
        params={"module": "Export suite", "page": 1, "page_size": 10},
    )
    export = client.get(
        "/api/v1/test-cases/export",
        params={"module": "Export suite"},
    )

    assert len(page.json()["items"]) == 10
    assert len(export.json()) == 11
    assert {case["test_case_id"] for case in export.json()} == {
        f"TC-EXPORT-{index:02}" for index in range(11)
    }


def test_ai_saved_cases_appear_in_management_with_generator_values(client):
    generated = client.post(
        "/api/v1/ai/test-cases/generate",
        json={
            "feature_name": "Password reset",
            "feature_description": "A user can request a password reset.",
            "acceptance_criteria": "A registered user gets a reset email.",
            "testing_type": "Negative",
            "number_of_cases": 1,
        },
    ).json()["test_cases"][0]
    saved = client.post(
        "/api/v1/test-cases/bulk",
        json={"test_cases": [generated]},
    )
    listed = client.get("/api/v1/test-cases/manage")

    assert saved.status_code == 200
    assert listed.json()["total"] == 1
    test_case = listed.json()["items"][0]
    assert test_case["test_case_id"] == generated["test_case_id"]
    assert test_case["test_case_description"] == "A user can request a password reset."
    assert test_case["testing_type"] == "Negative"
    assert test_case["actual_result"] == ""
    assert test_case["status"] == "Not Executed"


@pytest.mark.sqlite_only  # inspects SQLite schema/files directly
def test_existing_database_schema_is_migrated_without_losing_cases(
    tmp_path, monkeypatch
):
    database_path = tmp_path / "existing.sqlite3"
    connection = sqlite3.connect(database_path)
    connection.execute(
        """
        CREATE TABLE test_cases (
            test_case_id TEXT PRIMARY KEY,
            module_name TEXT NOT NULL,
            test_scenario TEXT NOT NULL,
            test_case_title TEXT NOT NULL,
            preconditions TEXT NOT NULL,
            test_steps TEXT NOT NULL,
            test_data TEXT NOT NULL,
            expected_result TEXT NOT NULL,
            actual_result TEXT NOT NULL DEFAULT '',
            priority TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Not Executed',
            created_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        INSERT INTO test_cases (
            test_case_id, module_name, test_scenario, test_case_title,
            preconditions, test_steps, test_data, expected_result,
            actual_result, priority, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "TC-LEGACY-1",
            "Legacy module",
            "Legacy scenario",
            "Existing title",
            "Existing precondition",
            "Existing steps",
            "Existing data",
            "Existing expectation",
            "",
            "Medium",
            "Not Executed",
            "2026-01-01T00:00:00+00:00",
        ),
    )
    connection.commit()
    connection.close()

    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(database_path))
    with TestClient(app) as client:
        response = client.get("/api/v1/test-cases/manage")

    assert response.status_code == 200
    case = response.json()["items"][0]
    assert case["test_case_id"] == "TC-LEGACY-1"
    assert case["test_case_title"] == "Existing title"
    assert case["test_case_description"] == ""
    assert case["testing_type"] == "Functional"
    assert datetime.fromisoformat(case["created_at"]) == datetime(
        2026, 1, 1, tzinfo=timezone.utc
    )
    assert case["updated_at"] == case["created_at"]
