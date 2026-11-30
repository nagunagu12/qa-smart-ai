import sqlite3
from typing import Annotated

from fastapi import APIRouter
from fastapi import HTTPException, Query, Response, status

from backend.app.test_case_schemas import (
    GeneratedTestCase,
    ManagedTestCase,
    ManagedTestCaseInput,
    SaveTestCasesRequest,
    SaveTestCasesResponse,
    TestCasePageResponse,
    TestCaseGenerationRequest,
    TestCaseGenerationResponse,
    Priority,
    TestingType,
    CaseExecutionStatus,
)
from backend.app.test_case_service import generate_test_cases
from backend.app.test_case_store import (
    archive_test_case,
    create_test_case,
    get_test_case,
    list_test_cases,
    query_test_cases,
    restore_test_case,
    save_test_cases,
    update_test_case,
)


router = APIRouter()


def _management_filters(
    q: str | None,
    module: str | None,
    testing_type: TestingType | None,
    priority: Priority | None,
    status_filter: CaseExecutionStatus | None,
    archived: bool,
) -> dict[str, str | bool | None]:
    return {
        "q": q,
        "module": module,
        "testing_type": testing_type,
        "priority": priority,
        "status": status_filter,
        "archived": archived,
    }


@router.get(
    "/api/v1/test-cases/manage",
    response_model=TestCasePageResponse,
    tags=["test cases"],
)
def manage_test_cases_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    module: Annotated[str | None, Query(max_length=120)] = None,
    testing_type: TestingType | None = None,
    priority: Priority | None = None,
    status_filter: Annotated[
        CaseExecutionStatus | None, Query(alias="status")
    ] = None,
    archived: bool = False,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> TestCasePageResponse:
    items, total = query_test_cases(
        **_management_filters(q, module, testing_type, priority, status_filter, archived),
        page=page,
        page_size=page_size,
    )
    return TestCasePageResponse(
        items=[ManagedTestCase.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/api/v1/test-cases/export",
    response_model=list[ManagedTestCase],
    tags=["test cases"],
)
def export_test_cases_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    module: Annotated[str | None, Query(max_length=120)] = None,
    testing_type: TestingType | None = None,
    priority: Priority | None = None,
    status_filter: Annotated[
        CaseExecutionStatus | None, Query(alias="status")
    ] = None,
    archived: bool = False,
) -> list[ManagedTestCase]:
    items, _total = query_test_cases(
        **_management_filters(q, module, testing_type, priority, status_filter, archived),
    )
    return [ManagedTestCase.model_validate(item) for item in items]


@router.post(
    "/api/v1/test-cases",
    response_model=ManagedTestCase,
    status_code=status.HTTP_201_CREATED,
    tags=["test cases"],
)
def create_test_case_endpoint(
    request: ManagedTestCaseInput,
) -> ManagedTestCase:
    try:
        created = create_test_case(request)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A test case with this ID already exists.",
        ) from exc
    return ManagedTestCase.model_validate(created)


@router.post(
    "/api/v1/ai/test-cases/generate",
    response_model=TestCaseGenerationResponse,
    tags=["test cases"],
)
async def generate_test_cases_endpoint(
    request: TestCaseGenerationRequest,
) -> TestCaseGenerationResponse:
    provider, test_cases = await generate_test_cases(request)
    return TestCaseGenerationResponse(
        provider=provider,
        is_mock=provider == "mock",
        test_cases=test_cases,
    )


@router.post(
    "/api/v1/test-cases/bulk",
    response_model=SaveTestCasesResponse,
    tags=["test cases"],
)
def save_test_cases_endpoint(
    request: SaveTestCasesRequest,
) -> SaveTestCasesResponse:
    try:
        saved_test_cases = save_test_cases(request.test_cases)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A test case with this ID already exists.",
        ) from exc
    return SaveTestCasesResponse(saved_count=len(saved_test_cases))


@router.get(
    "/api/v1/test-cases",
    response_model=list[ManagedTestCase],
    tags=["test cases"],
)
def list_test_cases_endpoint() -> list[ManagedTestCase]:
    return [
        ManagedTestCase.model_validate(case)
        for case in list_test_cases()
    ]


@router.get(
    "/api/v1/test-cases/{test_case_id}",
    response_model=ManagedTestCase,
    tags=["test cases"],
)
def get_test_case_endpoint(test_case_id: str) -> ManagedTestCase:
    test_case = get_test_case(test_case_id)
    if test_case is None:
        raise HTTPException(status_code=404, detail="Test case not found.")
    return ManagedTestCase.model_validate(test_case)


@router.put(
    "/api/v1/test-cases/{test_case_id}",
    response_model=ManagedTestCase,
    tags=["test cases"],
)
def update_test_case_endpoint(
    test_case_id: str,
    request: ManagedTestCaseInput,
) -> ManagedTestCase:
    if test_case_id.upper() != request.test_case_id:
        raise HTTPException(
            status_code=400,
            detail="The test case ID cannot be changed while editing.",
        )
    updated = update_test_case(test_case_id, request)
    if updated is None:
        raise HTTPException(status_code=404, detail="Test case not found.")
    return ManagedTestCase.model_validate(updated)


@router.post(
    "/api/v1/test-cases/{test_case_id}/archive",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    tags=["test cases"],
)
def archive_test_case_endpoint(test_case_id: str) -> Response:
    if not archive_test_case(test_case_id):
        raise HTTPException(status_code=404, detail="Test case not found.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/api/v1/test-cases/{test_case_id}/restore",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    tags=["test cases"],
)
def restore_test_case_endpoint(test_case_id: str) -> Response:
    if not restore_test_case(test_case_id):
        raise HTTPException(status_code=404, detail="Test case not found.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/api/v1/test-cases/{test_case_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    tags=["test cases"],
)
def delete_test_case_endpoint(test_case_id: str) -> Response:
    if not archive_test_case(test_case_id):
        raise HTTPException(status_code=404, detail="Test case not found.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
