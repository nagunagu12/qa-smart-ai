import json
import sqlite3
from datetime import datetime, timezone
from typing import Any

from backend.app.database import get_connection, is_postgres
from backend.app.voice_analyzer_schemas import (
    VoiceAnalysisCall,
    VoiceAnalysisRecord,
    VoiceAnalysisResult,
)


class AnalysisLinkNotFound(KeyError):
    pass

class AnalysisNotFound(KeyError):
    pass


def _connect() -> sqlite3.Connection:
    if is_postgres():  # schema is created once per workspace (pg_schema)
        return get_connection()
    from backend.app.bug_report_store import _connect as connect_bug_reports

    connection = connect_bug_reports()
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS voice_analyses (
            analysis_id TEXT PRIMARY KEY,
            project_name TEXT NOT NULL,
            campaign_name TEXT NOT NULL,
            call_id TEXT NOT NULL,
            call_date TEXT NOT NULL,
            call_duration_seconds INTEGER,
            language TEXT NOT NULL CHECK (
                language IN ('English', 'Hindi', 'Hinglish', 'Telugu')
            ),
            test_scenario TEXT NOT NULL,
            expected_behavior_or_business_rules TEXT NOT NULL,
            additional_qa_notes TEXT NOT NULL DEFAULT '',
            linked_test_case_id TEXT,
            transcript TEXT,
            result_json TEXT NOT NULL,
            provider TEXT NOT NULL CHECK (provider IN ('mock', 'openai-compatible')),
            is_mock INTEGER NOT NULL CHECK (is_mock IN (0, 1)),
            review_status TEXT NOT NULL CHECK (review_status IN ('Unverified', 'Verified')),
            reviewed_by TEXT,
            reviewed_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_voice_analyses_project "
        "ON voice_analyses(project_name COLLATE NOCASE)"
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_voice_analyses_campaign "
        "ON voice_analyses(campaign_name COLLATE NOCASE)"
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_voice_analyses_call_id "
        "ON voice_analyses(call_id COLLATE NOCASE)"
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_voice_analyses_status "
        "ON voice_analyses(review_status, created_at DESC)"
    )
    connection.commit()
    return connection


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _validate_test_case_link(call: VoiceAnalysisCall) -> None:
    if not call.linked_test_case_id:
        return
    from backend.app.test_case_store import get_test_case

    if get_test_case(call.linked_test_case_id) is None:
        raise AnalysisLinkNotFound("The linked test case does not exist.")


