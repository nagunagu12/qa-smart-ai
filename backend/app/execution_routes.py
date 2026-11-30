from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response, status

from backend.app.execution_schemas import (
    ExecutionCreate,
    ExecutionPageResponse,
    ExecutionRecord,
)
from backend.app.execution_store import (
    ArchivedTestCaseError,
    list_executions_for_case,
    query_executions,
    record_execution,
)
from backend.app.test_case_schemas import CompletedExecutionStatus, ExecutionEnvironment
from backend.app.test_case_store import get_test_case


router = APIRouter()


@router.post(
    "/api/v1/test-cases/{test_case_id}/executions",
    response_model=ExecutionRecord,
    status_code=status.HTTP_201_CREATED,
    tags=["test execution"],
)
def create_execution_endpoint(
    test_case_id: str,
    request: ExecutionCreate,
) -> ExecutionRecord:
    try:
        return record_execution(test_case_id, request)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Test case not found.") from exc
    except ArchivedTestCaseError as exc:
        raise HTTPException(
            status_code=409,
            detail="Archived test cases cannot be executed.",
        ) from exc


@router.get(
    "/api/v1/test-cases/{test_case_id}/executions",
    response_model=ExecutionPageResponse,
    tags=["test execution"],
)
def test_case_execution_history_endpoint(
    test_case_id: str,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> ExecutionPageResponse:
    if get_test_case(test_case_id) is None:
        raise HTTPException(status_code=404, detail="Test case not found.")
    items, total = list_executions_for_case(
        test_case_id,
        page=page,
        page_size=page_size,
    )
    return ExecutionPageResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/api/v1/executions/manage",
    response_model=ExecutionPageResponse,
    tags=["test execution"],
)
def manage_executions_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    status_filter: Annotated[
        CompletedExecutionStatus | None, Query(alias="status")
    ] = None,
    environment: ExecutionEnvironment | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> ExecutionPageResponse:
    items, total = query_executions(
        q=q,
        status=status_filter,
        environment=environment,
        page=page,
        page_size=page_size,
    )
    return ExecutionPageResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/api/v1/executions/export",
    response_model=list[ExecutionRecord],
    tags=["test execution"],
)
def export_executions_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    status_filter: Annotated[
        CompletedExecutionStatus | None, Query(alias="status")
    ] = None,
    environment: ExecutionEnvironment | None = None,
) -> list[ExecutionRecord]:
    items, _total = query_executions(
        q=q,
        status=status_filter,
        environment=environment,
    )
    return items
