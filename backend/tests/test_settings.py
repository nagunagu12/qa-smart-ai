import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "mock")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.delenv("LLM_MODEL", raising=False)
    monkeypatch.setenv(
        "QA_SMART_AI_DATABASE_PATH",
        str(tmp_path / "settings.sqlite3"),
    )
    with TestClient(app) as test_client:
        yield test_client


def valid_test_case(client):
    generated = client.post(
        "/api/v1/ai/test-cases/generate",
        json={
            "feature_name": "Settings persistence",
            "feature_description": "Save workspace preferences.",
            "acceptance_criteria": "Preferences remain after restart.",
            "testing_type": "Functional",
            "number_of_cases": 1,
        },
    )
    assert generated.status_code == 200
    test_case = generated.json()["test_cases"][0]
    saved = client.post("/api/v1/test-cases/bulk", json={"test_cases": [test_case]})
    assert saved.status_code == 200
    return test_case["test_case_id"]


def test_settings_are_persisted_and_reset_does_not_delete_qa_records(client):
    test_case_id = valid_test_case(client)
    settings_response = client.get("/api/v1/settings")
    assert settings_response.status_code == 200
    assert settings_response.json()["settings"]["ai_provider"] == "mock"
    assert settings_response.json()["settings"]["store_original_transcripts"] is False
    assert settings_response.json()["system_info"]["database_connected"] is True

    changed = {
        **settings_response.json()["settings"],
        "workspace_name": "Example QA Workspace",
        "default_tester_name": "QA Reviewer",
        "default_language": "Hinglish",
    }
    saved = client.put("/api/v1/settings", json=changed)
    assert saved.status_code == 200
    assert saved.json()["settings"]["workspace_name"] == "Example QA Workspace"

    persisted = client.get("/api/v1/settings").json()
    assert persisted["settings"]["default_tester_name"] == "QA Reviewer"
    assert persisted["settings"]["default_language"] == "Hinglish"

    reset = client.post("/api/v1/settings/reset")
    assert reset.status_code == 200
    assert reset.json()["settings"]["workspace_name"] == "QA Smart AI"
    assert reset.json()["settings"]["ai_provider"] == "mock"
    assert client.get(f"/api/v1/test-cases/{test_case_id}").status_code == 200


@pytest.mark.parametrize(
    "field,value",
    [
        ("timezone", "Mars/Olympus"),
        ("default_language", "French"),
        ("default_environment", "Staging"),
        ("ai_provider", "unknown-provider"),
        ("date_format", "MM.DD.YYYY"),
    ],
)
def test_settings_reject_invalid_values(client, field, value):
    settings = client.get("/api/v1/settings").json()["settings"]
    settings[field] = value
    response = client.put("/api/v1/settings", json=settings)
    assert response.status_code == 422


def test_settings_never_return_provider_credentials(client, monkeypatch):
    monkeypatch.setenv("LLM_API_KEY", "settings-test-secret")
    monkeypatch.setenv("LLM_MODEL", "private-model")

    response = client.get("/api/v1/settings")

    assert response.status_code == 200
    assert "settings-test-secret" not in response.text
    assert "api_key" not in response.text.lower()
    assert response.json()["provider_status"]["credentials_configured"] is True


def test_external_provider_is_blocked_without_explicit_approval(client, monkeypatch):
    monkeypatch.setenv("LLM_API_KEY", "settings-test-secret")
    monkeypatch.setenv("LLM_MODEL", "private-model")
    settings = client.get("/api/v1/settings").json()["settings"]
    settings.update(
        ai_provider="openai-compatible",
        ai_model="private-model",
        allow_external_ai_calls=False,
    )
    assert client.put("/api/v1/settings", json=settings).status_code == 200

    response = client.post(
        "/api/v1/ai/test-cases/generate",
        json={
            "feature_name": "Do not call",
            "feature_description": "No external request should be made.",
            "acceptance_criteria": "The provider is not called.",
            "testing_type": "Functional",
            "number_of_cases": 1,
        },
    )

    assert response.status_code == 409
    assert "disabled" in response.json()["detail"].lower()
    assert "settings-test-secret" not in response.text


