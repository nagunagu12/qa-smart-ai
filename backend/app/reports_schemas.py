from typing import Literal

from pydantic import BaseModel


ReportType = Literal[
    "summary",
    "test-executions",
    "failed-test-cases",
    "bug-summary",
    "voice-analyses",
]


class ReportSummary(BaseModel):
    total_test_cases: int
    passed_tests: int
    failed_tests: int
    blocked_tests: int
    not_executed_tests: int
    utr_tests: int
    other_test_statuses: dict[str, int]
    total_executions: int
    pass_rate: float
    execution_coverage: float
    total_bugs: int
    open_bugs: int
    in_progress_bugs: int
    closed_bugs: int
    total_voice_analyses: int
    verified_analyses: int
    unverified_analyses: int


class ReportDistribution(BaseModel):
    label: str
    count: int


class DailyExecutionPoint(BaseModel):
    date: str
    passed: int
    failed: int
    blocked: int
    utr: int
    other: int


class ModuleReportSummary(BaseModel):
    module_name: str
    total: int
    passed: int
    failed: int
    blocked: int
    not_executed: int
    utr: int
    other: int


class TestCaseReport(BaseModel):
    test_case_id: str
    module_name: str
    test_case_title: str
    expected_result: str
    actual_result: str
    status: str
    tester_name: str | None
    environment: str | None
    executed_at: str | None
    evidence: str | None
    execution_count: int


class ExecutionReport(BaseModel):
    execution_id: int
    test_case_id: str
    module_name: str
    test_case_title: str
    expected_result: str
    status: str
    actual_result: str
    tester_name: str
    environment: str
    executed_at: str
    evidence: str
    is_archived: bool


class BugRetestReport(BaseModel):
    result: str
    actual_result: str
    observation: str
    tester_name: str
    environment: str
    evidence: str
    linked_test_case_id: str | None
    linked_execution_id: int | None
    created_at: str


class BugReportRow(BaseModel):
    bug_id: str
    bug_title: str
    module: str
    severity: str
    priority: str
    status: str
    assigned_to: str
    linked_test_case_id: str | None
    linked_execution_id: int | None
    evidence: str
    created_at: str
    retests: list[BugRetestReport]


class VoiceFindingReport(BaseModel):
    title: str
    description: str
    severity: str | None
    priority: str | None


class VoiceAnalysisReport(BaseModel):
    analysis_id: str
    project_name: str
    campaign_name: str
    call_id: str
    call_date: str
    suggested_status: str
    tester_confirmed_status: str | None
    observations: str
    identified_defects: list[VoiceFindingReport]
    severity: str | None
    priority: str | None
    review_status: Literal["Verified", "Unverified"]
    reviewed_by: str | None


class DashboardActivity(BaseModel):
    id: str
    record_type: Literal["execution", "bug", "voice-analysis"]
    title: str
    detail: str
    occurred_at: str


class ReportFilterOptions(BaseModel):
    projects: list[str]
    modules: list[str]
    test_statuses: list[str]
    bug_statuses: list[str]
    voice_statuses: list[str]
    severities: list[str]
    priorities: list[str]
    testers: list[str]
    environments: list[str]


class ReportOverview(BaseModel):
    generated_at: str
    applied_filters: dict[str, str | None]
    summary: ReportSummary
    test_status_distribution: list[ReportDistribution]
    daily_execution_trend: list[DailyExecutionPoint]
    bug_severity_distribution: list[ReportDistribution]
    bug_status_distribution: list[ReportDistribution]
    module_summary: list[ModuleReportSummary]
    voice_status_distribution: list[ReportDistribution]
    voice_verification_distribution: list[ReportDistribution]
    recent_activity: list[DashboardActivity]
    filter_options: ReportFilterOptions
    test_cases: list[TestCaseReport]
    executions: list[ExecutionReport]
    bugs: list[BugReportRow]
    voice_analyses: list[VoiceAnalysisReport]
