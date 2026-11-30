import sqlite3
from datetime import datetime, timezone
from typing import Any

from backend.app.database import get_connection, is_postgres
from backend.app.test_case_schemas import GeneratedTestCase, ManagedTestCaseInput


TEST_CASE_COLUMNS = (
    "test_case_id",
    "module_name",
    "test_scenario",
    "test_case_title",
    "test_case_description",
    "preconditions",
    "test_steps",
    "test_data",
    "expected_result",
    "actual_result",
    "testing_type",
    "priority",
    "status",
    "is_archived",
)
TEST_CASE_DATE_COLUMNS = ("created_at", "updated_at")
CASE_STATUSES = ("Not Executed", "Pass", "Fail", "Blocked", "UTR")


def _connect() -> sqlite3.Connection:
    if is_postgres():  # schema is created once per workspace (pg_schema)
        return get_connection()
    connection = get_connection()
    connection.execute(_create_test_case_table_sql("test_cases"))
    existing_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(test_cases)")
    }
    migrations = {
        "test_case_description": (
            "ALTER TABLE test_cases ADD COLUMN "
            "test_case_description TEXT NOT NULL DEFAULT ''"
        ),
        "testing_type": (
            "ALTER TABLE test_cases ADD COLUMN "
            "testing_type TEXT NOT NULL DEFAULT 'Functional'"
        ),
        "updated_at": (
            "ALTER TABLE test_cases ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"
        ),
        "is_archived": (
            "ALTER TABLE test_cases ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0"
        ),
    }
    for column, statement in migrations.items():
        if column not in existing_columns:
            connection.execute(statement)
    # Backfill only when needed: an unconditional UPDATE would take the write lock on
    # every request (including reads) and cause "database is locked" under concurrency.
    if connection.execute(
        "SELECT 1 FROM test_cases WHERE updated_at = '' LIMIT 1"
    ).fetchone():
        connection.execute(
            "UPDATE test_cases SET updated_at = created_at WHERE updated_at = ''"
        )
    connection.commit()
    if _requires_case_status_migration(connection):
        _migrate_case_status_constraint(connection)
    return connection


def _create_test_case_table_sql(table_name: str) -> str:
    statuses = ", ".join(f"'{status}'" for status in CASE_STATUSES)
    return f"""
        CREATE TABLE IF NOT EXISTS {table_name} (
            test_case_id TEXT PRIMARY KEY,
            module_name TEXT NOT NULL,
            test_scenario TEXT NOT NULL,
            test_case_title TEXT NOT NULL,
            test_case_description TEXT NOT NULL DEFAULT '',
            preconditions TEXT NOT NULL,
            test_steps TEXT NOT NULL,
            test_data TEXT NOT NULL,
            expected_result TEXT NOT NULL,
            actual_result TEXT NOT NULL DEFAULT '',
            testing_type TEXT NOT NULL DEFAULT 'Functional',
            priority TEXT NOT NULL CHECK (
                priority IN ('Critical', 'High', 'Medium', 'Low')
            ),
            status TEXT NOT NULL DEFAULT 'Not Executed'
                CHECK (status IN ({statuses})),
            is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """


def _requires_case_status_migration(connection: sqlite3.Connection) -> bool:
    row = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'test_cases'"
    ).fetchone()
    if row is None or row["sql"] is None:
        raise RuntimeError("The test_cases table schema could not be inspected.")
    # Compare with whitespace removed on both sides ("Not Executed" -> "notexecuted");
    # otherwise the check never matches and the table is rebuilt on every connection.
    normalized_schema = "".join(row["sql"].lower().split())
    return any(
        "'" + "".join(status.lower().split()) + "'" not in normalized_schema
        for status in CASE_STATUSES
    )


def _migrate_case_status_constraint(connection: sqlite3.Connection) -> None:
    connection.execute("PRAGMA foreign_keys = OFF")
    try:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(_create_test_case_table_sql("test_cases_migrating"))
        columns = ", ".join((*TEST_CASE_COLUMNS, *TEST_CASE_DATE_COLUMNS))
        connection.execute(
            f"""
            INSERT INTO test_cases_migrating ({columns})
            SELECT {columns} FROM test_cases
            """
        )
        connection.execute("DROP TABLE test_cases")
        connection.execute("ALTER TABLE test_cases_migrating RENAME TO test_cases")
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.execute("PRAGMA foreign_keys = ON")


