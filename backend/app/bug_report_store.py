import sqlite3
from datetime import datetime, timezone
from typing import Any

from backend.app.bug_report_schemas import BugReport
from backend.app.database import get_connection, is_postgres


BUG_REPORT_COLUMNS = (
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
)

TRACKER_COLUMNS = (
    *BUG_REPORT_COLUMNS,
    "transcript_or_evidence",
    "test_data",
    "observation",
    "linked_test_case_id",
    "linked_execution_id",
    "reported_by",
    "assigned_to",
    "resolution_notes",
    "retest_result",
    "source_analysis_id",
    "source_finding_id",
    "created_at",
    "updated_at",
    "is_archived",
)

BUG_STATUSES = (
    "Draft",
    "Open",
    "In Progress",
    "Fixed",
    "Retest",
    "Closed",
    "Reopened",
    "Resolved",
)


def _create_bug_table_sql(table_name: str) -> str:
    statuses = ", ".join(f"'{status}'" for status in BUG_STATUSES)
    return f"""
        CREATE TABLE IF NOT EXISTS {table_name} (
            bug_id TEXT PRIMARY KEY,
            project_name TEXT NOT NULL,
            bug_title TEXT NOT NULL,
            module TEXT NOT NULL,
            environment TEXT NOT NULL CHECK (
                environment IN ('Development', 'QA', 'UAT', 'Production')
            ),
            bug_description TEXT NOT NULL,
            preconditions TEXT NOT NULL,
            steps_to_reproduce TEXT NOT NULL,
            expected_result TEXT NOT NULL,
            actual_result TEXT NOT NULL,
            severity TEXT NOT NULL CHECK (
                severity IN ('Critical', 'High', 'Medium', 'Low')
            ),
            priority TEXT NOT NULL CHECK (priority IN ('P1', 'P2', 'P3', 'P4')),
            reproducibility TEXT NOT NULL CHECK (
                reproducibility IN ('Reproducible', 'Not Reproducible', 'Not Verified')
            ),
            status TEXT NOT NULL CHECK (status IN ({statuses})),
            evidence TEXT NOT NULL DEFAULT '',
            business_impact TEXT NOT NULL DEFAULT '',
            load_id TEXT,
            campaign_id TEXT,
            transcript_or_evidence TEXT NOT NULL DEFAULT '',
            test_data TEXT NOT NULL DEFAULT '',
            observation TEXT NOT NULL DEFAULT '',
            linked_test_case_id TEXT,
            linked_execution_id INTEGER,
            reported_by TEXT NOT NULL DEFAULT '',
            assigned_to TEXT NOT NULL DEFAULT '',
            resolution_notes TEXT NOT NULL DEFAULT '',
            source_analysis_id TEXT,
            source_finding_id TEXT,
            retest_result TEXT CHECK (
                retest_result IS NULL OR retest_result IN ('Pass', 'Fail', 'Blocked', 'UTR')
            ),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1))
        )
    """


