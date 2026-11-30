import csv
import io
import json
import sqlite3
import threading
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from typing import Any

from backend.app.database import get_connection, resolve_database_path


CASE_STATUS_ORDER = ("Not Executed", "Pass", "Fail", "Blocked", "UTR")
BUG_STATUS_ORDER = (
    "Draft",
    "Open",
    "In Progress",
    "Fixed",
    "Retest",
    "Closed",
    "Reopened",
    "Resolved",
)
VOICE_STATUS_ORDER = ("Pass", "Fail", "Partial Pass", "UTR", "Needs Review")
SEVERITY_ORDER = ("Critical", "High", "Medium", "Low")
PRIORITY_ORDER = ("P1", "P2", "P3", "P4")
ENVIRONMENT_ORDER = ("Development", "QA", "UAT", "Production")


_initialized_sources: set[str] = set()
_initialize_lock = threading.Lock()


def _initialize_report_sources() -> None:
    # Creating/migrating the source tables is idempotent, so it only needs to run once per
    # database file per process. Repeating it opened four extra connections per report request.
    key = str(resolve_database_path().resolve())
    if key in _initialized_sources:
        return
    with _initialize_lock:
        if key in _initialized_sources:
            return
        _create_report_sources()
        _initialized_sources.add(key)


def _create_report_sources() -> None:
    from backend.app.bug_tracker_store import _connect as connect_bugs
    from backend.app.execution_store import _connect as connect_executions
    from backend.app.test_case_store import _connect as connect_test_cases
    from backend.app.voice_analyzer_store import _connect as connect_voice_analyses

    for connect in (
        connect_test_cases,
        connect_executions,
        connect_bugs,
        connect_voice_analyses,
    ):
        connection = connect()
        connection.close()


def _contains(value: Any, query: str | None) -> bool:
    return not query or query.casefold() in str(value or "").casefold()


def _in_date_range(value: Any, date_from: str | None, date_to: str | None) -> bool:
    if not date_from and not date_to:
        return True
    if not value:
        return False
    value_date = str(value)[:10]
    return (not date_from or value_date >= date_from) and (
        not date_to or value_date <= date_to
    )


def _matches_status(value: str, selected: str | None, *, open_group: bool = False) -> bool:
    if not selected:
        return True
    if open_group and selected.casefold() == "open":
        return value.casefold() in {"open", "reopened"}
    return value.casefold() == selected.casefold()


