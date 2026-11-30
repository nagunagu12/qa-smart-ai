import sqlite3
import secrets
from datetime import datetime, timezone
from typing import Any

from backend.app.bug_report_store import _connect as connect_bug_reports
from backend.app.bug_tracker_schemas import BugCreate, BugRetestCreate, BugUpdate


class BugLinkNotFound(KeyError):
    pass


class BugWorkflowConflict(ValueError):
    pass


def _connect() -> sqlite3.Connection:
    return connect_bug_reports()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _bug_from_row(row: sqlite3.Row) -> dict[str, Any]:
    result = {key: row[key] for key in row.keys()}
    result["module_name"] = result.pop("module")
    result.pop("transcript_or_evidence", None)
    result["is_archived"] = bool(result["is_archived"])
    return result


def _validate_links(
    values: dict[str, Any],
    *,
    creating: bool = False,
    retest_result: str | None = None,
    current_bug_id: str | None = None,
) -> dict[str, Any]:
    test_case_id = values.get("linked_test_case_id")
    execution_id = values.get("linked_execution_id")

    if execution_id is not None:
        from backend.app.execution_store import _connect as connect_executions

        connection = connect_executions()
        try:
            execution = connection.execute(
                """
                SELECT execution_id, test_case_id, status, actual_result,
                       observation, evidence, environment
                FROM test_executions
                WHERE execution_id = ?
                """,
                (execution_id,),
            ).fetchone()
        finally:
            connection.close()

        if execution is None:
            raise BugLinkNotFound("The linked test execution does not exist.")
        if test_case_id and test_case_id.upper() != execution["test_case_id"].upper():
            raise BugWorkflowConflict(
                "The linked execution belongs to a different test case."
            )
        values["linked_test_case_id"] = execution["test_case_id"]
        if creating and execution["status"] != "Fail":
            raise BugWorkflowConflict(
                "A bug can only be created from a failed test execution."
            )
        if retest_result and execution["status"] != retest_result:
            raise BugWorkflowConflict(
                "The retest result must match the linked test execution."
            )
        if not values.get("evidence"):
            values["evidence"] = execution["evidence"]
        if not values.get("actual_result"):
            values["actual_result"] = execution["actual_result"]
        if not values.get("observation"):
            values["observation"] = execution["observation"]
        values["environment"] = values.get("environment") or execution["environment"]

    if values.get("linked_test_case_id"):
        from backend.app.test_case_store import get_test_case

        test_case = get_test_case(values["linked_test_case_id"])
        if test_case is None:
            raise BugLinkNotFound("The linked test case does not exist.")
        values["linked_test_case_id"] = test_case["test_case_id"]

    analysis_id = values.get("source_analysis_id")
    finding_id = values.get("source_finding_id")
    if analysis_id and finding_id:
        from backend.app.voice_analyzer_store import get_finding

        finding = get_finding(analysis_id, finding_id)
        if finding is None:
            raise BugLinkNotFound("The linked voice-analysis finding does not exist.")
        linked_bug_id = finding.get("linked_bug_id")
        if linked_bug_id and (
            current_bug_id is None or linked_bug_id.upper() != current_bug_id.upper()
        ):
            raise BugWorkflowConflict(
                "A bug has already been created from this voice-analysis finding."
            )

    return values


def _add_execution_link(
    connection: sqlite3.Connection,
    *,
    bug_id: str,
    execution_id: int,
    test_case_id: str,
    relation_type: str,
    retest_id: int | None = None,
    linked_at: str | None = None,
) -> None:
    connection.execute(
        """
        INSERT INTO bug_execution_links (
            bug_id, execution_id, test_case_id, relation_type, retest_id, linked_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            bug_id,
            execution_id,
            test_case_id,
            relation_type,
            retest_id,
            linked_at or _now(),
        ),
    )


def _record_status(
    connection: sqlite3.Connection,
    *,
    bug_id: str,
    previous_status: str | None,
    to_status: str,
    changed_by: str = "",
    notes: str = "",
    changed_at: str | None = None,
) -> None:
    connection.execute(
        """
        INSERT INTO bug_status_history (
            bug_id, previous_status, to_status, changed_at, changed_by, notes
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            bug_id,
            previous_status,
            to_status,
            changed_at or _now(),
            changed_by,
            notes,
        ),
    )


