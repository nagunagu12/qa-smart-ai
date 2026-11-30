from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from backend.app.reports_schemas import ReportOverview, ReportType
from backend.app.reports_store import (
    BUG_STATUS_ORDER,
    CASE_STATUS_ORDER,
    VOICE_STATUS_ORDER,
    build_report_csv,
    get_report_overview,
)
from backend.app.settings_store import get_settings


router = APIRouter()


def _report_filters(
    project: Annotated[str | None, Query(max_length=120)] = None,
    module: Annotated[str | None, Query(max_length=120)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
    test_status: Annotated[str | None, Query(max_length=80)] = None,
    bug_status: Annotated[str | None, Query(max_length=80)] = None,
    voice_status: Annotated[str | None, Query(max_length=80)] = None,
    verification_status: Literal["Verified", "Unverified"] | None = None,
    severity: Literal["Critical", "High", "Medium", "Low"] | None = None,
    priority: Literal["P1", "P2", "P3", "P4"] | None = None,
    tester: Annotated[str | None, Query(max_length=120)] = None,
    environment: Literal["Development", "QA", "UAT", "Production"] | None = None,
) -> dict[str, str | None]:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=422,
            detail="date_from must be on or before date_to.",
        )
    for name, value, allowed in (
        ("test_status", test_status, CASE_STATUS_ORDER),
        ("bug_status", bug_status, BUG_STATUS_ORDER),
        ("voice_status", voice_status, VOICE_STATUS_ORDER),
    ):
        # Matching stays case-insensitive; values outside the stored set can never match.
        if value and value.casefold() not in {status.casefold() for status in allowed}:
            raise HTTPException(
                status_code=422,
                detail=f"{name} must be one of: {', '.join(allowed)}.",
            )
    return {
        "project": project,
        "module": module,
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "test_status": test_status,
        "bug_status": bug_status,
        "voice_status": voice_status,
        "verification_status": verification_status,
        "severity": severity,
        "priority": priority,
        "tester": tester,
        "environment": environment,
    }


ReportFilters = Annotated[dict[str, str | None], Depends(_report_filters)]


def _apply_report_privacy(
    report: dict[str, object],
    *,
    redact_sensitive: bool,
    include_evidence: bool,
) -> None:
    for collection in ("test_cases", "executions", "bugs", "voice_analyses"):
        rows = report.get(collection, [])
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            if redact_sensitive:
                for field in ("tester_name", "assigned_to", "reviewed_by"):
                    if field in row:
                        row[field] = ""
            if not include_evidence:
                for field in ("evidence",):
                    if field in row:
                        row[field] = ""
                for retest in row.get("retests", []):
                    if isinstance(retest, dict) and "evidence" in retest:
                        retest["evidence"] = ""

    filter_options = report.get("filter_options")
    if redact_sensitive and isinstance(filter_options, dict):
        filter_options["testers"] = []

    activity = report.get("recent_activity", [])
    if redact_sensitive and isinstance(activity, list):
        for item in activity:
            if not isinstance(item, dict) or item.get("record_type") != "execution":
                continue
            detail = str(item.get("detail", ""))
            before_name, separator, after_name = detail.partition(" by ")
            if separator:
                _name, _, environment = after_name.partition(" in ")
                item["detail"] = f"{before_name} in {environment}" if environment else before_name


@router.get(
    "/api/v1/reports/summary",
    response_model=ReportOverview,
    tags=["reports"],
)
def report_summary_endpoint(
    filters: ReportFilters,
    include_details: bool = False,
) -> ReportOverview:
    settings = get_settings()
    report = get_report_overview(filters, include_details=include_details)
    _apply_report_privacy(
        report,
        redact_sensitive=settings.redact_sensitive_information,
        include_evidence=settings.show_evidence_in_reports,
    )
    return ReportOverview.model_validate(report)


@router.get("/api/v1/reports/export.csv", tags=["reports"])
def export_report_endpoint(
    filters: ReportFilters,
    report_type: ReportType = Query(default="summary"),
) -> Response:
    settings = get_settings()
    report = get_report_overview(filters, include_details=True)
    _apply_report_privacy(
        report,
        redact_sensitive=settings.exclude_sensitive_from_csv,
        include_evidence=not settings.exclude_sensitive_from_csv,
    )
    csv_content = build_report_csv(report, report_type)
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="qa-{report_type}.csv"'
        },
    )
