from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


BugEnvironment = Literal["Development", "QA", "UAT", "Production"]
BugSeverity = Literal["Critical", "High", "Medium", "Low"]
BugPriority = Literal["P1", "P2", "P3", "P4"]
BugReproducibility = Literal["Reproducible", "Not Reproducible", "Not Verified"]
BugLifecycleStatus = Literal[
    "Draft", "Open", "In Progress", "Fixed", "Retest", "Closed", "Reopened"
]
BugReadStatus = Literal[
    "Draft", "Open", "In Progress", "Fixed", "Retest", "Closed", "Reopened", "Resolved"
]
BugRetestResult = Literal["Pass", "Fail", "Blocked", "UTR"]


class BugFields(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    project_name: str = Field(default="QA Smart AI", min_length=1, max_length=120)
    module_name: str = Field(min_length=1, max_length=120)
    bug_title: str = Field(min_length=1, max_length=240)
    bug_description: str = Field(min_length=1, max_length=6000)
    preconditions: str = Field(default="", max_length=4000)
    steps_to_reproduce: str = Field(default="", max_length=6000)
    test_data: str = Field(default="", max_length=4000)
    expected_result: str = Field(default="", max_length=4000)
    actual_result: str = Field(default="", max_length=4000)
    observation: str = Field(default="", max_length=4000)
    severity: BugSeverity = "Medium"
    priority: BugPriority = "P2"
    reproducibility: BugReproducibility = "Not Verified"
    environment: BugEnvironment = "QA"
    evidence: str = Field(default="", max_length=12000)
    business_impact: str = Field(default="", max_length=4000)
    load_id: str | None = Field(default=None, max_length=120)
    campaign_id: str | None = Field(default=None, max_length=120)
    linked_test_case_id: str | None = Field(default=None, max_length=64)
    linked_execution_id: int | None = Field(default=None, ge=1)
    reported_by: str = Field(default="", max_length=120)
    assigned_to: str = Field(default="", max_length=120)
    resolution_notes: str = Field(default="", max_length=4000)
    source_analysis_id: str | None = Field(default=None, max_length=36)
    source_finding_id: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def reproducible_bugs_need_evidence(self):
        if self.reproducibility == "Reproducible" and not self.evidence.strip():
            raise ValueError("Supporting evidence is required to mark a bug reproducible.")
        if bool(self.source_analysis_id) != bool(self.source_finding_id):
            raise ValueError("Both source analysis and finding IDs are required together.")
        return self


class BugCreate(BugFields):
    status: Literal["Draft", "Open"] = "Open"


class BugUpdate(BugFields):
    pass


class BugRecord(BugFields):
    bug_id: str
    status: BugReadStatus
    retest_result: BugRetestResult | None
    created_at: str
    updated_at: str
    is_archived: bool


class BugStatusEvent(BaseModel):
    event_id: int
    previous_status: BugReadStatus | None
    to_status: BugReadStatus
    changed_at: str
    changed_by: str
    notes: str


class BugRetestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    result: BugRetestResult
    actual_result: str = Field(min_length=1, max_length=4000)
    observation: str = Field(default="", max_length=4000)
    tester_name: str = Field(min_length=1, max_length=120)
    environment: BugEnvironment
    evidence: str = Field(min_length=1, max_length=12000)
    linked_test_case_id: str | None = Field(default=None, max_length=64)
    linked_execution_id: int | None = Field(default=None, ge=1)


class BugRetestRecord(BugRetestCreate):
    retest_id: int
    bug_id: str
    created_at: str


class BugTransitionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: BugLifecycleStatus
    changed_by: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=2000)


class BugDetail(BugRecord):
    status_history: list[BugStatusEvent]
    retests: list[BugRetestRecord]
    execution_links: list["BugExecutionLink"]


class BugExecutionLink(BaseModel):
    link_id: int
    execution_id: int
    test_case_id: str
    relation_type: Literal["initial", "retest"]
    retest_id: int | None
    linked_at: str


class BugPage(BaseModel):
    items: list[BugRecord]
    total: int
    page: int
    page_size: int


class BugSummary(BaseModel):
    total_bugs: int
    open_bugs: int
    in_progress_bugs: int
    closed_bugs: int
