import sqlite3
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status

from backend.app.bug_tracker_schemas import (
    BugCreate,
    BugDetail,
    BugPage,
    BugPriority,
    BugReadStatus,
    BugRetestCreate,
    BugSeverity,
    BugSummary,
    BugTransitionRequest,
    BugUpdate,
)
from backend.app.bug_tracker_store import (
    BugLinkNotFound,
    BugWorkflowConflict,
    add_retest,
    archive_bug,
    create_bug,
    get_bug,
    get_bug_summary,
    list_bugs,
    transition_bug,
    update_bug,
)


router = APIRouter()


@router.get("/api/v1/bugs/summary", response_model=BugSummary, tags=["bug tracker"])
def bug_summary_endpoint() -> BugSummary:
    return BugSummary(**get_bug_summary())


@router.get("/api/v1/bugs/manage", response_model=BugPage, tags=["bug tracker"])
def manage_bugs_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    module: Annotated[str | None, Query(max_length=120)] = None,
    severity: BugSeverity | None = None,
    priority: BugPriority | None = None,
    status_filter: Annotated[BugReadStatus | None, Query(alias="status")] = None,
    assignee: Annotated[str | None, Query(max_length=120)] = None,
    archived: bool = False,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> BugPage:
    items, total = list_bugs(
        query=q,
        module=module,
        severity=severity,
        priority=priority,
        status=status_filter,
        assignee=assignee,
        archived=archived,
        page=page,
        page_size=page_size,
    )
    return BugPage(items=items, total=total, page=page, page_size=page_size)


@router.get("/api/v1/bugs/export", tags=["bug tracker"])
def export_bugs_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    module: Annotated[str | None, Query(max_length=120)] = None,
    severity: BugSeverity | None = None,
    priority: BugPriority | None = None,
    status_filter: Annotated[BugReadStatus | None, Query(alias="status")] = None,
    assignee: Annotated[str | None, Query(max_length=120)] = None,
    archived: bool = False,
) -> list[dict[str, object]]:
    items, _total = list_bugs(
        query=q,
        module=module,
        severity=severity,
        priority=priority,
        status=status_filter,
        assignee=assignee,
        archived=archived,
        page=None,
        page_size=None,
    )
    return items


@router.post(
    "/api/v1/bugs/manual",
    response_model=BugDetail,
    status_code=status.HTTP_201_CREATED,
    tags=["bug tracker"],
)
def create_bug_endpoint(request: BugCreate) -> BugDetail:
    try:
        bug = create_bug(request)
    except BugLinkNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except BugWorkflowConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="A bug with this ID already exists.") from exc
    return BugDetail.model_validate(bug)


@router.get(
    "/api/v1/bugs/{bug_id}",
    response_model=BugDetail,
    tags=["bug tracker"],
)
def get_bug_endpoint(bug_id: str) -> BugDetail:
    bug = get_bug(bug_id)
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found.")
    return BugDetail.model_validate(bug)


@router.put(
    "/api/v1/bugs/{bug_id}",
    response_model=BugDetail,
    tags=["bug tracker"],
)
def update_bug_endpoint(bug_id: str, request: BugUpdate) -> BugDetail:
    try:
        bug = update_bug(bug_id, request)
    except BugLinkNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except BugWorkflowConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found.")
    return BugDetail.model_validate(bug)


@router.post(
    "/api/v1/bugs/{bug_id}/transition",
    response_model=BugDetail,
    tags=["bug tracker"],
)
def transition_bug_endpoint(
    bug_id: str,
    request: BugTransitionRequest,
) -> BugDetail:
    try:
        bug = transition_bug(
            bug_id,
            status=request.status,
            changed_by=request.changed_by,
            notes=request.notes,
        )
    except BugWorkflowConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found.")
    return BugDetail.model_validate(bug)


@router.post(
    "/api/v1/bugs/{bug_id}/retests",
    response_model=BugDetail,
    status_code=status.HTTP_201_CREATED,
    tags=["bug tracker"],
)
def create_retest_endpoint(bug_id: str, request: BugRetestCreate) -> BugDetail:
    try:
        bug = add_retest(bug_id, request)
    except BugLinkNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except BugWorkflowConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found.")
    return BugDetail.model_validate(bug)


@router.post(
    "/api/v1/bugs/{bug_id}/archive",
    response_model=BugDetail,
    tags=["bug tracker"],
)
def archive_bug_endpoint(bug_id: str) -> BugDetail:
    bug = archive_bug(bug_id, archived=True)
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found.")
    return BugDetail.model_validate(bug)


@router.post(
    "/api/v1/bugs/{bug_id}/restore",
    response_model=BugDetail,
    tags=["bug tracker"],
)
def restore_bug_endpoint(bug_id: str) -> BugDetail:
    bug = archive_bug(bug_id, archived=False)
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found.")
    return BugDetail.model_validate(bug)
