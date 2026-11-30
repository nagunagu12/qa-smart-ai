from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch) -> TestClient:
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "voice-analysis.sqlite3"))
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as test_client:
        yield test_client


def call_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "project_name": "Synthetic Freight QA",
        "campaign_name": "Synthetic rate validation",
        "call_id": "CALL-SYNTH-001",
        "call_date": "2026-11-25",
        "call_duration_seconds": None,
        "language": "English",
        "test_scenario": "Request a freight quote.",
        "expected_behavior_or_business_rules": (
            "Greeting and introduction are required. AI disclosure is required. "
            "Rate negotiation is disabled. Multiple rate handling is not required. "
            "A final rate confirmation is required."
        ),
        "transcript": (
            "[00:01] Agent: Hello, I am the AI assistant.\n"
            "[00:05] Customer: I need a freight quote.\n"
            "Agent: I can help with that."
        ),
        "additional_qa_notes": "Synthetic transcript only.",
        "linked_test_case_id": None,
    }
    return {**payload, **overrides}


def analyzed(client: TestClient, **overrides: object) -> dict[str, object]:
    response = client.post(
        "/api/v1/voice-analyses/analyze",
        json=call_payload(**overrides),
    )
    assert response.status_code == 200, response.text
    return response.json()


def saved(client: TestClient, draft: dict[str, object], *, save_transcript: bool = False):
    response = client.post(
        "/api/v1/voice-analyses",
        json={
            "analysis_id": draft["analysis_id"],
            "call": draft["call"],
            "result": draft["result"],
            "provider": draft["provider"],
            "is_mock": draft["is_mock"],
            "save_transcript": save_transcript,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_mock_analysis_is_unverified_and_uses_only_transcript_evidence(client: TestClient):
    draft = analyzed(client)
    transcript = call_payload()["transcript"]

    assert draft["provider"] == "mock"
    assert draft["is_mock"] is True
    assert draft["review_status"] == "Unverified"
    assert draft["result"]["suggested_status"] == "Needs Review"
    assert draft["result"]["identified_defects"] == []
    assert draft["result"]["suggested_severity"] is None
    assert draft["result"]["suggested_priority"] is None
    assert draft["result"]["expected_result"] == call_payload()[
        "expected_behavior_or_business_rules"
    ]
    for evidence in draft["result"]["transcript_evidence"]:
        assert evidence["quote"] in transcript
        if evidence["timestamp"] is not None:
            assert evidence["timestamp"] in evidence["quote"]
    assert draft["result"]["observations"]
    assert draft["result"]["recommendations"]


@pytest.mark.parametrize("line_length", [2001, 50000])
def test_mock_analysis_accepts_a_single_long_transcript_line(
    client: TestClient, line_length: int
):
    transcript = "[00:01] Agent: " + "a" * (line_length - len("[00:01] Agent: "))

    draft = analyzed(client, transcript=transcript)

    evidence = draft["result"]["transcript_evidence"]
    assert len(evidence) == 1
    assert len(evidence[0]["quote"]) == 2000
    assert evidence[0]["quote"] in transcript
    assert evidence[0]["timestamp"] == "00:01"


def test_validation_checks_follow_the_supplied_campaign_rules(client: TestClient):
    draft = analyzed(client)
    checks = {item["check_key"]: item for item in draft["result"]["validation_checks"]}

    assert checks["greeting_introduction"]["scope"] == "In Scope"
    assert checks["ai_disclosure"]["scope"] == "In Scope"
    assert checks["rate_negotiation"]["scope"] == "In Scope"
    assert checks["multiple_rate_handling"]["scope"] == "Not Required"
    assert checks["load_details_accuracy"]["scope"] == "Not Specified"
    assert checks["multiple_rate_handling"]["outcome"] == "Not Applicable"
    assert all(
        item["outcome"] == "Needs Review"
        for item in checks.values()
        if item["scope"] == "In Scope"
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"project_name": " "},
        {"campaign_name": ""},
        {"call_id": ""},
        {"language": "French"},
        {"transcript": " "},
        {"transcript": "x" * 50001},
        {"expected_behavior_or_business_rules": ""},
        {"call_duration_seconds": -1},
        {"extra_field": "not accepted"},
    ],
)
def test_analyzer_rejects_invalid_input(client: TestClient, overrides):
    response = client.post(
        "/api/v1/voice-analyses/analyze",
        json=call_payload(**overrides),
    )
    assert response.status_code == 422


