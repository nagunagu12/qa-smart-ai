from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


# Account level: Admin = platform administrator (creates workspaces, manages all accounts).
AccountRole = Literal["Admin", "Member"]
ACCOUNT_ROLES: tuple[str, ...] = ("Admin", "Member")
# Workspace level.
WorkspaceRole = Literal["Manager", "QA Tester", "Viewer"]
WORKSPACE_ROLES: tuple[str, ...] = ("Manager", "QA Tester", "Viewer")
WRITE_ROLES: frozenset[str] = frozenset({"Manager", "QA Tester"})

PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 128


def normalize_email(value: str) -> str:
    return value.strip().lower()


class _EmailModel(BaseModel):
    @field_validator("email", check_fields=False)
    @classmethod
    def email_must_look_valid(cls, value: str) -> str:
        email = normalize_email(value)
        local, at, domain = email.partition("@")
        if not at or not local or "." not in domain or " " in email or domain.startswith("."):
            raise ValueError("Enter a valid email address.")
        return email


class LoginRequest(_EmailModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=254)
    # Length is not validated here so that sign-in errors stay generic.
    password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


class UserPublic(BaseModel):
    id: int
    email: str
    display_name: str
    role: AccountRole
    is_active: bool
    must_change_password: bool
    created_at: str
    last_login_at: str | None = None


class WorkspaceAccess(BaseModel):
    id: int
    name: str
    description: str = ""
    is_archived: bool = False
    role: WorkspaceRole | None = None  # None = account Admin without explicit membership
    member_count: int = 0


class SessionInfo(BaseModel):
    user: UserPublic
    csrf_token: str
    workspace: WorkspaceAccess | None = None
    effective_role: WorkspaceRole | None = None
    workspaces: list[WorkspaceAccess] = []


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


class CreateUserRequest(_EmailModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    email: str = Field(min_length=3, max_length=254)
    display_name: str = Field(min_length=1, max_length=120)
    role: AccountRole = "Member"
    temporary_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    workspace_id: int | None = Field(default=None, ge=1)
    workspace_role: WorkspaceRole | None = None


class UpdateUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    role: AccountRole | None = None
    is_active: bool | None = None


class ResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    temporary_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


class WorkspaceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)


class WorkspaceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    is_archived: bool | None = None


class MemberPublic(BaseModel):
    user_id: int
    email: str
    display_name: str
    account_role: AccountRole
    is_active: bool
    role: WorkspaceRole
    added_at: str


class MemberAdd(_EmailModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=254)
    role: WorkspaceRole


class MemberRoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: WorkspaceRole