def _create_history_tables(connection: sqlite3.Connection) -> None:
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS bug_status_history (
            event_id INTEGER PRIMARY KEY AUTOINCREMENT,
            bug_id TEXT NOT NULL REFERENCES bug_reports(bug_id) ON DELETE RESTRICT,
            previous_status TEXT,
            to_status TEXT NOT NULL,
            changed_at TEXT NOT NULL,
            changed_by TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT ''
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS bug_retests (
            retest_id INTEGER PRIMARY KEY AUTOINCREMENT,
            bug_id TEXT NOT NULL REFERENCES bug_reports(bug_id) ON DELETE RESTRICT,
            result TEXT NOT NULL CHECK (result IN ('Pass', 'Fail', 'Blocked', 'UTR')),
            actual_result TEXT NOT NULL,
            observation TEXT NOT NULL DEFAULT '',
            tester_name TEXT NOT NULL,
            environment TEXT NOT NULL CHECK (
                environment IN ('Development', 'QA', 'UAT', 'Production')
            ),
            evidence TEXT NOT NULL,
            linked_test_case_id TEXT,
            linked_execution_id INTEGER,
            created_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_bug_status_history_bug
        ON bug_status_history(bug_id, event_id)
        """
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_bug_retests_bug ON bug_retests(bug_id, retest_id)"
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS bug_execution_links (
            link_id INTEGER PRIMARY KEY AUTOINCREMENT,
            bug_id TEXT NOT NULL REFERENCES bug_reports(bug_id) ON DELETE RESTRICT,
            execution_id INTEGER NOT NULL,
            test_case_id TEXT NOT NULL,
            relation_type TEXT NOT NULL CHECK (relation_type IN ('initial', 'retest')),
            retest_id INTEGER,
            linked_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_bug_execution_links_bug "
        "ON bug_execution_links(bug_id, link_id)"
    )


def _migrate_bug_table(connection: sqlite3.Connection) -> None:
    connection.execute("PRAGMA foreign_keys = OFF")
    try:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(_create_bug_table_sql("bug_reports_migrating"))
        columns = ", ".join(TRACKER_COLUMNS)
        connection.execute(
            f"""
            INSERT INTO bug_reports_migrating ({columns})
            SELECT {columns} FROM bug_reports
            """
        )
        connection.execute("DROP TABLE bug_reports")
        connection.execute("ALTER TABLE bug_reports_migrating RENAME TO bug_reports")
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.execute("PRAGMA foreign_keys = ON")


def _connect() -> sqlite3.Connection:
    if is_postgres():  # schema is created once per workspace (pg_schema)
        return get_connection()
    connection = get_connection()
    connection.execute(_create_bug_table_sql("bug_reports"))
    existing_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(bug_reports)")
    }
    additions: dict[str, str] = {
        "transcript_or_evidence": (
            "ALTER TABLE bug_reports ADD COLUMN transcript_or_evidence "
            "TEXT NOT NULL DEFAULT ''"
        ),
        "test_data": "ALTER TABLE bug_reports ADD COLUMN test_data TEXT NOT NULL DEFAULT ''",
        "observation": "ALTER TABLE bug_reports ADD COLUMN observation TEXT NOT NULL DEFAULT ''",
        "linked_test_case_id": "ALTER TABLE bug_reports ADD COLUMN linked_test_case_id TEXT",
        "linked_execution_id": "ALTER TABLE bug_reports ADD COLUMN linked_execution_id INTEGER",
        "reported_by": "ALTER TABLE bug_reports ADD COLUMN reported_by TEXT NOT NULL DEFAULT ''",
        "assigned_to": "ALTER TABLE bug_reports ADD COLUMN assigned_to TEXT NOT NULL DEFAULT ''",
        "resolution_notes": "ALTER TABLE bug_reports ADD COLUMN resolution_notes TEXT NOT NULL DEFAULT ''",
        "source_analysis_id": "ALTER TABLE bug_reports ADD COLUMN source_analysis_id TEXT",
        "source_finding_id": "ALTER TABLE bug_reports ADD COLUMN source_finding_id TEXT",
        "retest_result": "ALTER TABLE bug_reports ADD COLUMN retest_result TEXT",
        "updated_at": "ALTER TABLE bug_reports ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
        "is_archived": "ALTER TABLE bug_reports ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0",
    }
    for column, statement in additions.items():
        if column not in existing_columns:
            connection.execute(statement)
    # Backfill only when needed so read requests do not take the write lock.
    if connection.execute("SELECT 1 FROM bug_reports WHERE updated_at = '' LIMIT 1").fetchone():
        connection.execute("UPDATE bug_reports SET updated_at = created_at WHERE updated_at = ''")
    connection.commit()
    if _requires_lifecycle_migration(connection):
        _migrate_bug_table(connection)
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_bug_reports_created ON bug_reports(created_at DESC)"
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_bug_reports_status ON bug_reports(status, is_archived)"
    )
    connection.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_bug_reports_voice_finding "
        "ON bug_reports(source_analysis_id, source_finding_id) "
        "WHERE source_analysis_id IS NOT NULL AND source_finding_id IS NOT NULL"
    )
    _create_history_tables(connection)
    connection.commit()
    return connection


def _requires_lifecycle_migration(connection: sqlite3.Connection) -> bool:
    row = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bug_reports'"
    ).fetchone()
    if row is None or row["sql"] is None:
        raise RuntimeError("The bug_reports table schema could not be inspected.")
    # Compare with whitespace removed on both sides ("In Progress" -> "inprogress");
    # otherwise the check never matches and the table is rebuilt on every connection.
    normalized_schema = "".join(row["sql"].lower().split())
    return any(
        "'" + "".join(status.lower().split()) + "'" not in normalized_schema
        for status in BUG_STATUSES
    )


def _row_to_report(row: sqlite3.Row) -> dict[str, Any]:
    return {column: row[column] for column in BUG_REPORT_COLUMNS}


def _record_status_event(
    connection: sqlite3.Connection,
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
            changed_at or datetime.now(timezone.utc).isoformat(),
            changed_by,
            notes,
        ),
    )


def save_bug_report(report: BugReport) -> dict[str, Any]:
    connection = _connect()
    values = report.model_dump()
    now = datetime.now(timezone.utc).isoformat()
    try:
        with connection:
            existing = connection.execute(
                "SELECT status, is_archived FROM bug_reports WHERE bug_id = ?",
                (report.bug_id,),
            ).fetchone()
            if existing is not None:
                if existing["is_archived"]:
                    raise ValueError("Archived bug reports cannot be edited in the generator.")
                if existing["status"] not in {"Draft", "Open"}:
                    raise ValueError("Manage this bug in Bug Tracker after it enters the workflow.")
                if existing["status"] != report.status and not (
                    existing["status"] == "Draft" and report.status == "Open"
                ):
                    raise ValueError("Bug reports can only move from Draft to Open here.")
                updates = ", ".join(
                    f"{column} = ?" for column in BUG_REPORT_COLUMNS if column != "bug_id"
                )
                connection.execute(
                    f"""
                    UPDATE bug_reports SET {updates}, updated_at = ?
                    WHERE bug_id = ?
                    """,
                    [
                        *[values[column] for column in BUG_REPORT_COLUMNS if column != "bug_id"],
                        now,
                        report.bug_id,
                    ],
                )
                if existing["status"] != report.status:
                    _record_status_event(
                        connection,
                        report.bug_id,
                        existing["status"],
                        report.status,
                        notes="Status selected while saving the AI-generated report.",
                        changed_at=now,
                    )
            else:
                data = {
                    **values,
                    "transcript_or_evidence": values["evidence"],
                    "test_data": "",
                    "observation": "",
                    "linked_test_case_id": None,
                    "linked_execution_id": None,
                    "reported_by": "",
                    "assigned_to": "",
                    "resolution_notes": "",
                    "source_analysis_id": None,
                    "source_finding_id": None,
                    "retest_result": None,
                    "created_at": now,
                    "updated_at": now,
                    "is_archived": 0,
                }
                columns = ", ".join(TRACKER_COLUMNS)
                placeholders = ", ".join("?" for _ in TRACKER_COLUMNS)
                connection.execute(
                    f"INSERT INTO bug_reports ({columns}) VALUES ({placeholders})",
                    [data[column] for column in TRACKER_COLUMNS],
                )
                _record_status_event(
                    connection,
                    report.bug_id,
                    None,
                    report.status,
                    notes="AI-generated report saved.",
                    changed_at=now,
                )

            row = connection.execute(
                f"SELECT {', '.join(BUG_REPORT_COLUMNS)} FROM bug_reports WHERE bug_id = ?",
                (report.bug_id,),
            ).fetchone()
            if row is None:
                raise RuntimeError("The saved bug report could not be retrieved.")
        return _row_to_report(row)
    finally:
        connection.close()


def list_bug_reports() -> list[dict[str, Any]]:
    connection = _connect()
    columns = ", ".join(BUG_REPORT_COLUMNS)
    try:
        rows = connection.execute(
            f"""
            SELECT {columns}
            FROM bug_reports
            WHERE is_archived = 0
            ORDER BY created_at DESC, bug_id ASC
            """
        ).fetchall()
        return [_row_to_report(row) for row in rows]
    finally:
        connection.close()