def _row_to_test_case(row: sqlite3.Row) -> dict[str, Any]:
    result = {
        column: row[column]
        for column in (*TEST_CASE_COLUMNS, *TEST_CASE_DATE_COLUMNS)
    }
    result["is_archived"] = bool(result["is_archived"])
    return result


def _test_case_values(
    test_case: GeneratedTestCase | ManagedTestCaseInput,
) -> dict[str, Any]:
    values = test_case.model_dump()
    values.setdefault("test_case_description", "")
    values.setdefault("testing_type", "Functional")
    values.setdefault("actual_result", "")
    values.setdefault("status", "Not Executed")
    values.setdefault("is_archived", False)
    return values


def save_test_cases(
    test_cases: list[GeneratedTestCase],
) -> list[dict[str, Any]]:
    connection = _connect()
    now = datetime.now(timezone.utc).isoformat()
    insert_columns = (*TEST_CASE_COLUMNS, *TEST_CASE_DATE_COLUMNS)
    placeholders = ", ".join("?" for _ in insert_columns)
    columns = ", ".join(insert_columns)
    update_fields = ", ".join(
        (
            *(
                f"{column} = excluded.{column}"
                for column in TEST_CASE_COLUMNS
                if column
                not in {
                    "test_case_id",
                    "actual_result",
                    "status",
                    "is_archived",
                }
            ),
            "updated_at = excluded.updated_at",
        )
    )
    sql = f"""
        INSERT INTO test_cases ({columns})
        VALUES ({placeholders})
        ON CONFLICT(test_case_id) DO UPDATE SET {update_fields}
    """

    try:
        with connection:
            for test_case in test_cases:
                values = _test_case_values(test_case)
                existing = connection.execute(
                    """
                    SELECT test_case_id, is_archived
                    FROM test_cases
                    WHERE UPPER(test_case_id) = ?
                    LIMIT 1
                    """,
                    (test_case.test_case_id.upper(),),
                ).fetchone()
                if (
                    existing is not None
                    and existing["test_case_id"] != test_case.test_case_id
                ):
                    raise sqlite3.IntegrityError(
                        "A test case with this ID already exists."
                    )
                if existing is not None and existing["is_archived"]:
                    raise sqlite3.IntegrityError(
                        "Restore the archived test case before saving a generated case with its ID."
                    )
                connection.execute(
                    sql,
                    [values[column] for column in TEST_CASE_COLUMNS] + [now, now],
                )
            ids = [test_case.test_case_id.upper() for test_case in test_cases]
            saved_rows = connection.execute(
                f"""
                SELECT {columns}
                FROM test_cases
                WHERE UPPER(test_case_id) IN ({", ".join("?" for _ in ids)})
                """,
                ids,
            ).fetchall()
        rows_by_id = {row["test_case_id"].upper(): _row_to_test_case(row) for row in saved_rows}
        return [rows_by_id[test_case_id] for test_case_id in ids]
    finally:
        connection.close()


def _filters(
    q: str | None,
    module: str | None,
    testing_type: str | None,
    priority: str | None,
    status: str | None,
    archived: bool,
) -> tuple[str, list[str]]:
    conditions: list[str] = ["is_archived = ?"]
    values: list[str] = ["1" if archived else "0"]
    if q:
        escaped_query = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = f"%{escaped_query}%"
        conditions.append(
            "("
            "test_case_id LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "module_name LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "test_scenario LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "test_case_title LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "test_case_description LIKE ? ESCAPE '\\' COLLATE NOCASE OR "
            "test_steps LIKE ? ESCAPE '\\' COLLATE NOCASE"
            ")"
        )
        values.extend([query] * 6)
    for column, value in (
        ("module_name", module),
        ("testing_type", testing_type),
        ("priority", priority),
        ("status", status),
    ):
        if value:
            conditions.append(f"{column} = ? COLLATE NOCASE")
            values.append(value)
    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    return where_clause, values


def query_test_cases(
    *,
    q: str | None = None,
    module: str | None = None,
    testing_type: str | None = None,
    priority: str | None = None,
    status: str | None = None,
    archived: bool = False,
    page: int | None = None,
    page_size: int | None = None,
) -> tuple[list[dict[str, Any]], int]:
    connection = _connect()
    columns = ", ".join((*TEST_CASE_COLUMNS, *TEST_CASE_DATE_COLUMNS))
    where_clause, values = _filters(
        q, module, testing_type, priority, status, archived
    )
    try:
        total = connection.execute(
            f"SELECT COUNT(*) AS count FROM test_cases {where_clause}",
            values,
        ).fetchone()["count"]
        pagination = ""
        pagination_values: list[int] = []
        if page is not None and page_size is not None:
            pagination = "LIMIT ? OFFSET ?"
            pagination_values = [page_size, (page - 1) * page_size]
        rows = connection.execute(
            f"""
            SELECT {columns}
            FROM test_cases
            {where_clause}
            ORDER BY created_at DESC, test_case_id ASC
            {pagination}
            """,
            [*values, *pagination_values],
        ).fetchall()
        return [_row_to_test_case(row) for row in rows], total
    finally:
        connection.close()


