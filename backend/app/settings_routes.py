import sqlite3

from fastapi import APIRouter, HTTPException

from backend.app.ai_provider import (
    get_ai_provider_config,
    provider_configuration_status,
    test_provider_connection,
)
from backend.app.database import connection_scope
from backend.app.settings_schemas import (
    ProviderConnectionResult,
    ProviderStatus,
    SettingsResponse,
    SystemInformation,
    WorkspaceSettings,
)
from backend.app.settings_store import get_settings, reset_settings, save_settings
from backend.app.version import APP_VERSION


router = APIRouter()


def _settings_response(settings: WorkspaceSettings) -> SettingsResponse:
    provider = provider_configuration_status(settings)
    try:
        with connection_scope() as connection:
            connection.execute("SELECT 1").fetchone()
        database_connected = True
    except sqlite3.Error:
        database_connected = False

    return SettingsResponse(
        settings=settings,
        provider_status=ProviderStatus.model_validate(provider),
        system_info=SystemInformation(
            application_name="QA Smart AI",
            version=APP_VERSION,
            api_health="healthy",
            database_connected=database_connected,
        ),
    )


@router.get(
    "/api/v1/settings",
    response_model=SettingsResponse,
    tags=["settings"],
)
def read_settings() -> SettingsResponse:
    return _settings_response(get_settings())


@router.put(
    "/api/v1/settings",
    response_model=SettingsResponse,
    tags=["settings"],
)
def update_settings(settings: WorkspaceSettings) -> SettingsResponse:
    saved = save_settings(settings)
    return _settings_response(saved)


@router.post(
    "/api/v1/settings/reset",
    response_model=SettingsResponse,
    tags=["settings"],
)
def restore_default_settings() -> SettingsResponse:
    return _settings_response(reset_settings())


@router.post(
    "/api/v1/settings/test-connection",
    response_model=ProviderConnectionResult,
    tags=["settings"],
)
async def test_ai_connection() -> ProviderConnectionResult:
    settings = get_settings()
    provider_status = provider_configuration_status(settings)
    if provider_status["selected_provider"] == "mock":
        return ProviderConnectionResult(
            success=True,
            message="Mock AI is ready. No external connection was made.",
        )

    try:
        config = get_ai_provider_config()
    except HTTPException as exc:
        return ProviderConnectionResult(success=False, message=str(exc.detail))

    success, message = await test_provider_connection(config)
    return ProviderConnectionResult(success=success, message=message)