def create_bug(request: BugCreate) -> dict[str, Any]:
    values = _validate_links(request.model_dump(), creating=True)
    now = _now()
    bug_id = f"BUG-{secrets.token_hex(8).upper()}"
    data = {
        **values,
        "bug_id": bug_id,
        "module": values.pop("module_name"),
        "transcript_or_evidence": values["evidence"],
        "retest_result": None,
        "created_at": now,
        "updated_at": now,
        "is_archived": 0,
    }
    columns = (
        "bug_id",
        "project_name",
        "bug_title",
        "module",
        "environment",
        "bug_description",
        "preconditions",
        "steps_to_reproduce",
        "expected_result",
        "actual_result",
        "severity",
        "priority",
        "reproducibility",
        "status",
        "evidence",
        "business_impact",
        "load_id",
        "campaign_id",
        "transcript_or_evidence",
        "test_data",
        "observation",
        "linked_test_case_id",
        "linked_execution_id",
        "reported_by",
        "assigned_to",
        "resolution_notes",
        "source_analysis_id",
        "source_finding_id",
        "retest_result",
        "created_at",
        "updated_at",
        "is_archived",
    )
    connection = _connect()
    try:
        with connection:
            connection.execute(
                f"""
                INSERT INTO bug_reports ({", ".join(columns)})
                VALUES ({", ".join("?" for _ in columns)})
                """,
                [data[column] for column in columns],
            )
            _record_status(
                connection,
                bug_id=bug_id,
                previous_status=None,
                to_status=request.status,
                changed_by=request.reported_by,
                notes="Bug report created.",
                changed_at=now,
            )
            if request.linked_execution_id is not None:
                _add_execution_link(
                    connection,
                    bug_id=bug_id,
                    execution_id=request.linked_execution_id,
                    test_case_id=values["linked_test_case_id"],
                    relation_type="initial",
                    linked_at=now,
                )
        bug = get_bug(bug_id)
        if bug is None:
            raise RuntimeError("The new bug could not be retrieved.")
        return bug
    finally:
        connection.close()


def list_bugs(
    *,
    query: str | None = None,
    module: str | None = None,
    severity: str | None = None,
    priority: str | None = None,
    status: str | None = None,
    assignee: str | None = None,
    archived: bool = False,
    page: int | None = 1,
    page_size: int | None = 10,
) -> tuple[list[dict[str, Any]], int]:
    conditions = ["is_archived = ?"]
    values: list[Any] = [int(archived)]
    if query:
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        conditions.append(
            "(bug_id LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "bug_title LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "bug_description LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "module LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "linked_test_case_id LIKE ? ESCAPE '\\' COLLATE NOCASE)"
        )
        values.extend([pattern] * 5)
    for column, value in (
        ("module", module),
        ("severity", severity),
        ("priority", priority),
        ("status", status),
        ("assigned_to", assignee),
    ):
        if value:
            conditions.append(f"{column} = ? COLLATE NOCASE")
            values.append(value)
    where_clause = f"WHERE {' AND '.join(conditions)}"
    connection = _connect()
    try:
        total = connection.execute(
            f"SELECT COUNT(*) AS count FROM bug_reports {where_clause}", values
        ).fetchone()["count"]
        pagination = ""
        pagination_values: list[int] = []
        if page is not None and page_size is not None:
            pagination = "LIMIT ? OFFSET ?"
            pagination_values = [page_size, (page - 1) * page_size]
        rows = connection.execute(
            f"""
            SELECT * FROM bug_reports
            {where_clause}
            ORDER BY created_at DESC, bug_id ASC
            {pagination}
            """,
            [*values, *pagination_values],
        ).fetchall()
        return [_bug_from_row(row) for row in rows], total
    finally:
        connection.close()


