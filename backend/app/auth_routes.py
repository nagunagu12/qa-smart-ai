import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from backend.app import auth_store
from backend.app.auth_schemas import (
    ChangePasswordRequest,
    CreateUserRequest,
    LoginRequest,
    ResetPasswordRequest,
    SessionInfo,
    UpdateUserRequest,
    UserPublic,
    WorkspaceAccess,
)
from backend.app.security import (
    FAILURE_WINDOW,
    MAX_FAILURES_PER_EMAIL,
    MAX_FAILURES_PER_IP,
    SESSION_COOKIE,
    Principal,
    admin_access,
    client_ip,
    cookie_samesite,
    cookie_secure,
    current_principal,
    hash_password,
    principal_for_token,
    idle_timeout,
    new_token,
    require_valid_password,
    session_lifetime,
    verify_password,
)


router = APIRouter(tags=["authentication"])
users_router = APIRouter(tags=["users"], dependencies=[Depends(admin_access)])

_INVALID_LOGIN = HTTPException(status_code=401, detail="Email or password is incorrect.")


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(session_lifetime().total_seconds()),
        httponly=True,
        secure=cookie_secure(),
        samesite=cookie_samesite(),
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE, path="/", httponly=True, secure=cookie_secure(), samesite=cookie_samesite()
    )


def session_info(principal: Principal) -> SessionInfo:
    """Signed-in user, CSRF token, selected workspace with effective role, and accessible workspaces."""
    user = auth_store.get_user(principal.user_id)
    workspaces = [WorkspaceAccess.model_validate(w)
                  for w in auth_store.accessible_workspaces(principal.user_id, is_admin=principal.is_admin)]
    current = next((w for w in workspaces if w.id == principal.workspace_id), None)
    return SessionInfo(
        user=UserPublic.model_validate(user), csrf_token=principal.csrf_token, workspace=current,
        effective_role=principal.workspace_role, workspaces=workspaces,
    )


@router.post("/api/v1/auth/login", response_model=SessionInfo)
def login(payload: LoginRequest, request: Request, response: Response) -> SessionInfo:
    ip_address = client_ip(request)
    if (
        auth_store.recent_failures(email=payload.email, window=FAILURE_WINDOW) >= MAX_FAILURES_PER_EMAIL
        or auth_store.recent_failures(ip_address=ip_address, window=FAILURE_WINDOW) >= MAX_FAILURES_PER_IP
    ):
        auth_store.record_event("login_rate_limited", email=payload.email, ip_address=ip_address)
        raise HTTPException(status_code=429, detail="Too many sign-in attempts. Try again in 15 minutes.")

    user = auth_store.find_user_for_login(payload.email)
    password_ok = verify_password(user["password_hash"] if user else None, payload.password)
    if not user or not password_ok or not user["is_active"]:
        auth_store.record_attempt(email=payload.email, ip_address=ip_address, succeeded=False)
        auth_store.record_event(
            "login_failure", user_id=user["id"] if user else None, email=payload.email, ip_address=ip_address
        )
        raise _INVALID_LOGIN

    auth_store.purge_expired(idle_timeout(), session_lifetime())
    token, csrf_token = new_token(), new_token()
    workspace_id = auth_store.fallback_workspace(
        user["id"], is_admin=user["role"] == "Admin", preferred=user.get("last_workspace_id"),
    )
    auth_store.create_session(
        token=token, user_id=user["id"], csrf_token=csrf_token,
        ip_address=ip_address, user_agent=request.headers.get("user-agent", ""), workspace_id=workspace_id,
    )
    auth_store.record_attempt(email=payload.email, ip_address=ip_address, succeeded=True)
    auth_store.record_login(user["id"])
    auth_store.record_event("login_success", user_id=user["id"], email=payload.email, ip_address=ip_address)
    _set_session_cookie(response, token)
    return session_info(principal_for_token(token))


