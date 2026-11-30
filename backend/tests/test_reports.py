from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch) -> TestClient:
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "reports.sqlite3"))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as test_client:
        yield test_client


def case_payload(test_case_id: str, module_name: str = "Checkout") -> dict[str, object]:
    return {
        "test_case_id": test_case_id,
        "module_name": module_name,
        "test_scenario": "Submit a synthetic checkout",
        "test_case_title": f"Checkout report case {test_case_id}",
        "test_case_description": "Synthetic report fixture.",
        "preconditions": "Synthetic cart is ready.",
        "test_steps": "1. Submit the cart.",
        "test_data": "Synthetic cart data.",
        "expected_result": "The order confirmation is shown.",
        "actual_result": "",
        "testing_type": "Functional",
        "priority": "High",
        "status": "Not Executed",
    }


def create_case(
    client: TestClient,
    test_case_id: str,
    module_name: str = "Checkout",
) -> dict[str, object]:
    response = client.post(
        "/api/v1/test-cases",
        json=case_payload(test_case_id, module_name),
    )
    assert response.status_code == 201, response.text
    return response.json()


def record_execution(
    client: TestClient,
    test_case_id: str,
    status: str,
    suffix: str,
) -> dict[str, object]:
    response = client.post(
        f"/api/v1/test-cases/{test_case_id}/executions",
        json={
            "status": status,
            "actual_result": f"Synthetic {status.lower()} result {suffix}.",
            "tester_name": "Synthetic Tester",
            "environment": "QA",
            "evidence": f"Synthetic evidence ref {suffix}.",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def create_bug(
    client: TestClient,
    *,
    project_name: str = "Synthetic Reports",
    module_name: str = "Checkout",
    bug_title: str = "Synthetic report bug",
    severity: str = "High",
    priority: str = "P1",
    status: str = "Open",
) -> dict[str, object]:
    response = client.post(
        "/api/v1/bugs/manual",
        json={
            "project_name": project_name,
            "module_name": module_name,
            "bug_title": bug_title,
            "bug_description": "Synthetic report bug description.",
            "preconditions": "Synthetic fixture.",
            "steps_to_reproduce": "Repeat the synthetic action.",
            "test_data": "Synthetic data.",
            "expected_result": "Expected synthetic behavior.",
            "actual_result": "Observed synthetic behavior.",
            "observation": "Synthetic observation.",
            "severity": severity,
            "priority": priority,
            "status": status,
            "reproducibility": "Not Verified",
            "environment": "QA",
            "evidence": "Sensitive synthetic evidence token.",
            "business_impact": "Synthetic impact.",
            "load_id": "",
            "campaign_id": "",
            "linked_test_case_id": None,
            "linked_execution_id": None,
            "reported_by": "Synthetic Tester",
            "assigned_to": "Synthetic Assignee",
            "resolution_notes": "",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def save_voice_analysis(
    client: TestClient,
    call_id: str,
    *,
    project_name: str = "Synthetic Reports",
    review: bool = False,
    severity: str | None = None,
    priority: str | None = None,
) -> dict[str, object]:
    draft_response = client.post(
        "/api/v1/voice-analyses/analyze",
        json={
            "project_name": project_name,
            "campaign_name": "Synthetic campaign",
            "call_id": call_id,
            "call_date": date.today().isoformat(),
            "language": "English",
            "test_scenario": "Verify a synthetic call.",
            "expected_behavior_or_business_rules": "Only synthetic rules apply.",
            "transcript": "Synthetic transcript with private evidence marker.",
            "additional_qa_notes": "Synthetic notes.",
        },
    )
    assert draft_response.status_code == 200, draft_response.text
    draft = draft_response.json()
    if severity:
        draft["result"]["suggested_severity"] = severity
    if priority:
        draft["result"]["suggested_priority"] = priority
    save_response = client.post(
        "/api/v1/voice-analyses",
        json={
            "analysis_id": draft["analysis_id"],
            "call": draft["call"],
            "result": draft["result"],
            "provider": draft["provider"],
            "is_mock": draft["is_mock"],
            "save_transcript": False,
        },
    )
    assert save_response.status_code == 201, save_response.text
    analysis = save_response.json()
    if review:
        review_response = client.post(
            f"/api/v1/voice-analyses/{analysis['analysis_id']}/review",
            json={"reviewed_by": "Synthetic Tester"},
        )
        assert review_response.status_code == 200, review_response.text
        analysis = review_response.json()
    return analysis


def test_empty_reports_return_zero_metrics_and_empty_details(client: TestClient) -> None:
    response = client.get("/api/v1/reports/summary", params={"include_details": "true"})

    assert response.status_code == 200, response.text
    result = response.json()
    assert result["summary"] == {
        "total_test_cases": 0,
        "passed_tests": 0,
        "failed_tests": 0,
        "blocked_tests": 0,
        "not_executed_tests": 0,
        "utr_tests": 0,
        "other_test_statuses": {},
        "total_executions": 0,
        "pass_rate": 0,
        "execution_coverage": 0,
        "total_bugs": 0,
        "open_bugs": 0,
        "in_progress_bugs": 0,
        "closed_bugs": 0,
        "total_voice_analyses": 0,
        "verified_analyses": 0,
        "unverified_analyses": 0,
    }
    assert result["test_cases"] == []
    assert result["executions"] == []
    assert result["bugs"] == []
    assert result["voice_analyses"] == []
    assert result["daily_execution_trend"] == []


def test_latest_test_case_status_is_separate_from_historical_execution_count(
    client: TestClient,
) -> None:
    create_case(client, "TC-REPORT-PASS")
    create_case(client, "TC-REPORT-FAIL")
    create_case(client, "TC-REPORT-UNRUN", "Profile")
    create_case(client, "TC-REPORT-ARCHIVED")
    record_execution(client, "TC-REPORT-PASS", "Pass", "pass-1")
    record_execution(client, "TC-REPORT-PASS", "Fail", "pass-2")
    record_execution(client, "TC-REPORT-PASS", "Pass", "pass-3")
    record_execution(client, "TC-REPORT-FAIL", "Fail", "fail-1")
    record_execution(client, "TC-REPORT-ARCHIVED", "Fail", "archived-1")
    archive_response = client.post(
        "/api/v1/test-cases/TC-REPORT-ARCHIVED/archive"
    )
    assert archive_response.status_code == 204

    response = client.get(
        "/api/v1/reports/summary",
        params={"include_details": "true"},
    )

    assert response.status_code == 200, response.text
    report = response.json()
    assert report["summary"]["total_test_cases"] == 3
    assert report["summary"]["passed_tests"] == 1
    assert report["summary"]["failed_tests"] == 1
    assert report["summary"]["not_executed_tests"] == 1
    assert report["summary"]["total_executions"] == 5
    assert report["summary"]["pass_rate"] == 50
    assert report["summary"]["execution_coverage"] == pytest.approx(66.67)
    assert len(report["executions"]) == 5
    assert next(
        item for item in report["test_cases"]
        if item["test_case_id"] == "TC-REPORT-PASS"
    )["status"] == "Pass"
    assert next(
        item for item in report["executions"]
        if item["test_case_id"] == "TC-REPORT-ARCHIVED"
    )["is_archived"] is True


def test_failed_test_filter_returns_the_same_cases_as_the_failed_summary(
    client: TestClient,
) -> None:
    create_case(client, "TC-REPORT-FAIL-1")
    create_case(client, "TC-REPORT-FAIL-2")
    create_case(client, "TC-REPORT-PASS-1")
    record_execution(client, "TC-REPORT-FAIL-1", "Fail", "fail-1")
    record_execution(client, "TC-REPORT-FAIL-2", "Fail", "fail-2")
    record_execution(client, "TC-REPORT-PASS-1", "Fail", "pass-1")
    record_execution(client, "TC-REPORT-PASS-1", "Pass", "pass-2")

    response = client.get(
        "/api/v1/reports/summary",
        params={"include_details": "true", "test_status": "Fail"},
    )

    assert response.status_code == 200, response.text
    report = response.json()
    assert report["summary"]["failed_tests"] == 2
    assert len(report["test_cases"]) == 2
    assert {item["status"] for item in report["test_cases"]} == {"Fail"}
    assert all(
        item["status"] == "Fail"
        for item in report["test_cases"]
    )


def test_filters_bug_retests_voice_verification_and_csv_privacy(
    client: TestClient,
) -> None:
    create_case(client, "TC-REPORT-FILTER")
    record_execution(client, "TC-REPORT-FILTER", "Fail", "filtered")
    bug = create_bug(client)
    for next_status in ("In Progress", "Fixed", "Retest"):
        response = client.post(
            f"/api/v1/bugs/{bug['bug_id']}/transition",
            json={"status": next_status, "changed_by": "Synthetic Tester"},
        )
        assert response.status_code == 200, response.text
    retest_response = client.post(
        f"/api/v1/bugs/{bug['bug_id']}/retests",
        json={
            "result": "Fail",
            "actual_result": "Synthetic fail retest.",
            "tester_name": "Synthetic Tester",
            "environment": "QA",
            "evidence": "Sensitive synthetic retest evidence token.",
        },
    )
    assert retest_response.status_code == 201, retest_response.text
    verified = save_voice_analysis(
        client,
        "CALL-SYNTH-VERIFIED",
        review=True,
        severity="High",
        priority="P1",
    )
    unverified = save_voice_analysis(client, "CALL-SYNTH-UNVERIFIED")

    response = client.get(
        "/api/v1/reports/summary",
        params={
            "include_details": "true",
            "project": "Synthetic Reports",
            "module": "Checkout",
            "test_status": "Fail",
            "bug_status": "open",
            "severity": "High",
            "priority": "P1",
            "tester": "Synthetic Tester",
            "environment": "QA",
        },
    )

    assert response.status_code == 200, response.text
    report = response.json()
    assert report["summary"]["failed_tests"] == 1
    assert report["summary"]["total_bugs"] == 1
    assert report["summary"]["open_bugs"] == 1
    assert len(report["bugs"][0]["retests"]) == 1
    assert report["summary"]["total_voice_analyses"] == 1
    assert report["summary"]["verified_analyses"] == 1
    assert report["summary"]["unverified_analyses"] == 0
    assert (
        report["voice_analyses"][0]["analysis_id"]
        == verified["analysis_id"]
    )
    assert report["voice_analyses"][0]["tester_confirmed_status"] == "Needs Review"

    voice_summary = client.get(
        "/api/v1/reports/summary",
        params={"project": "Synthetic Reports", "include_details": "true"},
    ).json()
    assert voice_summary["summary"]["total_voice_analyses"] == 2
    assert voice_summary["summary"]["verified_analyses"] == 1
    assert voice_summary["summary"]["unverified_analyses"] == 1
    by_id = {item["analysis_id"]: item for item in voice_summary["voice_analyses"]}
    assert by_id[verified["analysis_id"]]["tester_confirmed_status"] == "Needs Review"
    assert by_id[unverified["analysis_id"]]["tester_confirmed_status"] is None

    export = client.get(
        "/api/v1/reports/export.csv",
        params={"report_type": "voice-analyses", "project": "Synthetic Reports"},
    )
    assert export.status_code == 200, export.text
    assert export.headers["content-type"].startswith("text/csv")
    assert export.headers["content-disposition"].startswith("attachment;")
    assert "Report type,voice-analyses" in export.text
    assert "private evidence marker" not in export.text
    assert "Sensitive synthetic evidence token" not in export.text
    assert "Synthetic Tester" not in export.text


def test_report_privacy_preferences_control_evidence_and_names(client: TestClient):
    create_case(client, "TC-REPORT-PRIVACY")
    record_execution(client, "TC-REPORT-PRIVACY", "Fail", "privacy")
    create_bug(client)

    hidden = client.get(
        "/api/v1/reports/summary",
        params={"include_details": "true"},
    ).json()
    assert hidden["test_cases"][0]["tester_name"] == ""
    assert hidden["test_cases"][0]["evidence"] == ""
    assert hidden["bugs"][0]["assigned_to"] == ""
    assert hidden["bugs"][0]["evidence"] == ""
    assert hidden["filter_options"]["testers"] == []

    settings = client.get("/api/v1/settings").json()["settings"]
    settings.update(
        show_evidence_in_reports=True,
        redact_sensitive_information=False,
        exclude_sensitive_from_csv=False,
    )
    assert client.put("/api/v1/settings", json=settings).status_code == 200
    visible = client.get(
        "/api/v1/reports/summary",
        params={"include_details": "true"},
    ).json()
    assert visible["test_cases"][0]["tester_name"] == "Synthetic Tester"
    assert visible["test_cases"][0]["evidence"] == "Synthetic evidence ref privacy."

    export = client.get(
        "/api/v1/reports/export.csv",
        params={"report_type": "test-executions"},
    )
    assert export.status_code == 200
    assert "Synthetic Tester" in export.text


@pytest.mark.parametrize(
    "params",
    [
        {"date_from": "2026-12-01", "date_to": "2026-11-01"},
        {"report_type": "unknown"},
        {"test_status": "Exploded"},
        {"bug_status": "Unknown"},
        {"voice_status": "Maybe"},
        {"report_type": "test-executions", "test_status": "Exploded"},
    ],
)
def test_invalid_report_filters_and_export_types_are_rejected(
    client: TestClient,
    params: dict[str, str],
) -> None:
    path = "/api/v1/reports/export.csv" if "report_type" in params else "/api/v1/reports/summary"
    response = client.get(path, params=params)

    assert response.status_code == 422


def test_bug_csv_escapes_spreadsheet_formulas_and_omits_evidence(client: TestClient):
    create_bug(client, bug_title="=HYPERLINK(\"https://example.invalid\")")

    response = client.get(
        "/api/v1/reports/export.csv",
        params={"report_type": "bug-summary"},
    )

    assert response.status_code == 200
    assert "'=HYPERLINK" in response.text
    assert "Sensitive synthetic evidence token" not in response.text


def test_summary_does_not_repeat_schema_setup_on_every_request(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    import sqlite3

    assert client.get("/api/v1/reports/summary").status_code == 200  # first call sets up tables
    opened = []
    real_connect = sqlite3.connect

    def counting_connect(*args, **kwargs):
        opened.append(args[0] if args else kwargs.get("database"))
        return real_connect(*args, **kwargs)

    monkeypatch.setattr(sqlite3, "connect", counting_connect)
    assert client.get("/api/v1/reports/summary").status_code == 200
    # One connection for settings and one for the report itself.
    assert len(opened) <= 2, opened


def test_summary_recovers_if_the_database_file_is_replaced(
    client: TestClient, tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get("/api/v1/reports/summary").status_code == 200
    # Point at a brand-new, empty database file without restarting the process.
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "replaced.sqlite3"))
    from backend.app import reports_store

    reports_store._initialized_sources.add(str((tmp_path / "replaced.sqlite3").resolve()))
    response = client.get("/api/v1/reports/summary")
    assert response.status_code == 200
    assert response.json()["summary"]["total_test_cases"] == 0
