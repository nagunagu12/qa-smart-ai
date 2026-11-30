from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


VoiceLanguage = Literal["English", "Hindi", "Hinglish", "Telugu"]
VoiceSuggestedStatus = Literal["Pass", "Fail", "Partial Pass", "UTR", "Needs Review"]
VoiceSeverity = Literal["Critical", "High", "Medium", "Low"]
VoicePriority = Literal["P1", "P2", "P3", "P4"]
VoiceProvider = Literal["mock", "openai-compatible"]
VoiceReviewStatus = Literal["Unverified", "Verified"]
VoiceCheckScope = Literal["In Scope", "Not Required", "Not Specified"]
VoiceCheckOutcome = Literal[
    "Pass", "Fail", "Partial Pass", "UTR", "Needs Review", "Not Applicable"
]
VoiceCheckKey = Literal[
    "greeting_introduction",
    "ai_disclosure",
    "load_details_accuracy",
    "freight_rate_collection",
    "rate_negotiation",
    "multiple_rate_handling",
    "per_ton_vs_full_truck",
    "loading_unloading_queries",
    "repeated_questions",
    "incorrect_or_hallucinated_information",
    "final_rate_confirmation",
    "professional_call_closure",
    "incomplete_conversations",
]


class VoiceAnalysisCall(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    project_name: str = Field(min_length=1, max_length=120)
    campaign_name: str = Field(min_length=1, max_length=160)
    call_id: str = Field(min_length=1, max_length=160)
    call_date: date
    call_duration_seconds: int | None = Field(default=None, ge=0, le=604800)
    language: VoiceLanguage
    test_scenario: str = Field(min_length=1, max_length=2000)
    expected_behavior_or_business_rules: str = Field(min_length=1, max_length=8000)
    transcript: str | None = Field(default=None, max_length=50000)
    additional_qa_notes: str = Field(default="", max_length=4000)
    linked_test_case_id: str | None = Field(default=None, max_length=64)


class AnalyzeTranscriptRequest(VoiceAnalysisCall):
    transcript: str = Field(min_length=1, max_length=50000)


class TranscriptEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    quote: str = Field(min_length=1, max_length=2000)
    timestamp: str | None = Field(default=None, max_length=32)
    line_number: int = Field(ge=1)


class VoiceFinding(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    finding_id: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=240)
    description: str = Field(min_length=1, max_length=4000)
    evidence_quote: str = Field(default="", max_length=2000)
    timestamp: str | None = Field(default=None, max_length=32)
    severity: VoiceSeverity | None = None
    priority: VoicePriority | None = None
    linked_bug_id: str | None = None


class VoiceValidationCheck(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    check_key: VoiceCheckKey
    label: str = Field(min_length=1, max_length=120)
    scope: VoiceCheckScope
    outcome: VoiceCheckOutcome
    rule_reference: str = Field(default="", max_length=1000)
    evidence_quote: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def outcome_must_match_scope(self):
        if self.scope != "In Scope" and self.outcome != "Not Applicable":
            raise ValueError("Checks outside the campaign scope must be Not Applicable.")
        if self.scope == "In Scope" and self.outcome == "Not Applicable":
            raise ValueError("In-scope checks must have a reviewable outcome.")
        return self


class VoiceAnalysisResult(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    call_summary: str = Field(min_length=1, max_length=4000)
    what_happened: str = Field(min_length=1, max_length=6000)
    observations: str = Field(min_length=1, max_length=6000)
    expected_result: str = Field(min_length=1, max_length=8000)
    actual_result: str = Field(min_length=1, max_length=6000)
    suggested_status: VoiceSuggestedStatus
    identified_defects: list[VoiceFinding] = Field(max_length=50)
    suggested_severity: VoiceSeverity | None = None
    suggested_priority: VoicePriority | None = None
    transcript_evidence: list[TranscriptEvidence] = Field(max_length=50)
    missing_information: list[str] = Field(max_length=50)
    recommendations: list[str] = Field(max_length=50)
    validation_checks: list[VoiceValidationCheck] = Field(max_length=13)


class VoiceAnalysisDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analysis_id: str = Field(min_length=1, max_length=36)
    call: VoiceAnalysisCall
    result: VoiceAnalysisResult
    provider: VoiceProvider
    is_mock: bool
    review_status: Literal["Unverified"] = "Unverified"


class VoiceAnalysisSaveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analysis_id: str = Field(min_length=1, max_length=36)
    call: VoiceAnalysisCall
    result: VoiceAnalysisResult
    provider: VoiceProvider
    is_mock: bool
    save_transcript: bool = False

    @model_validator(mode="after")
    def explicit_transcript_retention_needs_transcript(self):
        if self.save_transcript and not (self.call.transcript or "").strip():
            raise ValueError("A transcript is required when transcript retention is enabled.")
        return self


class VoiceAnalysisUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    call: VoiceAnalysisCall
    result: VoiceAnalysisResult
    save_transcript: bool = False

    @model_validator(mode="after")
    def explicit_transcript_retention_needs_transcript(self):
        if self.save_transcript and not (self.call.transcript or "").strip():
            raise ValueError("A transcript is required when transcript retention is enabled.")
        return self


class VoiceAnalysisRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analysis_id: str
    call: VoiceAnalysisCall
    result: VoiceAnalysisResult
    provider: VoiceProvider
    is_mock: bool
    review_status: VoiceReviewStatus
    transcript_saved: bool
    reviewed_by: str | None
    reviewed_at: str | None
    created_at: str
    updated_at: str


class VoiceAnalysisReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reviewed_by: str = Field(min_length=1, max_length=120)


class VoiceAnalysisPage(BaseModel):
    items: list[VoiceAnalysisRecord]
    total: int
    page: int
    page_size: int


class LLMVoiceFinding(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=240)
    description: str = Field(min_length=1, max_length=4000)
    evidence_quote: str = Field(min_length=1, max_length=2000)
    timestamp: str | None = Field(default=None, max_length=32)
    severity: VoiceSeverity | None = None
    priority: VoicePriority | None = None


class LLMVoiceAnalysisResult(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    call_summary: str = Field(min_length=1, max_length=4000)
    what_happened: str = Field(min_length=1, max_length=6000)
    observations: str = Field(min_length=1, max_length=6000)
    expected_result: str = Field(min_length=1, max_length=8000)
    actual_result: str = Field(min_length=1, max_length=6000)
    suggested_status: VoiceSuggestedStatus
    identified_defects: list[LLMVoiceFinding] = Field(max_length=50)
    suggested_severity: VoiceSeverity | None = None
    suggested_priority: VoicePriority | None = None
    transcript_evidence: list[TranscriptEvidence] = Field(max_length=50)
    missing_information: list[str] = Field(max_length=50)
    recommendations: list[str] = Field(max_length=50)
    validation_checks: list[VoiceValidationCheck] = Field(max_length=13)
