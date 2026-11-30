from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from backend.app.test_case_schemas import (
    CompletedExecutionStatus,
    ExecutionEnvironment,
    Priority,
    TestingType,
)


class TestCaseSnapshot(BaseModel):
    module_name: str
    test_scenario: str
    test_case_title: str
    test_case_description: str
    preconditions: str
    test_steps: str
    test_data: str
    expected_result: str
    testing_type: TestingType
    priority: Priority


class ExecutionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: CompletedExecutionStatus
    actual_result: str = Field(min_length=1, max_length=6000)
    observation: str = Field(default="", max_length=4000)
    execution_notes: str = Field(default="", max_length=4000)
    tester_name: str = Field(min_length=1, max_length=120)
    environment: ExecutionEnvironment
    evidence: str = Field(min_length=1, max_length=4000)


class ExecutionRecord(BaseModel):
    execution_id: int
    test_case_id: str
    test_case_snapshot: TestCaseSnapshot
    status: CompletedExecutionStatus
    actual_result: str
    observation: str
    execution_notes: str
    tester_name: str
    environment: ExecutionEnvironment
    evidence: str
    executed_at: datetime


class ExecutionPageResponse(BaseModel):
    items: list[ExecutionRecord]
    total: int
    page: int
    page_size: int