def test_test_connection_uses_mock_without_network(client):
    response = client.post("/api/v1/settings/test-connection")
    assert response.status_code == 200
    assert response.json() == {
        "success": True,
        "message": "Mock AI is ready. No external connection was made.",
    }


def test_qa_defaults_are_used_for_mock_generated_records(client):
    settings = client.get("/api/v1/settings").json()["settings"]
    settings.update(
        default_test_case_priority="Critical",
        default_bug_severity="High",
        default_bug_priority="P1",
    )
    assert client.put("/api/v1/settings", json=settings).status_code == 200

    generated_case = client.post(
        "/api/v1/ai/test-cases/generate",
        json={
            "feature_name": "Synthetic settings",
            "feature_description": "Use saved QA defaults.",
            "acceptance_criteria": "Use the configured default priority.",
            "testing_type": "Functional",
            "number_of_cases": 1,
        },
    )
    assert generated_case.status_code == 200
    assert generated_case.json()["test_cases"][0]["priority"] == "Critical"

    generated_bug = client.post(
        "/api/v1/ai/bug-reports/generate",
        json={
            "project_name": "Synthetic settings",
            "module_name": "Preferences",
            "environment": "QA",
            "bug_description": "Synthetic settings defect.",
            "steps_to_reproduce": "Use synthetic input.",
            "expected_result": "The default suggestion is applied.",
            "actual_result": "Not confirmed.",
            "evidence": "",
            "load_id": "",
            "campaign_id": "",
        },
    )
    assert generated_bug.status_code == 200
    assert generated_bug.json()["bug_report"]["severity"] == "High"
    assert generated_bug.json()["bug_report"]["priority"] == "P1"
    assert generated_bug.json()["bug_report"]["status"] == "Draft"


def test_real_provider_connection_uses_mocked_transport_and_hides_key(
    client, monkeypatch
):
    monkeypatch.setenv("LLM_API_KEY", "connection-test-secret")
    monkeypatch.setenv("LLM_BASE_URL", "https://llm.example.test/v1")
    settings = client.get("/api/v1/settings").json()["settings"]
    settings.update(
        ai_provider="openai-compatible",
        ai_model="private-model",
        allow_external_ai_calls=True,
    )
    assert client.put("/api/v1/settings", json=settings).status_code == 200

    def handle_provider_request(request):
        assert str(request.url) == "https://llm.example.test/v1/models"
        assert request.headers["authorization"] == "Bearer connection-test-secret"
        return httpx.Response(200, json={"data": []})

    real_async_client = httpx.AsyncClient

    def mock_async_client(*, timeout):
        return real_async_client(
            transport=httpx.MockTransport(handle_provider_request),
            timeout=timeout,
        )

    monkeypatch.setattr(
        "backend.app.ai_provider.httpx.AsyncClient",
        mock_async_client,
    )

    response = client.post("/api/v1/settings/test-connection")

    assert response.status_code == 200
    assert response.json()["success"] is True
    assert "connection-test-secret" not in response.text


def test_transcript_storage_requires_workspace_setting_and_record_consent(client):
    call = {
        "project_name": "Synthetic QA",
        "campaign_name": "Consent checks",
        "call_id": "SYN-CALL-001",
        "call_date": "2025-01-01",
        "language": "English",
        "test_scenario": "Check greeting",
        "expected_behavior_or_business_rules": "Greet the caller.",
        "transcript": "Agent: Hello. Caller: Thank you.",
        "additional_qa_notes": "",
        "linked_test_case_id": None,
    }
    draft_response = client.post(
        "/api/v1/voice-analyses/analyze",
        json=call,
    )
    assert draft_response.status_code == 200
    draft = draft_response.json()
    payload = {
        "analysis_id": draft["analysis_id"],
        "call": call,
        "result": draft["result"],
        "provider": "mock",
        "is_mock": True,
        "save_transcript": True,
    }

    blocked = client.post("/api/v1/voice-analyses", json=payload)
    assert blocked.status_code == 403

    settings = client.get("/api/v1/settings").json()["settings"]
    settings["store_original_transcripts"] = True
    assert client.put("/api/v1/settings", json=settings).status_code == 200
    saved = client.post("/api/v1/voice-analyses", json=payload)
    assert saved.status_code == 201
    assert saved.json()["transcript_saved"] is True