def _analysis_from_row(
    connection: sqlite3.Connection,
    row: sqlite3.Row,
) -> dict[str, Any]:
    call = {
        "project_name": row["project_name"],
        "campaign_name": row["campaign_name"],
        "call_id": row["call_id"],
        "call_date": row["call_date"],
        "call_duration_seconds": row["call_duration_seconds"],
        "language": row["language"],
        "test_scenario": row["test_scenario"],
        "expected_behavior_or_business_rules": row[
            "expected_behavior_or_business_rules"
        ],
        "transcript": row["transcript"],
        "additional_qa_notes": row["additional_qa_notes"],
        "linked_test_case_id": row["linked_test_case_id"],
    }
    result = json.loads(row["result_json"])
    bug_rows = connection.execute(
        """
        SELECT source_finding_id, bug_id
        FROM bug_reports
        WHERE source_analysis_id = ?
        """,
        (row["analysis_id"],),
    ).fetchall()
    linked_bugs = {item["source_finding_id"]: item["bug_id"] for item in bug_rows}
    for finding in result["identified_defects"]:
        finding["linked_bug_id"] = linked_bugs.get(finding["finding_id"])
    return {
        "analysis_id": row["analysis_id"],
        "call": call,
        "result": result,
        "provider": row["provider"],
        "is_mock": bool(row["is_mock"]),
        "review_status": row["review_status"],
        "transcript_saved": row["transcript"] is not None,
        "reviewed_by": row["reviewed_by"],
        "reviewed_at": row["reviewed_at"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def save_analysis(
    *,
    analysis_id: str,
    call: VoiceAnalysisCall,
    result: VoiceAnalysisResult,
    provider: str,
    is_mock: bool,
    save_transcript: bool,
) -> dict[str, Any]:
    _validate_test_case_link(call)
    if save_transcript and not call.transcript:
        raise ValueError("Transcript retention was requested but no transcript was supplied.")

    now = _now()
    connection = _connect()
    try:
        with connection:
            metadata = call.model_dump(mode="json", exclude={"transcript"})
            connection.execute(
                """
                INSERT INTO voice_analyses (
                    analysis_id, project_name, campaign_name, call_id, call_date,
                    call_duration_seconds, language, test_scenario,
                    expected_behavior_or_business_rules, additional_qa_notes,
                    linked_test_case_id, transcript, result_json, provider, is_mock,
                    review_status, reviewed_by, reviewed_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unverified',
                          NULL, NULL, ?, ?)
                """,
                (
                    analysis_id,
                    call.project_name,
                    call.campaign_name,
                    call.call_id,
                    call.call_date.isoformat(),
                    call.call_duration_seconds,
                    call.language,
                    call.test_scenario,
                    call.expected_behavior_or_business_rules,
                    call.additional_qa_notes,
                    call.linked_test_case_id,
                    call.transcript if save_transcript else None,
                    result.model_dump_json(),
                    provider,
                    int(is_mock),
                    now,
                    now,
                ),
            )
        record = get_analysis(analysis_id)
        if record is None:
            raise RuntimeError("The saved voice analysis could not be retrieved.")
        return record
    finally:
        connection.close()


def update_analysis(
    analysis_id: str,
    *,
    call: VoiceAnalysisCall,
    result: VoiceAnalysisResult,
    save_transcript: bool,
) -> dict[str, Any] | None:
    _validate_test_case_link(call)
    if save_transcript and not call.transcript:
        raise ValueError("Transcript retention was requested but no transcript was supplied.")

    connection = _connect()
    try:
        with connection:
            existing = connection.execute(
                "SELECT analysis_id FROM voice_analyses WHERE analysis_id = ?",
                (analysis_id,),
            ).fetchone()
            if existing is None:
                return None
            connection.execute(
                """
                UPDATE voice_analyses
                SET project_name = ?, campaign_name = ?, call_id = ?, call_date = ?,
                    call_duration_seconds = ?, language = ?, test_scenario = ?,
                    expected_behavior_or_business_rules = ?, additional_qa_notes = ?,
                    linked_test_case_id = ?, transcript = ?, result_json = ?,
                    review_status = 'Unverified', reviewed_by = NULL,
                    reviewed_at = NULL, updated_at = ?
                WHERE analysis_id = ?
                """,
                (
                    call.project_name,
                    call.campaign_name,
                    call.call_id,
                    call.call_date.isoformat(),
                    call.call_duration_seconds,
                    call.language,
                    call.test_scenario,
                    call.expected_behavior_or_business_rules,
                    call.additional_qa_notes,
                    call.linked_test_case_id,
                    call.transcript if save_transcript else None,
                    result.model_dump_json(),
                    _now(),
                    analysis_id,
                ),
            )
        return get_analysis(analysis_id)
    finally:
        connection.close()


def get_analysis(analysis_id: str) -> dict[str, Any] | None:
    connection = _connect()
    try:
        row = connection.execute(
            "SELECT * FROM voice_analyses WHERE analysis_id = ?",
            (analysis_id,),
        ).fetchone()
        return _analysis_from_row(connection, row) if row is not None else None
    finally:
        connection.close()


def get_finding(analysis_id: str, finding_id: str) -> dict[str, Any] | None:
    analysis = get_analysis(analysis_id)
    if analysis is None:
        return None
    for finding in analysis["result"]["identified_defects"]:
        if finding["finding_id"] == finding_id:
            return finding
    return None


def list_analyses(
    *,
    query: str | None = None,
    project: str | None = None,
    campaign: str | None = None,
    call_id: str | None = None,
    status: str | None = None,
    review_status: str | None = None,
    page: int | None = 1,
    page_size: int | None = 10,
) -> tuple[list[dict[str, Any]], int]:
    conditions: list[str] = []
    values: list[Any] = []
    if query:
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        conditions.append(
            "(analysis_id LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "project_name LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "campaign_name LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "call_id LIKE ? ESCAPE '\\' COLLATE NOCASE)"
        )
        values.extend([pattern] * 4)
    for column, value in (
        ("project_name", project),
        ("campaign_name", campaign),
        ("call_id", call_id),
    ):
        if value:
            escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            conditions.append(f"{column} LIKE ? ESCAPE '\\' COLLATE NOCASE")
            values.append(f"%{escaped}%")
    if review_status:
        conditions.append("review_status = ? COLLATE NOCASE")
        values.append(review_status)
    if status:
        conditions.append("json_extract(result_json, '$.suggested_status') = ? COLLATE NOCASE")
        values.append(status)
    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    connection = _connect()
    try:
        total = connection.execute(
            f"SELECT COUNT(*) AS count FROM voice_analyses {where_clause}",
            values,
        ).fetchone()["count"]
        pagination = ""
        pagination_values: list[int] = []
        if page is not None and page_size is not None:
            pagination = "LIMIT ? OFFSET ?"
            pagination_values = [page_size, (page - 1) * page_size]
        rows = connection.execute(
            f"""
            SELECT * FROM voice_analyses {where_clause}
            ORDER BY created_at DESC, analysis_id ASC {pagination}
            """,
            [*values, *pagination_values],
        ).fetchall()
        return [_analysis_from_row(connection, row) for row in rows], total
    finally:
        connection.close()


def mark_reviewed(analysis_id: str, reviewed_by: str) -> dict[str, Any] | None:
    connection = _connect()
    try:
        with connection:
            cursor = connection.execute(
                """
                UPDATE voice_analyses
                SET review_status = 'Verified', reviewed_by = ?, reviewed_at = ?,
                    updated_at = ?
                WHERE analysis_id = ?
                """,
                (reviewed_by, _now(), _now(), analysis_id),
            )
            if cursor.rowcount == 0:
                return None
        return get_analysis(analysis_id)
    finally:
        connection.close()