def get_bug(bug_id: str) -> dict[str, Any] | None:
    connection = _connect()
    try:
        row = connection.execute(
            "SELECT * FROM bug_reports WHERE UPPER(bug_id) = ?",
            (bug_id.upper(),),
        ).fetchone()
        if row is None:
            return None
        bug = _bug_from_row(row)
        bug["status_history"] = [
            dict(event)
            for event in connection.execute(
                """
                SELECT event_id, previous_status, to_status, changed_at, changed_by, notes
                FROM bug_status_history WHERE UPPER(bug_id) = ?
                ORDER BY event_id
                """,
                (bug_id.upper(),),
            ).fetchall()
        ]
        bug["retests"] = [
            dict(retest)
            for retest in connection.execute(
                """
                SELECT retest_id, bug_id, result, actual_result, observation, tester_name,
                       environment, evidence, linked_test_case_id, linked_execution_id,
                       created_at
                FROM bug_retests WHERE UPPER(bug_id) = ?
                ORDER BY retest_id
                """,
                (bug_id.upper(),),
            ).fetchall()
        ]
        bug["execution_links"] = [
            dict(link)
            for link in connection.execute(
                """
                SELECT link_id, execution_id, test_case_id, relation_type, retest_id, linked_at
                FROM bug_execution_links WHERE UPPER(bug_id) = ?
                ORDER BY link_id
                """,
                (bug_id.upper(),),
            ).fetchall()
        ]
        return bug
    finally:
        connection.close()


def update_bug(bug_id: str, request: BugUpdate) -> dict[str, Any] | None:
    values = _validate_links(request.model_dump(), current_bug_id=bug_id)
    connection = _connect()
    now = _now()
    try:
        with connection:
            existing = connection.execute(
                """
                SELECT linked_test_case_id, linked_execution_id, source_analysis_id,
                       source_finding_id, is_archived
                FROM bug_reports WHERE UPPER(bug_id) = ?
                """,
                (bug_id.upper(),),
            ).fetchone()
            if existing is None:
                return None
            if existing["is_archived"]:
                raise BugWorkflowConflict("Restore this archived bug before editing it.")
            if (
                existing["source_analysis_id"] != values.get("source_analysis_id")
                or existing["source_finding_id"] != values.get("source_finding_id")
            ):
                raise BugWorkflowConflict(
                    "The source voice-analysis finding cannot be changed after creation."
                )
            if (
                (existing["linked_test_case_id"] or "").upper()
                != (values.get("linked_test_case_id") or "").upper()
                or existing["linked_execution_id"] != values.get("linked_execution_id")
            ):
                raise BugWorkflowConflict(
                    "Linked test and execution history cannot be changed after creation."
                )
            module_name = values.pop("module_name")
            updates = {**values, "module": module_name, "updated_at": now}
            assignments = ", ".join(f"{column} = ?" for column in updates)
            connection.execute(
                f"UPDATE bug_reports SET {assignments} WHERE UPPER(bug_id) = ?",
                [*updates.values(), bug_id.upper()],
            )
        return get_bug(bug_id)
    finally:
        connection.close()


def transition_bug(
    bug_id: str,
    *,
    status: str,
    changed_by: str,
    notes: str,
) -> dict[str, Any] | None:
    allowed = {
        "Draft": {"Open"},
        "Open": {"In Progress"},
        "In Progress": {"Fixed"},
        "Fixed": {"Retest"},
        "Retest": {"Closed"},
        "Reopened": {"In Progress"},
        "Closed": {"Reopened"},
        "Resolved": {"Retest", "Reopened"},
    }
    connection = _connect()
    now = _now()
    try:
        with connection:
            bug = connection.execute(
                "SELECT status, is_archived FROM bug_reports WHERE UPPER(bug_id) = ?",
                (bug_id.upper(),),
            ).fetchone()
            if bug is None:
                return None
            if bug["is_archived"]:
                raise BugWorkflowConflict("Restore this archived bug before changing its status.")
            previous_status = bug["status"]
            if status not in allowed.get(previous_status, set()):
                raise BugWorkflowConflict(
                    f"The bug cannot move from {previous_status} to {status}."
                )
            if status == "Closed":
                retest = connection.execute(
                    """
                    SELECT result, evidence FROM bug_retests
                    WHERE UPPER(bug_id) = ? ORDER BY retest_id DESC LIMIT 1
                    """,
                    (bug_id.upper(),),
                ).fetchone()
                if retest is None or retest["result"] != "Pass" or not retest["evidence"].strip():
                    raise BugWorkflowConflict(
                        "A passing retest with evidence is required before closing this bug."
                    )
            connection.execute(
                """
                UPDATE bug_reports SET status = ?, updated_at = ?
                WHERE UPPER(bug_id) = ?
                """,
                (status, now, bug_id.upper()),
            )
            _record_status(
                connection,
                bug_id=bug_id,
                previous_status=previous_status,
                to_status=status,
                changed_by=changed_by,
                notes=notes,
                changed_at=now,
            )
        return get_bug(bug_id)
    finally:
        connection.close()


