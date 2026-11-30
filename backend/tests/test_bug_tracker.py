from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "bug-tracker.sqlite3"))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as test_client:
        yield test_client


def bug_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "project_name": "QA Smart AI",
        "module_name": "Checkout",
        "bug_title": "Checkout shows a stale total",
        "bug_description": "The total remains unchanged after removing an item.",
        "preconditions": "A cart contains two items.",
        "steps_to_reproduce": "Remove one item from the cart.",
        "test_data": "Synthetic cart with two items.",
        "expected_result": "The total reflects the remaining item.",
        "actual_result": "The original total remains visible.",
        "observation": "The value changes only after refreshing.",
        "severity": "High",
        "priority": "P1",
        "status": "Open",
        "reproducibility": "Not Verified",
        "environment": "QA",
        "evidence": "Synthetic evidence reference: QA-DEMO-1",
        "business_impact": "A user may see an incorrect total.",
        "load_id": "",
        "campaign_id": "",
        "linked_test_case_id": None,
        "linked_execution_id": None,
        "reported_by": "QA Tester",
        "assigned_to": "",
        "resolution_notes": "",
    }
    payload.update(overrides)
    return payload


def create_bug(client: TestClient, **overrides: object) -> dict[str, object]:
    response = client.post("/api/v1/bugs/manual", json=bug_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def transition(client: TestClient, bug_id: str, status: str) -> dict[str, object]:
    response = client.post(
        f"/api/v1/bugs/{bug_id}/transition",
        json={"status": status, "changed_by": "QA Tester", "notes": "Synthetic verification"},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_create_edit_and_persist_bug_and_filter_results(client: TestClient) -> None:
    bug = create_bug(client)
    bug_id = bug["bug_id"]

    updated = bug_payload(bug_title="Corrected checkout total title")
    updated.pop("status")
    response = client.put(f"/api/v1/bugs/{bug_id}", json=updated)
    assert response.status_code == 200
    assert response.json()["bug_title"] == "Corrected checkout total title"

    response = client.get(
        "/api/v1/bugs/manage",
        params={"q": "Corrected checkout", "module": "Checkout", "severity": "High", "page": 1},
    )
    assert response.status_code == 200
    assert [row["bug_id"] for row in response.json()["items"]] == [bug_id]
    assert client.get(f"/api/v1/bugs/{bug_id}").json()["bug_title"] == "Corrected checkout total title"


def test_status_history_requires_passing_evidenced_retest_before_close(client: TestClient) -> None:
    bug = create_bug(client)
    bug_id = bug["bug_id"]
    transition(client, bug_id, "In Progress")
    transition(client, bug_id, "Fixed")
    transition(client, bug_id, "Retest")

    response = client.post(
        f"/api/v1/bugs/{bug_id}/transition",
        json={"status": "Closed", "changed_by": "QA Tester"},
    )
    assert response.status_code == 409

    response = client.post(
        f"/api/v1/bugs/{bug_id}/retests",
        json={
            "result": "Pass",
            "actual_result": "Synthetic retest confirms the corrected total.",
            "tester_name": "QA Tester",
            "environment": "QA",
            "evidence": "Synthetic evidence reference: RETEST-PASS-1",
        },
    )
    assert response.status_code == 201
    assert response.json()["retest_result"] == "Pass"
    assert client.get(f"/api/v1/bugs/{bug_id}").json()["status"] == "Retest"

    transition(client, bug_id, "Closed")
    detail = client.get(f"/api/v1/bugs/{bug_id}").json()
    assert detail["status"] == "Closed"
    assert [item["to_status"] for item in detail["status_history"]] == [
        "Open",
        "In Progress",
        "Fixed",
        "Retest",
        "Closed",
    ]


def test_failed_retest_reopens_bug_without_overwriting_history(client: TestClient) -> None:
    bug = create_bug(client)
    bug_id = bug["bug_id"]
    transition(client, bug_id, "In Progress")
    transition(client, bug_id, "Fixed")
    transition(client, bug_id, "Retest")

    for result, evidence in (
        ("Fail", "Synthetic evidence reference: RETEST-FAIL-1"),
        ("Pass", "Synthetic evidence reference: RETEST-PASS-2"),
    ):
        response = client.post(
            f"/api/v1/bugs/{bug_id}/retests",
            json={
                "result": result,
                "actual_result": f"Synthetic {result.lower()} retest result.",
                "tester_name": "QA Tester",
                "environment": "QA",
                "evidence": evidence,
            },
        )
        assert response.status_code == 201

        if result == "Fail":
            assert response.json()["status"] == "Reopened"
            transition(client, bug_id, "In Progress")
            transition(client, bug_id, "Fixed")
            transition(client, bug_id, "Retest")

    detail = client.get(f"/api/v1/bugs/{bug_id}").json()
    assert detail["status"] == "Retest"
    assert [record["result"] for record in detail["retests"]] == ["Fail", "Pass"]
    assert [record["evidence"] for record in detail["retests"]] == [
        "Synthetic evidence reference: RETEST-FAIL-1",
        "Synthetic evidence reference: RETEST-PASS-2",
    ]


def test_archive_restore_and_summary_use_database_records(client: TestClient) -> None:
    first = create_bug(client)
    second = create_bug(client, status="Draft", module_name="Login")

    summary = client.get("/api/v1/bugs/summary").json()
    assert summary == {"total_bugs": 2, "open_bugs": 1, "in_progress_bugs": 0, "closed_bugs": 0}

    response = client.post(f"/api/v1/bugs/{first['bug_id']}/archive")
    assert response.status_code == 200
    assert client.get("/api/v1/bugs/summary").json()["total_bugs"] == 1
    assert client.get("/api/v1/bugs/manage", params={"archived": True}).json()["total"] == 1

    response = client.post(f"/api/v1/bugs/{first['bug_id']}/restore")
    assert response.status_code == 200
    assert client.get("/api/v1/bugs/summary").json()["total_bugs"] == 2
    assert client.get(f"/api/v1/bugs/{second['bug_id']}").status_code == 200


def test_export_contains_saved_fields(client: TestClient) -> None:
    bug = create_bug(client)
    response = client.get("/api/v1/bugs/export")
    assert response.status_code == 200
    exported = next(row for row in response.json() if row["bug_id"] == bug["bug_id"])
    assert exported["linked_execution_id"] is None
    assert exported["actual_result"] == "The original total remains visible."
    assert "created_at" in exported and "updated_at" in exported


def test_ai_saved_draft_is_visible_in_tracker_without_invented_evidence(client: TestClient) -> None:
    generated = client.post(
        "/api/v1/ai/bug-reports/generate",
        json={
            "project_name": "QA Smart AI",
            "module_name": "Checkout",
            "environment": "QA",
            "bug_description": "Synthetic issue: the cart total does not refresh.",
            "steps_to_reproduce": "Remove a cart item.",
            "expected_result": "The total updates.",
            "actual_result": "The old total remains.",
            "evidence": "",
        },
    )
    assert generated.status_code == 200
    report = generated.json()["bug_report"]
    assert report["status"] == "Draft"
    assert report["reproducibility"] == "Not Verified"
    assert report["evidence"] == ""

    saved = client.post("/api/v1/bugs", json={"bug_report": report})
    assert saved.status_code == 200
    listed = client.get("/api/v1/bugs/manage")
    assert listed.status_code == 200
    record = listed.json()["items"][0]
    assert record["bug_id"] == report["bug_id"]
    assert record["status"] == "Draft"
    assert record["actual_result"] == "The old total remains."
    assert record["evidence"] == ""
    assert record["linked_execution_id"] is None


def test_failed_execution_can_be_linked_without_changing_execution_history(client: TestClient) -> None:
    test_case = {
        "test_case_id": "TC-CHECKOUT-03",
        "module_name": "Checkout",
        "test_scenario": "Remove one cart item",
        "test_case_title": "Cart total recalculates",
        "test_case_description": "Verify the cart total after removal.",
        "preconditions": "A synthetic cart contains two items.",
        "test_steps": "Remove an item.",
        "test_data": "Synthetic two-item cart.",
        "expected_result": "The total reflects the remaining item.",
        "actual_result": "",
        "testing_type": "Functional",
        "priority": "High",
        "status": "Not Executed",
    }
    assert client.post("/api/v1/test-cases", json=test_case).status_code == 201
    failed = client.post(
        "/api/v1/test-cases/TC-CHECKOUT-03/executions",
        json={
            "status": "Fail",
            "actual_result": "The previous total remains.",
            "observation": "The value changes only after refresh.",
            "execution_notes": "Synthetic run.",
            "tester_name": "QA Tester",
            "environment": "QA",
            "evidence": "Synthetic execution reference: EXEC-FAIL-1",
        },
    )
    assert failed.status_code == 201
    execution_id = failed.json()["execution_id"]

    bug = create_bug(
        client,
        linked_test_case_id="TC-CHECKOUT-03",
        linked_execution_id=execution_id,
        actual_result="The previous total remains.",
        evidence="Synthetic execution reference: EXEC-FAIL-1",
    )
    detail = client.get(f"/api/v1/bugs/{bug['bug_id']}").json()
    assert detail["linked_test_case_id"] == "TC-CHECKOUT-03"
    assert detail["linked_execution_id"] == execution_id
    assert detail["execution_links"][0]["relation_type"] == "initial"
    history = client.get("/api/v1/test-cases/TC-CHECKOUT-03/executions").json()
    assert history["total"] == 1
    assert history["items"][0]["status"] == "Fail"
    assert history["items"][0]["actual_result"] == "The previous total remains."


def test_linking_nonfailed_execution_or_mismatched_case_is_rejected(client: TestClient) -> None:
    test_case = {
        "test_case_id": "TC-CHECKOUT-04",
        "module_name": "Checkout",
        "test_scenario": "Open cart",
        "test_case_title": "Cart opens",
        "test_case_description": "Verify cart opens.",
        "preconditions": "A synthetic cart exists.",
        "test_steps": "Open the cart.",
        "test_data": "Synthetic cart.",
        "expected_result": "The cart opens.",
        "actual_result": "",
        "testing_type": "Functional",
        "priority": "Medium",
        "status": "Not Executed",
    }
    assert client.post("/api/v1/test-cases", json=test_case).status_code == 201
    passed = client.post(
        "/api/v1/test-cases/TC-CHECKOUT-04/executions",
        json={
            "status": "Pass",
            "actual_result": "The cart opened.",
            "tester_name": "QA Tester",
            "environment": "QA",
            "evidence": "Synthetic reference: EXEC-PASS-1",
        },
    )
    assert passed.status_code == 201

    nonfailed = client.post(
        "/api/v1/bugs/manual",
        json=bug_payload(
            linked_test_case_id="TC-CHECKOUT-04",
            linked_execution_id=passed.json()["execution_id"],
        ),
    )
    assert nonfailed.status_code == 409


def test_bug_id_uniqueness_is_enforced_by_sqlite(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.app import bug_tracker_store

    monkeypatch.setattr(bug_tracker_store.secrets, "token_hex", lambda _bytes: "DUPLICATE")
    assert client.post("/api/v1/bugs/manual", json=bug_payload()).status_code == 201
    duplicate = client.post("/api/v1/bugs/manual", json=bug_payload())
    assert duplicate.status_code == 409


def test_invalid_manual_bug_and_incomplete_retest_are_rejected(client: TestClient) -> None:
    invalid_bug = bug_payload(bug_title=" ")
    assert client.post("/api/v1/bugs/manual", json=invalid_bug).status_code == 422

    bug = create_bug(client)
    transition(client, bug["bug_id"], "In Progress")
    transition(client, bug["bug_id"], "Fixed")
    transition(client, bug["bug_id"], "Retest")
    response = client.post(
        f"/api/v1/bugs/{bug['bug_id']}/retests",
        json={
            "result": "Pass",
            "actual_result": "Observed the expected total.",
            "tester_name": "QA Tester",
            "environment": "QA",
            "evidence": "",
        },
    )
    assert response.status_code == 422


@pytest.mark.sqlite_only  # inspects SQLite schema/files directly
def test_existing_legacy_bug_report_is_preserved_by_migration(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    database_path = tmp_path / "legacy.sqlite3"
    connection = sqlite3.connect(database_path)
    connection.execute(
        """
        CREATE TABLE bug_reports (
            bug_id TEXT PRIMARY KEY,
            project_name TEXT NOT NULL,
            module TEXT NOT NULL,
            environment TEXT NOT NULL,
            bug_description TEXT NOT NULL,
            steps_to_reproduce TEXT NOT NULL,
            expected_result TEXT NOT NULL,
            actual_result TEXT NOT NULL,
            transcript_or_evidence TEXT NOT NULL,
            load_id TEXT NOT NULL,
            campaign_id TEXT NOT NULL,
            bug_title TEXT NOT NULL,
            preconditions TEXT NOT NULL,
            severity TEXT NOT NULL,
            priority TEXT NOT NULL,
            reproducibility TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('Draft', 'Open', 'In Progress', 'Resolved', 'Closed')),
            evidence TEXT NOT NULL,
            business_impact TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        INSERT INTO bug_reports VALUES (
            'BUG-LEGACY-1', 'QA Smart AI', 'Login', 'QA', 'Legacy description',
            'Legacy steps', 'Legacy expected', 'Legacy actual', 'Legacy transcript',
            'LOAD-1', 'CAMP-1', 'Legacy bug title', 'Legacy preconditions', 'Medium',
            'P2', 'Not Verified', 'Resolved', 'Legacy evidence', 'Legacy impact',
            '2024-01-02T03:04:05+00:00'
        )
        """
    )
    connection.commit()
    connection.close()

    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(database_path))
    with TestClient(app) as test_client:
        response = test_client.get("/api/v1/bugs/manage")
        assert response.status_code == 200
        migrated = test_client.get("/api/v1/bugs/BUG-LEGACY-1")

    assert migrated.status_code == 200
    record = migrated.json()
    assert record["bug_id"] == "BUG-LEGACY-1"
    assert record["status"] == "Resolved"
    assert record["bug_title"] == "Legacy bug title"
    assert record["created_at"] == "2024-01-02T03:04:05+00:00"
    assert record["updated_at"] == "2024-01-02T03:04:05+00:00"
