import json
import os

from backend.app.database import connection_scope, is_postgres
from backend.app.settings_schemas import WorkspaceSettings


def _ensure_table(connection) -> None:
    if is_postgres():  # created with the workspace schema (pg_schema)
        return
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS workspace_settings (
            settings_id INTEGER PRIMARY KEY CHECK (settings_id = 1),
            settings_json TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    )


def _read_saved_settings() -> dict[str, object] | None:
    with connection_scope() as connection:
        _ensure_table(connection)
        row = connection.execute(
            "SELECT settings_json FROM workspace_settings WHERE settings_id = 1"
        ).fetchone()
    if row is None:
        return None
    return json.loads(row["settings_json"])


def get_settings() -> WorkspaceSettings:
    saved = _read_saved_settings()
    if saved is not None:
        return WorkspaceSettings.model_validate(saved)

    defaults = WorkspaceSettings().model_dump()
    provider = os.environ.get("AI_PROVIDER", "mock").strip().lower()
    if provider in {"mock", "openai-compatible"}:
        defaults["ai_provider"] = provider
    defaults["ai_model"] = os.environ.get("LLM_MODEL", "").strip()
    return WorkspaceSettings.model_validate(defaults)


def has_saved_settings() -> bool:
    return _read_saved_settings() is not None


def save_settings(settings: WorkspaceSettings) -> WorkspaceSettings:
    serialized = json.dumps(settings.model_dump(), ensure_ascii=True)
    with connection_scope() as connection:
        _ensure_table(connection)
        connection.execute(
            """
            INSERT INTO workspace_settings (settings_id, settings_json, updated_at)
            VALUES (1, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(settings_id) DO UPDATE SET
                settings_json = excluded.settings_json,
                updated_at = CURRENT_TIMESTAMP
            """,
            (serialized,),
        )
    return settings


def reset_settings() -> WorkspaceSettings:
    return save_settings(WorkspaceSettings())