def add_retest(bug_id: str, request: BugRetestCreate) -> dict[str, Any] | None:
    data = _validate_links(
        request.model_dump(),
        retest_result=request.result if request.linked_execution_id is not None else None,
    )
    connection = _connect()
    now = _now()
    try:
        with connection:
            bug = connection.execute(
                "SELECT status, is_archived FROM bug_reports WHERE UPPER(bug_id) = ?",
                (bug_id.upper(),),
            ).fetchone()
            if bug is None:
                return None
            if bug["is_archived"]:
                raise BugWorkflowConflict("Restore this archived bug before recording a retest.")
            if bug["status"] != "Retest":
                raise BugWorkflowConflict("A retest can only be recorded while the bug is in Retest.")
            cursor = connection.execute(
                """
                INSERT INTO bug_retests (
                    bug_id, result, actual_result, observation, tester_name,
                    environment, evidence, linked_test_case_id, linked_execution_id,
                    created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    bug_id,
                    data["result"],
                    data["actual_result"],
                    data["observation"],
                    data["tester_name"],
                    data["environment"],
                    data["evidence"],
                    data.get("linked_test_case_id"),
                    data.get("linked_execution_id"),
                    now,
                ),
            )
            retest_id = cursor.lastrowid
            if data.get("linked_execution_id") is not None:
                _add_execution_link(
                    connection,
                    bug_id=bug_id,
                    execution_id=data["linked_execution_id"],
                    test_case_id=data["linked_test_case_id"],
                    relation_type="retest",
                    retest_id=retest_id,
                    linked_at=now,
                )
            next_status = "Reopened" if data["result"] == "Fail" else bug["status"]
            connection.execute(
                """
                UPDATE bug_reports SET retest_result = ?, status = ?, updated_at = ?
                WHERE UPPER(bug_id) = ?
                """,
                (data["result"], next_status, now, bug_id.upper()),
            )
            if next_status != bug["status"]:
                _record_status(
                    connection,
                    bug_id=bug_id,
                    previous_status=bug["status"],
                    to_status=next_status,
                    changed_by=data["tester_name"],
                    notes="Retest failed; bug reopened.",
                    changed_at=now,
                )
        return get_bug(bug_id)
    finally:
        connection.close()


def archive_bug(bug_id: str, *, archived: bool) -> dict[str, Any] | None:
    connection = _connect()
    try:
        with connection:
            cursor = connection.execute(
                """
                UPDATE bug_reports SET is_archived = ?, updated_at = ?
                WHERE UPPER(bug_id) = ?
                """,
                (int(archived), _now(), bug_id.upper()),
            )
            if cursor.rowcount == 0:
                return None
        return get_bug(bug_id)
    finally:
        connection.close()


def get_bug_summary() -> dict[str, int]:
    connection = _connect()
    try:
        counts = connection.execute(
            """
            SELECT
                COUNT(*) AS total_bugs,
                SUM(CASE WHEN status IN ('Open', 'Reopened') THEN 1 ELSE 0 END) AS open_bugs,
                SUM(CASE WHEN status IN ('In Progress', 'Fixed', 'Retest') THEN 1 ELSE 0 END)
                    AS in_progress_bugs,
                SUM(CASE WHEN status = 'Closed' THEN 1 ELSE 0 END) AS closed_bugs
            FROM bug_reports
            WHERE is_archived = 0
            """
        ).fetchone()
        return {key: int(counts[key] or 0) for key in (
            "total_bugs",
            "open_bugs",
            "in_progress_bugs",
            "closed_bugs",
        )}
    finally:
        connection.close()
