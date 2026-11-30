import json
import sqlite3
from datetime import datetime, timezone

from backend.app.execution_schemas import (
    ExecutionCreate,
    ExecutionRecord,
    TestCaseSnapshot,
)
from backend.app.database import get_connection, is_postgres
from backend.app.test_case_store import _connect as connect_test_cases


class ArchivedTestCaseError(Exception):
    pass


def _connect() -> sqlite3.Connection:
    if is_postgres():  # schema is created once per workspace (pg_schema)
        return get_connection()
    connection = connect_test_cases()
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS test_executions (
            execution_id INTEGER PRIMARY KEY AUTOINCREMENT,
            test_case_id TEXT NOT NULL
                REFERENCES test_cases(test_case_id) ON DELETE RESTRICT,
            test_case_snapshot TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('Pass', 'Fail', 'Blocked', 'UTR')),
            actual_result TEXT NOT NULL,
            observation TEXT NOT NULL DEFAULT '',
            execution_notes TEXT NOT NULL DEFAULT '',
            tester_name TEXT NOT NULL,
            environment TEXT NOT NULL
                CHECK (environment IN ('Development', 'QA', 'UAT', 'Production')),
            evidence TEXT NOT NULL,
            executed_at TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_test_executions_case_id
        ON test_executions(test_case_id, execution_id DESC)
        """
    )
    connection.commit()
    return connection


def _execution_from_row(row: sqlite3.Row) -> ExecutionRecord:
    return ExecutionRecord(
        execution_id=row["execution_id"],
        test_case_id=row["test_case_id"],
        test_case_snapshot=TestCaseSnapshot.model_validate(
            json.loads(row["test_case_snapshot"])
        ),
        status=row["status"],
        actual_result=row["actual_result"],
        observation=row["observation"],
        execution_notes=row["execution_notes"],
        tester_name=row["tester_name"],
        environment=row["environment"],
        evidence=row["evidence"],
        executed_at=row["executed_at"],
    )


def _update_test_case_latest_result(
    connection: sqlite3.Connection,
    test_case_id: str,
    status: str,
    actual_result: str,
    executed_at: str,
) -> None:
    cursor = connection.execute(
        """
        UPDATE test_cases
        SET status = ?, actual_result = ?, updated_at = ?
        WHERE UPPER(test_case_id) = ? AND is_archived = 0
        """,
        (status, actual_result, executed_at, test_case_id.upper()),
    )
    if cursor.rowcount != 1:
        raise RuntimeError("The test case latest execution status could not be updated.")


def record_execution(
    test_case_id: str,
    request: ExecutionCreate,
) -> ExecutionRecord:
    connection = _connect()
    executed_at = datetime.now(timezone.utc).isoformat()
    try:
        with connection:
            case = connection.execute(
                """
                SELECT * FROM test_cases
                WHERE UPPER(test_case_id) = ?
                """,
                (test_case_id.upper(),),
            ).fetchone()
            if case is None:
                raise KeyError("Test case not found.")
            if case["is_archived"]:
                raise ArchivedTestCaseError("Archived test cases cannot be executed.")

            snapshot = {
                field: case[field]
                for field in (
                    "module_name",
                    "test_scenario",
                    "test_case_title",
                    "test_case_description",
                    "preconditions",
                    "test_steps",
                    "test_data",
                    "expected_result",
                    "testing_type",
                    "priority",
                )
            }
            cursor = connection.execute(
                """
                INSERT INTO test_executions (
                    test_case_id, test_case_snapshot, status, actual_result,
                    observation, execution_notes, tester_name, environment,
                    evidence, executed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    case["test_case_id"],
                    json.dumps(snapshot, ensure_ascii=True),
                    request.status,
                    request.actual_result,
                    request.observation,
                    request.execution_notes,
                    request.tester_name,
                    request.environment,
                    request.evidence,
                    executed_at,
                ),
            )
            _update_test_case_latest_result(
                connection,
                test_case_id,
                request.status,
                request.actual_result,
                executed_at,
            )
            row = connection.execute(
                "SELECT * FROM test_executions WHERE execution_id = ?",
                (cursor.lastrowid,),
            ).fetchone()
            if row is None:
                raise RuntimeError("The saved test execution could not be retrieved.")
            return _execution_from_row(row)
    finally:
        connection.close()


def _execution_filters(
    q: str | None,
    status: str | None,
    environment: str | None,
) -> tuple[str, list[str]]:
    conditions: list[str] = []
    values: list[str] = []
    if q:
        escaped_query = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = f"%{escaped_query}%"
        conditions.append(
            "("
            "test_case_id LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "test_case_snapshot LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "tester_name LIKE ? ESCAPE '\\' COLLATE NOCASE"
            ")"
        )
        values.extend([query, query, query])
    for column, value in (("status", status), ("environment", environment)):
        if value:
            conditions.append(f"{column} = ? COLLATE NOCASE")
            values.append(value)
    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    return where_clause, values


def query_executions(
    *,
    q: str | None = None,
    status: str | None = None,
    environment: str | None = None,
    test_case_id: str | None = None,
    page: int | None = None,
    page_size: int | None = None,
) -> tuple[list[ExecutionRecord], int]:
    connection = _connect()
    where_clause, values = _execution_filters(q, status, environment)
    if test_case_id:
        condition = "UPPER(test_case_id) = ?"
        where_clause = (
            f"{where_clause} AND {condition}" if where_clause else f"WHERE {condition}"
        )
        values.append(test_case_id.upper())
    try:
        total = connection.execute(
            f"SELECT COUNT(*) AS count FROM test_executions {where_clause}",
            values,
        ).fetchone()["count"]
        pagination = ""
        pagination_values: list[int] = []
        if page is not None and page_size is not None:
            pagination = "LIMIT ? OFFSET ?"
            pagination_values = [page_size, (page - 1) * page_size]
        rows = connection.execute(
            f"""
            SELECT * FROM test_executions
            {where_clause}
            ORDER BY execution_id DESC
            {pagination}
            """,
            [*values, *pagination_values],
        ).fetchall()
        return [_execution_from_row(row) for row in rows], total
    finally:
        connection.close()


def list_executions_for_case(
    test_case_id: str,
    *,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[ExecutionRecord], int]:
    return query_executions(
        test_case_id=test_case_id,
        page=page,
        page_size=page_size,
    )