def _latest_test_cases(connection: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = connection.execute(
        """
        WITH ranked AS (
            -- One pass over executions instead of two correlated subqueries per test case.
            SELECT
                test_executions.*,
                ROW_NUMBER() OVER (
                    PARTITION BY test_case_id ORDER BY executed_at DESC, execution_id DESC
                ) AS position,
                COUNT(*) OVER (PARTITION BY test_case_id) AS history_count
            FROM test_executions
        )
        SELECT
            test_cases.*,
            latest.execution_id AS latest_execution_id,
            json_extract(latest.test_case_snapshot, '$.module_name') AS snapshot_module_name,
            json_extract(latest.test_case_snapshot, '$.test_case_title') AS snapshot_test_case_title,
            json_extract(latest.test_case_snapshot, '$.expected_result') AS snapshot_expected_result,
            latest.status AS latest_status,
            latest.actual_result AS latest_actual_result,
            latest.tester_name AS latest_tester_name,
            latest.environment AS latest_environment,
            latest.evidence AS latest_evidence,
            latest.executed_at AS latest_executed_at,
            COALESCE(latest.history_count, 0) AS execution_count
        FROM test_cases
        LEFT JOIN ranked latest
            ON latest.test_case_id = test_cases.test_case_id AND latest.position = 1
        WHERE test_cases.is_archived = 0
        ORDER BY test_cases.module_name COLLATE NOCASE, test_cases.test_case_id
        """
    ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        # Snapshot fields come from json_extract; fall back to the live case values.
        for field in ("module_name", "test_case_title", "expected_result"):
            snapshot_value = item.pop(f"snapshot_{field}")
            if snapshot_value is not None:
                item[field] = snapshot_value
        item["status"] = item["latest_status"] or "Not Executed"
        item["actual_result"] = item["latest_actual_result"] or ""
        item["tester_name"] = item["latest_tester_name"]
        item["environment"] = item["latest_environment"]
        item["executed_at"] = item["latest_executed_at"]
        item["evidence"] = item["latest_evidence"]
        item["execution_count"] = int(item["execution_count"])
        item["is_archived"] = False
        result.append(item)
    return result


def _matches_test_case(
    case: dict[str, Any],
    filters: dict[str, str | None],
) -> bool:
    case_date = case["executed_at"] or case["created_at"]
    return (
        _contains(case["module_name"], filters["module"])
        and _matches_status(case["status"], filters["test_status"])
        and _contains(case["tester_name"], filters["tester"])
        and (
            not filters["environment"]
            or str(case["environment"] or "").casefold()
            == filters["environment"].casefold()
        )
        and _in_date_range(case_date, filters["date_from"], filters["date_to"])
    )


def _report_test_cases(
    connection: sqlite3.Connection,
    filters: dict[str, str | None],
) -> list[dict[str, Any]]:
    return [
        case
        for case in _latest_test_cases(connection)
        if _matches_test_case(case, filters)
    ]


def _report_executions(
    connection: sqlite3.Connection,
    filters: dict[str, str | None],
) -> list[dict[str, Any]]:
    rows = connection.execute(
        """
        SELECT test_executions.execution_id, test_executions.test_case_id,
               test_executions.status, test_executions.actual_result,
               test_executions.tester_name, test_executions.environment,
               test_executions.evidence, test_executions.executed_at,
               json_extract(test_executions.test_case_snapshot, '$.module_name') AS snapshot_module_name,
               json_extract(test_executions.test_case_snapshot, '$.test_case_title') AS snapshot_test_case_title,
               json_extract(test_executions.test_case_snapshot, '$.expected_result') AS snapshot_expected_result,
               test_cases.is_archived
        FROM test_executions
        JOIN test_cases ON test_cases.test_case_id = test_executions.test_case_id
        ORDER BY test_executions.executed_at, test_executions.execution_id
        """
    ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        module_name = item["snapshot_module_name"] if item["snapshot_module_name"] is not None else ""
        if (
            not _contains(module_name, filters["module"])
            or not _matches_status(item["status"], filters["test_status"])
            or not _contains(item["tester_name"], filters["tester"])
            or (
                filters["environment"]
                and item["environment"].casefold()
                != filters["environment"].casefold()
            )
            or not _in_date_range(
                item["executed_at"], filters["date_from"], filters["date_to"]
            )
        ):
            continue
        result.append(
            {
                "execution_id": int(item["execution_id"]),
                "test_case_id": item["test_case_id"],
                "module_name": module_name,
                "test_case_title": (
                    item["snapshot_test_case_title"]
                    if item["snapshot_test_case_title"] is not None
                    else item["test_case_id"]
                ),
                "expected_result": (
                    item["snapshot_expected_result"]
                    if item["snapshot_expected_result"] is not None
                    else ""
                ),
                "status": item["status"],
                "actual_result": item["actual_result"],
                "tester_name": item["tester_name"],
                "environment": item["environment"],
                "executed_at": item["executed_at"],
                "evidence": item["evidence"],
                "is_archived": bool(item["is_archived"]),
            }
        )
    return result


def _matches_tester_for_bug(
    connection: sqlite3.Connection,
    bug: sqlite3.Row,
    tester: str | None,
) -> bool:
    if not tester:
        return True
    if _contains(bug["reported_by"], tester) or _contains(bug["assigned_to"], tester):
        return True
    pattern = f"%{tester}%"
    return connection.execute(
        """
        SELECT 1
        WHERE EXISTS (
            SELECT 1 FROM bug_retests
            WHERE bug_id = ? AND tester_name LIKE ? COLLATE NOCASE
        )
        OR EXISTS (
            SELECT 1 FROM test_executions
            WHERE execution_id = ? AND tester_name LIKE ? COLLATE NOCASE
        )
        OR EXISTS (
            SELECT 1 FROM bug_status_history
            WHERE bug_id = ? AND changed_by LIKE ? COLLATE NOCASE
        )
        """,
        (
            bug["bug_id"],
            pattern,
            bug["linked_execution_id"],
            pattern,
            bug["bug_id"],
            pattern,
        ),
    ).fetchone() is not None


def _report_bugs(
    connection: sqlite3.Connection,
    filters: dict[str, str | None],
) -> list[dict[str, Any]]:
    rows = connection.execute(
        "SELECT * FROM bug_reports WHERE is_archived = 0 ORDER BY created_at DESC, bug_id"
    ).fetchall()
    # One query for all retests instead of one query per bug.
    retests_by_bug: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for retest in connection.execute(
        """
        SELECT bug_id, result, actual_result, observation, tester_name, environment,
               evidence, linked_test_case_id, linked_execution_id, created_at
        FROM bug_retests ORDER BY retest_id
        """
    ):
        record = dict(retest)
        retests_by_bug[record.pop("bug_id")].append(record)
    result: list[dict[str, Any]] = []
    for bug in rows:
        if (
            not _contains(bug["project_name"], filters["project"])
            or not _contains(bug["module"], filters["module"])
            or not _matches_status(bug["status"], filters["bug_status"], open_group=True)
            or (
                filters["severity"]
                and bug["severity"].casefold() != filters["severity"].casefold()
            )
            or (
                filters["priority"]
                and bug["priority"].casefold() != filters["priority"].casefold()
            )
            or (
                filters["environment"]
                and bug["environment"].casefold()
                != filters["environment"].casefold()
            )
            or not _in_date_range(
                bug["created_at"], filters["date_from"], filters["date_to"]
            )
            or not _matches_tester_for_bug(connection, bug, filters["tester"])
        ):
            continue
        result.append(
            {
                "bug_id": bug["bug_id"],
                "bug_title": bug["bug_title"],
                "module": bug["module"],
                "severity": bug["severity"],
                "priority": bug["priority"],
                "status": bug["status"],
                "assigned_to": bug["assigned_to"],
                "linked_test_case_id": bug["linked_test_case_id"],
                "linked_execution_id": bug["linked_execution_id"],
                "evidence": bug["evidence"],
                "created_at": bug["created_at"],
                "project_name": bug["project_name"],
                "environment": bug["environment"],
                "reported_by": bug["reported_by"],
                "retests": retests_by_bug.get(bug["bug_id"], []),
            }
        )
    return result


def _voice_report_rows(
    connection: sqlite3.Connection,
    filters: dict[str, str | None],
) -> list[dict[str, Any]]:
    rows = connection.execute(
        "SELECT * FROM voice_analyses ORDER BY call_date DESC, analysis_id"
    ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        if (
            not _contains(row["project_name"], filters["project"])
            or not _in_date_range(
                row["call_date"], filters["date_from"], filters["date_to"]
            )
            or (
                filters["verification_status"]
                and row["review_status"].casefold()
                != filters["verification_status"].casefold()
            )
            or not _contains(row["reviewed_by"], filters["tester"])
        ):
            continue
        analysis = json.loads(row["result_json"])
        suggested_status = analysis["suggested_status"]
        suggested_severity = analysis.get("suggested_severity")
        suggested_priority = analysis.get("suggested_priority")
        findings = analysis.get("identified_defects", [])
        if (
            not _matches_status(suggested_status, filters["voice_status"])
            or (
                filters["severity"]
                and (suggested_severity or "").casefold()
                != filters["severity"].casefold()
                and not any(
                    (finding.get("severity") or "").casefold()
                    == filters["severity"].casefold()
                    for finding in findings
                )
            )
            or (
                filters["priority"]
                and (suggested_priority or "").casefold()
                != filters["priority"].casefold()
                and not any(
                    (finding.get("priority") or "").casefold()
                    == filters["priority"].casefold()
                    for finding in findings
                )
            )
        ):
            continue
        result.append(
            {
                "analysis_id": row["analysis_id"],
                "project_name": row["project_name"],
                "campaign_name": row["campaign_name"],
                "call_id": row["call_id"],
                "call_date": row["call_date"],
                "suggested_status": suggested_status,
                "tester_confirmed_status": (
                    suggested_status if row["review_status"] == "Verified" else None
                ),
                "observations": analysis["observations"],
                "identified_defects": [
                    {
                        "title": finding["title"],
                        "description": finding["description"],
                        "severity": finding.get("severity"),
                        "priority": finding.get("priority"),
                    }
                    for finding in findings
                ],
                "severity": suggested_severity,
                "priority": suggested_priority,
                "review_status": row["review_status"],
                "reviewed_by": row["reviewed_by"],
            }
        )
    return result


def _filter_options(connection: sqlite3.Connection) -> dict[str, list[str]]:
    def distinct(query: str) -> list[str]:
        return [
            str(row[0])
            for row in connection.execute(query).fetchall()
            if row[0] is not None and str(row[0]).strip()
        ]

    projects = sorted(
        set(
            distinct(
                "SELECT project_name FROM bug_reports WHERE is_archived = 0"
            )
            + distinct("SELECT project_name FROM voice_analyses")
        ),
        key=str.casefold,
    )
    modules = sorted(
        set(
            distinct("SELECT module_name FROM test_cases WHERE is_archived = 0")
            + distinct("SELECT module FROM bug_reports WHERE is_archived = 0")
        ),
        key=str.casefold,
    )
    statuses = distinct(
        "SELECT DISTINCT status FROM test_cases WHERE is_archived = 0"
    )
    for status in CASE_STATUS_ORDER:
        if status not in statuses:
            statuses.append(status)
    bug_statuses = distinct(
        "SELECT DISTINCT status FROM bug_reports WHERE is_archived = 0"
    )
    for status in BUG_STATUS_ORDER:
        if status not in bug_statuses:
            bug_statuses.append(status)
    testers = distinct(
        "SELECT tester_name FROM test_executions "
        "UNION SELECT reviewed_by FROM voice_analyses "
        "UNION SELECT reported_by FROM bug_reports WHERE is_archived = 0 "
        "UNION SELECT assigned_to FROM bug_reports WHERE is_archived = 0 "
        "UNION SELECT tester_name FROM bug_retests"
    )
    environments = distinct(
        "SELECT environment FROM test_executions "
        "UNION SELECT environment FROM bug_reports WHERE is_archived = 0"
    )
    return {
        "projects": projects,
        "modules": modules,
        "test_statuses": statuses,
        "bug_statuses": bug_statuses,
        "voice_statuses": list(VOICE_STATUS_ORDER),
        "severities": list(SEVERITY_ORDER),
        "priorities": list(PRIORITY_ORDER),
        "testers": sorted(set(testers), key=str.casefold),
        "environments": sorted(set(environments), key=str.casefold),
    }


def _recent_activity(
    executions: list[dict[str, Any]],
    bugs: list[dict[str, Any]],
    voice_analyses: list[dict[str, Any]],
) -> list[dict[str, str]]:
    activity: list[dict[str, str]] = []
    for execution in executions:
        activity.append(
            {
                "id": f"execution-{execution['execution_id']}",
                "record_type": "execution",
                "title": execution["test_case_title"],
                "detail": (
                    f"Marked {execution['status']} by {execution['tester_name']} "
                    f"in {execution['environment']}"
                ),
                "occurred_at": execution["executed_at"],
            }
        )
    for bug in bugs:
        activity.append(
            {
                "id": f"bug-{bug['bug_id']}",
                "record_type": "bug",
                "title": bug["bug_title"],
                "detail": f"Bug reported with {bug['severity']} severity",
                "occurred_at": bug["created_at"],
            }
        )
    for analysis in voice_analyses:
        activity.append(
            {
                "id": f"voice-{analysis['analysis_id']}",
                "record_type": "voice-analysis",
                "title": f"Call {analysis['call_id']}",
                "detail": f"Analysis saved as {analysis['review_status']}",
                "occurred_at": analysis["call_date"],
            }
        )
    activity.sort(key=lambda item: (item["occurred_at"], item["id"]), reverse=True)
    return activity[:5]


def get_report_overview(
    filters: dict[str, str | None],
    *,
    include_details: bool = True,
) -> dict[str, Any]:
    _initialize_report_sources()
    try:
        return _build_report_overview(filters, include_details=include_details)
    except sqlite3.OperationalError as exc:
        # The database file may have been replaced while the API was running.
        if "no such table" not in str(exc):
            raise
        _initialized_sources.discard(str(resolve_database_path().resolve()))
        _initialize_report_sources()
        return _build_report_overview(filters, include_details=include_details)


def _build_report_overview(
    filters: dict[str, str | None],
    *,
    include_details: bool,
) -> dict[str, Any]:
    connection = get_connection()
    try:
        all_test_cases = _report_test_cases(connection, filters)
        executions = _report_executions(connection, filters)
        bugs = _report_bugs(connection, filters)
        voice_analyses = _voice_report_rows(connection, filters)

        status_counts = Counter(case["status"] for case in all_test_cases)
        completed_count = sum(
            count
            for status, count in status_counts.items()
            if status.casefold() != "not executed"
        )
        matching_execution_case_ids = {
            execution["test_case_id"]
            for execution in executions
            if not execution["is_archived"]
        }
        covered_count = sum(
            case["test_case_id"] in matching_execution_case_ids
            for case in all_test_cases
        )
        total_cases = len(all_test_cases)
        summary = {
            "total_test_cases": total_cases,
            "passed_tests": status_counts.get("Pass", 0),
            "failed_tests": status_counts.get("Fail", 0),
            "blocked_tests": status_counts.get("Blocked", 0),
            "not_executed_tests": status_counts.get("Not Executed", 0),
            "utr_tests": status_counts.get("UTR", 0),
            "other_test_statuses": {
                status: count
                for status, count in sorted(status_counts.items())
                if status not in CASE_STATUS_ORDER
            },
            "total_executions": len(executions),
            "pass_rate": round(
                status_counts.get("Pass", 0) * 100 / completed_count, 2
            )
            if completed_count
            else 0,
            "execution_coverage": round(covered_count * 100 / total_cases, 2)
            if total_cases
            else 0,
            "total_bugs": len(bugs),
            "open_bugs": sum(
                bug["status"] in {"Open", "Reopened"} for bug in bugs
            ),
            "in_progress_bugs": sum(
                bug["status"] in {"In Progress", "Fixed", "Retest"} for bug in bugs
            ),
            "closed_bugs": sum(bug["status"] == "Closed" for bug in bugs),
            "total_voice_analyses": len(voice_analyses),
            "verified_analyses": sum(
                analysis["review_status"] == "Verified"
                for analysis in voice_analyses
            ),
            "unverified_analyses": sum(
                analysis["review_status"] == "Unverified"
                for analysis in voice_analyses
            ),
        }

        test_distribution = [
            {"label": status, "count": count}
            for status, count in sorted(
                status_counts.items(),
                key=lambda item: (
                    CASE_STATUS_ORDER.index(item[0])
                    if item[0] in CASE_STATUS_ORDER
                    else len(CASE_STATUS_ORDER),
                    item[0].casefold(),
                ),
            )
        ]
        daily_counts: dict[str, Counter[str]] = defaultdict(Counter)
        for execution in executions:
            daily_counts[execution["executed_at"][:10]][execution["status"]] += 1
        daily_trend = [
            {
                "date": day,
                "passed": counts.get("Pass", 0),
                "failed": counts.get("Fail", 0),
                "blocked": counts.get("Blocked", 0),
                "utr": counts.get("UTR", 0),
                "other": sum(
                    count
                    for status, count in counts.items()
                    if status not in {"Pass", "Fail", "Blocked", "UTR"}
                ),
            }
            for day, counts in sorted(daily_counts.items())
        ]
        bug_severity = Counter(bug["severity"] for bug in bugs)
        bug_status = Counter(bug["status"] for bug in bugs)
        module_statuses: dict[str, Counter[str]] = defaultdict(Counter)
        for case in all_test_cases:
            module_statuses[case["module_name"]][case["status"]] += 1
        module_summary = [
            {
                "module_name": module,
                "total": sum(counts.values()),
                "passed": counts.get("Pass", 0),
                "failed": counts.get("Fail", 0),
                "blocked": counts.get("Blocked", 0),
                "not_executed": counts.get("Not Executed", 0),
                "utr": counts.get("UTR", 0),
                "other": sum(
                    count
                    for status, count in counts.items()
                    if status not in CASE_STATUS_ORDER
                ),
            }
            for module, counts in sorted(
                module_statuses.items(), key=lambda item: item[0].casefold()
            )
        ]
        voice_suggested = Counter(
            analysis["suggested_status"] for analysis in voice_analyses
        )
        voice_review = Counter(
            analysis["review_status"] for analysis in voice_analyses
        )
        return {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "applied_filters": filters,
            "summary": summary,
            "test_status_distribution": test_distribution,
            "daily_execution_trend": daily_trend,
            "bug_severity_distribution": [
                {"label": severity, "count": bug_severity.get(severity, 0)}
                for severity in SEVERITY_ORDER
            ],
            "bug_status_distribution": [
                {"label": status, "count": bug_status.get(status, 0)}
                for status in BUG_STATUS_ORDER
                if bug_status.get(status, 0)
            ]
            + [
                {"label": status, "count": count}
                for status, count in sorted(bug_status.items())
                if status not in BUG_STATUS_ORDER
            ],
            "module_summary": module_summary,
            "voice_status_distribution": [
                {"label": status, "count": voice_suggested.get(status, 0)}
                for status in VOICE_STATUS_ORDER
            ],
            "voice_verification_distribution": [
                {"label": status, "count": voice_review.get(status, 0)}
                for status in ("Verified", "Unverified")
            ],
            "recent_activity": _recent_activity(executions, bugs, voice_analyses),
            "filter_options": _filter_options(connection),
            "test_cases": all_test_cases if include_details else [],
            "executions": executions if include_details else [],
            "bugs": bugs if include_details else [],
            "voice_analyses": voice_analyses if include_details else [],
        }
    finally:
        connection.close()


def _csv_value(value: Any) -> str:
    text = "" if value is None else str(value)
    if text.lstrip(" \t\r\n").startswith(("=", "+", "-", "@")):
        return f"'{text}"
    return text


def build_report_csv(
    report: dict[str, Any],
    report_type: str,
) -> str:
    rows: list[list[Any]] = [
        ["Report type", report_type],
        ["Generated at", report["generated_at"]],
        ["Applied filters", json.dumps(report["applied_filters"], sort_keys=True)],
        [],
    ]
    summary = report["summary"]
    if report_type == "summary":
        rows.extend(
            [
                ["Metric", "Value"],
                *[
                    [key.replace("_", " ").title(), value]
                    for key, value in summary.items()
                ],
                [
                    "Pass rate formula",
                    "Latest Pass cases / active cases with a completed latest execution",
                ],
                [
                    "Execution coverage formula",
                    "Active cases with at least one execution / active test cases",
                ],
            ]
        )
    elif report_type in {"test-executions", "failed-test-cases"}:
        headers = [
            "Test Case ID",
            "Module",
            "Test Case Title",
            "Expected Result",
            "Actual Result",
            "Status",
            "Tester",
            "Environment",
            "Execution Date",
            "Execution ID",
            "Archived Case",
        ]
        rows.append(headers)
        if report_type == "failed-test-cases":
            records = [
                item for item in report["test_cases"] if item["status"] == "Fail"
            ]
            rows.extend(
                [
                    item["test_case_id"],
                    item["module_name"],
                    item["test_case_title"],
                    item["expected_result"],
                    item["actual_result"],
                    item["status"],
                    item["tester_name"],
                    item["environment"],
                    item["executed_at"],
                    "",
                    "No",
                ]
                for item in records
            )
        else:
            rows.extend(
                [
                    item["test_case_id"],
                    item["module_name"],
                    item["test_case_title"],
                    item["expected_result"],
                    item["actual_result"],
                    item["status"],
                    item["tester_name"],
                    item["environment"],
                    item["executed_at"],
                    item["execution_id"],
                    "Yes" if item["is_archived"] else "No",
                ]
                for item in report["executions"]
            )
        rows.insert(4, ["Evidence references excluded from exports by default"])
    elif report_type == "bug-summary":
        rows.append(
            [
                "Bug ID",
                "Bug Title",
                "Module",
                "Severity",
                "Priority",
                "Status",
                "Assigned To",
                "Linked Test Case ID",
                "Linked Execution ID",
                "Retest History",
            ]
        )
        rows.insert(4, ["Evidence references excluded from exports by default"])
        rows.extend(
            [
                bug["bug_id"],
                bug["bug_title"],
                bug["module"],
                bug["severity"],
                bug["priority"],
                bug["status"],
                bug["assigned_to"],
                bug["linked_test_case_id"],
                bug["linked_execution_id"],
                "; ".join(
                    f"{retest['result']} on {retest['created_at']} by {retest['tester_name']}"
                    for retest in bug["retests"]
                ),
            ]
            for bug in report["bugs"]
        )
    else:
        rows.append(
            [
                "Analysis ID",
                "Project",
                "Campaign",
                "Call ID",
                "Call Date",
                "Suggested Status",
                "Tester-confirmed Status",
                "Review Status",
                "Observations",
                "Identified Defects",
                "Severity Suggestion",
                "Priority Suggestion",
                "Reviewer",
            ]
        )
        rows.insert(4, ["Raw transcripts and transcript evidence are excluded"])
        rows.extend(
            [
                analysis["analysis_id"],
                analysis["project_name"],
                analysis["campaign_name"],
                analysis["call_id"],
                analysis["call_date"],
                analysis["suggested_status"],
                analysis["tester_confirmed_status"],
                analysis["review_status"],
                analysis["observations"],
                "; ".join(
                    f"{finding['title']} ({finding['severity'] or 'Severity not suggested'})"
                    for finding in analysis["identified_defects"]
                ),
                analysis["severity"],
                analysis["priority"],
                analysis["reviewed_by"],
            ]
            for analysis in report["voice_analyses"]
        )

    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerows([_csv_value(value) for value in row] for row in rows)
    return output.getvalue()