@router.post("/api/v1/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response) -> Response:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        session = auth_store.get_session(token)
        if session:
            auth_store.delete_session(session["token_hash"])
            auth_store.record_event("logout", user_id=session["id"], email=session["email"],
                                    ip_address=client_ip(request))
    response.status_code = status.HTTP_204_NO_CONTENT
    _clear_session_cookie(response)
    return response


@router.get("/api/v1/auth/me", response_model=SessionInfo)
def me(principal: Principal = Depends(current_principal)) -> SessionInfo:
    return session_info(principal)


@router.post("/api/v1/auth/change-password", response_model=SessionInfo)
def change_password(
    payload: ChangePasswordRequest, request: Request, principal: Principal = Depends(current_principal)
) -> SessionInfo:
    if not verify_password(auth_store.get_password_hash(principal.user_id), payload.current_password):
        raise HTTPException(status_code=400, detail="The current password is incorrect.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=422, detail="Choose a password different from the current one.")
    require_valid_password(payload.new_password, email=principal.email)
    auth_store.set_password(principal.user_id, hash_password(payload.new_password), must_change_password=False)
    auth_store.revoke_user_sessions(principal.user_id, keep_token_hash=principal.token_hash)
    auth_store.record_event("password_changed", user_id=principal.user_id, actor_user_id=principal.user_id,
                            email=principal.email, ip_address=client_ip(request))
    return session_info(current_principal_after_change(principal))


# ---- user management (Admin only) ------------------------------------------------------------

@users_router.get("/api/v1/users", response_model=list[UserPublic])
def list_users() -> list[UserPublic]:
    return [UserPublic.model_validate(user) for user in auth_store.list_users()]


@users_router.post("/api/v1/users", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: CreateUserRequest, request: Request, principal: Principal = Depends(admin_access)
) -> UserPublic:
    require_valid_password(payload.temporary_password, email=payload.email)
    if payload.workspace_id is not None:
        if payload.workspace_role is None:
            raise HTTPException(status_code=422, detail="Choose a role for the selected workspace.")
        workspace = auth_store.get_workspace(payload.workspace_id)
        if workspace is None or workspace["is_archived"]:
            raise HTTPException(status_code=404, detail="Workspace not found.")
    try:
        user = auth_store.create_user(
            email=payload.email, display_name=payload.display_name, role=payload.role,
            password_hash=hash_password(payload.temporary_password), must_change_password=True,
        )
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="A user with this email already exists.") from exc
    if payload.workspace_id is not None:
        auth_store.set_member(payload.workspace_id, user["id"], payload.workspace_role, added_by=principal.user_id)
    auth_store.record_event(
        "user_created", user_id=user["id"], actor_user_id=principal.user_id, email=user["email"],
        ip_address=client_ip(request),
        detail=f"role={user['role']} workspace={payload.workspace_id} workspace_role={payload.workspace_role}",
    )
    return UserPublic.model_validate(user)


@users_router.patch("/api/v1/users/{user_id}", response_model=UserPublic)
def update_user(
    user_id: int, payload: UpdateUserRequest, request: Request, principal: Principal = Depends(admin_access)
) -> UserPublic:
    before = auth_store.get_user(user_id)
    if before is None:
        raise HTTPException(status_code=404, detail="User not found.")
    try:
        user = auth_store.update_user(user_id, payload.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    access_changed = user["role"] != before["role"] or user["is_active"] != before["is_active"]
    if access_changed:
        keep = principal.token_hash if user_id == principal.user_id and user["is_active"] else None
        auth_store.revoke_user_sessions(user_id, keep_token_hash=keep)
    auth_store.record_event(
        "user_updated", user_id=user_id, actor_user_id=principal.user_id, email=user["email"],
        ip_address=client_ip(request),
        detail=f"role {before['role']}->{user['role']}; active {before['is_active']}->{user['is_active']}",
    )
    return UserPublic.model_validate(user)


@users_router.post("/api/v1/users/{user_id}/reset-password", response_model=UserPublic)
def reset_password(
    user_id: int, payload: ResetPasswordRequest, request: Request, principal: Principal = Depends(admin_access)
) -> UserPublic:
    user = auth_store.get_user(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    require_valid_password(payload.temporary_password, email=user["email"])
    auth_store.set_password(user_id, hash_password(payload.temporary_password), must_change_password=True)
    auth_store.revoke_user_sessions(user_id)
    auth_store.record_event("password_reset", user_id=user_id, actor_user_id=principal.user_id,
                            email=user["email"], ip_address=client_ip(request))
    return UserPublic.model_validate(auth_store.get_user(user_id))


def current_principal_after_change(principal: Principal) -> Principal:
    """Re-read the session after a change (for example a password change) so the response is current."""
    session = auth_store.get_session_by_hash(principal.token_hash)
    if session is None:
        return principal
    return Principal(**{**principal.__dict__, "must_change_password": bool(session["must_change_password"])})