def list_test_cases(*, archived: bool = False) -> list[dict[str, Any]]:
    items, _total = query_test_cases(archived=archived)
    return items


def get_test_case(test_case_id: str) -> dict[str, Any] | None:
    connection = _connect()
    columns = ", ".join((*TEST_CASE_COLUMNS, *TEST_CASE_DATE_COLUMNS))
    try:
        row = connection.execute(
            f"SELECT {columns} FROM test_cases WHERE UPPER(test_case_id) = ?",
            (test_case_id.upper(),),
        ).fetchone()
        return _row_to_test_case(row) if row else None
    finally:
        connection.close()


def create_test_case(test_case: ManagedTestCaseInput) -> dict[str, Any]:
    connection = _connect()
    now = datetime.now(timezone.utc).isoformat()
    insert_columns = (*TEST_CASE_COLUMNS, *TEST_CASE_DATE_COLUMNS)
    columns = ", ".join(insert_columns)
    placeholders = ", ".join("?" for _ in insert_columns)
    values = _test_case_values(test_case)
    try:
        # SQLite: serialise writers so the case-insensitive duplicate check cannot race.
        # PostgreSQL: a unique index on upper(test_case_id) enforces the same rule without
        # making every concurrent create wait (a race surfaces as IntegrityError -> 409).
        connection.execute("BEGIN" if is_postgres() else "BEGIN IMMEDIATE")
        with connection:
            duplicate = connection.execute(
                "SELECT 1 FROM test_cases WHERE UPPER(test_case_id) = ? LIMIT 1",
                (test_case.test_case_id,),
            ).fetchone()
            if duplicate:
                raise sqlite3.IntegrityError(
                    "A test case with this ID already exists."
                )
            connection.execute(
                f"INSERT INTO test_cases ({columns}) VALUES ({placeholders})",
                [values[column] for column in TEST_CASE_COLUMNS] + [now, now],
            )
    finally:
        connection.close()  # committed; release it before reading back (no nested checkout)
    created = get_test_case(test_case.test_case_id)
    if created is None:
        raise RuntimeError("The newly created test case could not be retrieved.")
    return created


def update_test_case(
    test_case_id: str,
    test_case: ManagedTestCaseInput,
) -> dict[str, Any] | None:
    connection = _connect()
    now = datetime.now(timezone.utc).isoformat()
    fields = [
        column
        for column in TEST_CASE_COLUMNS
        if column not in {"test_case_id", "actual_result", "status", "is_archived"}
    ]
    assignments = ", ".join(f"{column} = ?" for column in fields)
    values = _test_case_values(test_case)
    try:
        with connection:
            cursor = connection.execute(
                f"""
                UPDATE test_cases
                SET {assignments}, updated_at = ?
                WHERE UPPER(test_case_id) = ?
                """,
                [values[column] for column in fields] + [now, test_case_id.upper()],
            )
            if cursor.rowcount == 0:
                return None
        updated = get_test_case(test_case_id)
        if updated is None:
            raise RuntimeError("The updated test case could not be retrieved.")
        return updated
    finally:
        connection.close()


def archive_test_case(test_case_id: str) -> bool:
    return _set_test_case_archived(test_case_id, True)


def restore_test_case(test_case_id: str) -> bool:
    return _set_test_case_archived(test_case_id, False)


def _set_test_case_archived(test_case_id: str, archived: bool) -> bool:
    connection = _connect()
    try:
        with connection:
            existing = connection.execute(
                "SELECT 1 FROM test_cases WHERE UPPER(test_case_id) = ? LIMIT 1",
                (test_case_id.upper(),),
            ).fetchone()
            if existing is None:
                return False
            cursor = connection.execute(
                """
                UPDATE test_cases
                SET is_archived = ?, updated_at = ?
                WHERE UPPER(test_case_id) = ?
                """,
                (
                    1 if archived else 0,
                    datetime.now(timezone.utc).isoformat(),
                    test_case_id.upper(),
                ),
            )
        return cursor.rowcount > 0
    finally:
        connection.close()