def test_save_edit_search_and_export_do_not_retain_transcript_by_default(
    client: TestClient,
):
    draft = analyzed(client)
    draft["result"]["observations"] = "Reviewed synthetic observation."
    record = saved(client, draft)

    assert record["review_status"] == "Unverified"
    assert record["transcript_saved"] is False
    assert record["call"]["transcript"] is None
    analysis_id = record["analysis_id"]

    listed = client.get(
        "/api/v1/voice-analyses/manage",
        params={"project": "Synthetic Freight", "campaign": "rate validation", "call_id": "001"},
    )
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["call"]["transcript"] is None
    assert listed.json()["items"][0]["result"]["observations"] == (
        "Reviewed synthetic observation."
    )

    updated_call = {**draft["call"], "transcript": None}
    updated_result = {
        **draft["result"],
        "observations": "Edited and persisted synthetic observation.",
    }
    update = client.put(
        f"/api/v1/voice-analyses/{analysis_id}",
        json={
            "call": updated_call,
            "result": updated_result,
            "save_transcript": False,
        },
    )
    assert update.status_code == 200
    assert update.json()["result"]["observations"] == (
        "Edited and persisted synthetic observation."
    )
    assert update.json()["review_status"] == "Unverified"

    detail = client.get(f"/api/v1/voice-analyses/{analysis_id}")
    assert detail.status_code == 200
    assert detail.json()["call"]["transcript"] is None
    export = client.get("/api/v1/voice-analyses/export")
    assert export.status_code == 200
    assert "CALL-SYNTH-001" in export.text
    assert call_payload()["transcript"] not in export.text


def test_explicit_transcript_retention_and_manual_review(client: TestClient):
    draft = analyzed(client)
    settings = client.get("/api/v1/settings").json()["settings"]
    settings["store_original_transcripts"] = True
    assert client.put("/api/v1/settings", json=settings).status_code == 200
    record = saved(client, draft, save_transcript=True)
    analysis_id = record["analysis_id"]

    assert record["transcript_saved"] is True
    assert "I need a freight quote." in record["call"]["transcript"]

    response = client.post(
        f"/api/v1/voice-analyses/{analysis_id}/review",
        json={"reviewed_by": "   "},
    )
    assert response.status_code == 422
    response = client.post(
        f"/api/v1/voice-analyses/{analysis_id}/review",
        json={"reviewed_by": "Synthetic QA Tester"},
    )
    assert response.status_code == 200
    assert response.json()["review_status"] == "Verified"
    assert response.json()["reviewed_by"] == "Synthetic QA Tester"


def test_analysis_links_existing_test_case_without_changing_execution_status(
    client: TestClient,
):
    case = {
        "test_case_id": "TC-VOICE-SYNTH-001",
        "module_name": "Voice",
        "test_scenario": "Synthetic voice flow",
        "test_case_title": "Review a campaign call",
        "test_case_description": "Synthetic linking test.",
        "preconditions": "A test call is available.",
        "test_steps": "Review the transcript.",
        "test_data": "Synthetic call",
        "expected_result": "The review is saved.",
        "actual_result": "",
        "testing_type": "UAT",
        "priority": "Medium",
        "status": "Not Executed",
    }
    created_case = client.post("/api/v1/test-cases", json=case)
    assert created_case.status_code == 201

    draft = analyzed(client, linked_test_case_id="TC-VOICE-SYNTH-001")
    record = saved(client, draft)
    assert record["call"]["linked_test_case_id"] == "TC-VOICE-SYNTH-001"

    case_after = client.get("/api/v1/test-cases/TC-VOICE-SYNTH-001").json()
    assert case_after["status"] == "Not Executed"
    assert case_after["actual_result"] == ""

    invalid = call_payload(linked_test_case_id="TC-MISSING")
    assert client.post("/api/v1/voice-analyses/analyze", json=invalid).status_code == 404


def test_one_bug_can_be_created_from_a_finding_only_once(client: TestClient):
    draft = analyzed(client)
    finding = {
        "finding_id": "FIND-SYNTH-001",
        "title": "Synthetic greeting defect",
        "description": "Manual reviewer added this synthetic finding.",
        "evidence_quote": "[00:01] Agent: Hello, I am the AI assistant.",
        "timestamp": "00:01",
        "severity": "Medium",
        "priority": "P2",
    }
    draft["result"]["identified_defects"] = [finding]
    record = saved(client, draft)

    bug_payload = {
        "project_name": "Synthetic Freight QA",
        "module_name": "Voice",
        "bug_title": finding["title"],
        "bug_description": finding["description"],
        "preconditions": "",
        "steps_to_reproduce": "Review the saved synthetic call.",
        "test_data": "",
        "expected_result": "Greeting matches the supplied campaign rule.",
        "actual_result": finding["evidence_quote"],
        "observation": "",
        "severity": "Medium",
        "priority": "P2",
        "reproducibility": "Not Verified",
        "environment": "QA",
        "evidence": finding["evidence_quote"],
        "business_impact": "",
        "linked_test_case_id": None,
        "linked_execution_id": None,
        "reported_by": "Synthetic QA Tester",
        "assigned_to": "",
        "resolution_notes": "",
        "source_analysis_id": record["analysis_id"],
        "source_finding_id": finding["finding_id"],
        "status": "Draft",
    }

    first = client.post("/api/v1/bugs/manual", json=bug_payload)
    second = client.post("/api/v1/bugs/manual", json=bug_payload)
    assert first.status_code == 201, first.text
    assert first.json()["source_analysis_id"] == record["analysis_id"]
    assert first.json()["source_finding_id"] == finding["finding_id"]
    assert second.status_code == 409
