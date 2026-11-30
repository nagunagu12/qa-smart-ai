"""Workspace management, selection and membership.

* Any signed-in user lists the workspaces they can open and switches between them.
* Account Admins create, rename and archive workspaces (no deletion: records are never lost).
* A workspace's Managers (and account Admins) manage its members.
Workspaces a caller cannot access answer 404, so their existence is not revealed.
"""
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from backend.app import auth_store
from backend.app.auth_routes import session_info
from backend.app.auth_schemas import (
    MemberAdd,
    MemberPublic,
    MemberRoleUpdate,
    SessionInfo,
    WorkspaceAccess,
    WorkspaceCreate,
    WorkspaceUpdate,
)
from backend.app.security import Principal, admin_access, client_ip, current_principal, principal_for_token, SESSION_COOKIE


router = APIRouter(tags=["workspaces"])
_NOT_FOUND = HTTPException(status_code=404, detail="Workspace not found.")


def _accessible(principal: Principal, workspace_id: int) -> dict:
    for workspace in auth_store.accessible_workspaces(principal.user_id, is_admin=principal.is_admin):
        if workspace["id"] == workspace_id:
            return workspace
    raise _NOT_FOUND


def _require_manager(principal: Principal, workspace_id: int) -> dict:
    workspace = _accessible(principal, workspace_id)
    if not principal.is_admin and workspace["role"] != "Manager":
        raise HTTPException(status_code=403, detail="Only this workspace's Managers can manage its members.")
    return workspace


@router.get("/api/v1/workspaces", response_model=list[WorkspaceAccess])
def list_workspaces(principal: Principal = Depends(current_principal)) -> list[WorkspaceAccess]:
    return [WorkspaceAccess.model_validate(w)
            for w in auth_store.accessible_workspaces(principal.user_id, is_admin=principal.is_admin)]


@router.post("/api/v1/workspaces", response_model=WorkspaceAccess, status_code=status.HTTP_201_CREATED)
def create_workspace(
    payload: WorkspaceCreate, request: Request, principal: Principal = Depends(admin_access)
) -> WorkspaceAccess:
    try:
        workspace = auth_store.create_workspace(payload.name, payload.description, created_by=principal.user_id)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="A workspace with this name already exists.") from exc
    auth_store.record_event("workspace_created", actor_user_id=principal.user_id, email=principal.email,
                            ip_address=client_ip(request), detail=f"workspace={workspace['id']} {workspace['name']}")
    return WorkspaceAccess.model_validate({**workspace, "role": None, "member_count": 0})


@router.patch("/api/v1/workspaces/{workspace_id}", response_model=WorkspaceAccess)
def update_workspace(
    workspace_id: int, payload: WorkspaceUpdate, request: Request, principal: Principal = Depends(admin_access)
) -> WorkspaceAccess:
    if auth_store.get_workspace(workspace_id) is None:
        raise _NOT_FOUND
    try:
        workspace = auth_store.update_workspace(workspace_id, payload.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="A workspace with this name already exists.") from exc
    auth_store.record_event("workspace_updated", actor_user_id=principal.user_id, email=principal.email,
                            ip_address=client_ip(request), detail=f"workspace={workspace_id} {payload.model_dump(exclude_none=True)}")
    return WorkspaceAccess.model_validate(_accessible(principal, workspace_id) | {"name": workspace["name"]})


@router.post("/api/v1/workspaces/{workspace_id}/select", response_model=SessionInfo)
def select_workspace(workspace_id: int, request: Request, principal: Principal = Depends(current_principal)) -> SessionInfo:
    workspace = _accessible(principal, workspace_id)
    if workspace["is_archived"]:
        raise HTTPException(status_code=409, detail="This workspace is archived.")
    auth_store.select_session_workspace(principal.token_hash, principal.user_id, workspace_id)
    return session_info(principal_for_token(request.cookies[SESSION_COOKIE]))


@router.get("/api/v1/workspaces/{workspace_id}/members", response_model=list[MemberPublic])
def list_members(workspace_id: int, principal: Principal = Depends(current_principal)) -> list[MemberPublic]:
    _require_manager(principal, workspace_id)
    return [MemberPublic.model_validate(m) for m in auth_store.list_members(workspace_id)]


@router.post("/api/v1/workspaces/{workspace_id}/members", response_model=list[MemberPublic], status_code=status.HTTP_201_CREATED)
def add_member(
    workspace_id: int, payload: MemberAdd, request: Request, principal: Principal = Depends(current_principal)
) -> list[MemberPublic]:
    _require_manager(principal, workspace_id)
    user = auth_store.find_user_for_login(payload.email)
    if user is None or not user["is_active"]:
        raise HTTPException(status_code=404, detail="No active account uses that email. An Admin can create it on the Users page.")
    if auth_store.membership_role(workspace_id, user["id"]) is not None:
        raise HTTPException(status_code=409, detail="This person is already a member. Change their role instead.")
    auth_store.set_member(workspace_id, user["id"], payload.role, added_by=principal.user_id)
    auth_store.record_event("member_added", user_id=user["id"], actor_user_id=principal.user_id, email=user["email"],
                            ip_address=client_ip(request), detail=f"workspace={workspace_id} role={payload.role}")
    return [MemberPublic.model_validate(m) for m in auth_store.list_members(workspace_id)]


@router.patch("/api/v1/workspaces/{workspace_id}/members/{user_id}", response_model=list[MemberPublic])
def change_member_role(
    workspace_id: int, user_id: int, payload: MemberRoleUpdate, request: Request,
    principal: Principal = Depends(current_principal),
) -> list[MemberPublic]:
    _require_manager(principal, workspace_id)
    if auth_store.membership_role(workspace_id, user_id) is None:
        raise HTTPException(status_code=404, detail="Member not found.")
    try:
        auth_store.set_member(workspace_id, user_id, payload.role, added_by=principal.user_id)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    auth_store.record_event("member_role_changed", user_id=user_id, actor_user_id=principal.user_id,
                            ip_address=client_ip(request), detail=f"workspace={workspace_id} role={payload.role}")
    return [MemberPublic.model_validate(m) for m in auth_store.list_members(workspace_id)]


@router.delete("/api/v1/workspaces/{workspace_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(
    workspace_id: int, user_id: int, request: Request, principal: Principal = Depends(current_principal)
) -> Response:
    _require_manager(principal, workspace_id)
    try:
        removed = auth_store.remove_member(workspace_id, user_id)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if not removed:
        raise HTTPException(status_code=404, detail="Member not found.")
    auth_store.record_event("member_removed", user_id=user_id, actor_user_id=principal.user_id,
                            ip_address=client_ip(request), detail=f"workspace={workspace_id}")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
