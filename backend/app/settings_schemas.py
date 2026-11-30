from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator


ThemePreference = Literal["system", "light", "dark"]
WorkspaceLanguage = Literal["English", "Hindi", "Hinglish", "Telugu"]
Environment = Literal["Development", "QA", "UAT", "Production"]
TestingType = Literal[
    "Functional",
    "Positive",
    "Negative",
    "Boundary",
    "UI",
    "API",
    "Regression",
    "UAT",
]
Priority = Literal["Critical", "High", "Medium", "Low"]
BugPriority = Literal["P1", "P2", "P3", "P4"]
AIProvider = Literal["mock", "openai-compatible"]
DateFormat = Literal["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]


class WorkspaceSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    workspace_name: str = Field(default="QA Smart AI", min_length=1, max_length=120)
    default_tester_name: str = Field(default="", max_length=120)
    default_project_name: str = Field(default="QA Smart AI", min_length=1, max_length=120)
    default_language: WorkspaceLanguage = "English"
    timezone: str = Field(default="UTC", min_length=1, max_length=100)
    date_format: DateFormat = "YYYY-MM-DD"
    default_environment: Environment = "QA"
    default_testing_type: TestingType = "Functional"
    default_test_case_priority: Priority = "Medium"
    default_bug_severity: Priority = "Medium"
    default_bug_priority: BugPriority = "P2"
    ai_provider: AIProvider = "mock"
    ai_model: str = Field(default="", max_length=120)
    allow_external_ai_calls: bool = False
    store_original_transcripts: bool = False
    show_evidence_in_reports: bool = False
    redact_sensitive_information: bool = True
    exclude_sensitive_from_csv: bool = True

    @field_validator("timezone")
    @classmethod
    def timezone_must_be_supported(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Choose a valid IANA time zone.") from exc
        return value


class ProviderStatus(BaseModel):
    selected_provider: str
    model: str
    configuration_status: str
    credentials_configured: bool
    external_calls_enabled: bool
    message: str


class SystemInformation(BaseModel):
    application_name: str
    version: str
    api_health: Literal["healthy", "unavailable"]
    database_connected: bool


class SettingsResponse(BaseModel):
    settings: WorkspaceSettings
    provider_status: ProviderStatus
    system_info: SystemInformation


class ProviderConnectionResult(BaseModel):
    success: bool
    message: str
