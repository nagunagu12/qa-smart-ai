import sqlite3
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status

from backend.app.voice_analyzer_schemas import (
    AnalyzeTranscriptRequest,
    VoiceAnalysisDraft,
    VoiceAnalysisPage,
    VoiceAnalysisRecord,
    VoiceAnalysisReviewRequest,
    VoiceAnalysisSaveRequest,
    VoiceAnalysisUpdateRequest,
    VoiceSuggestedStatus,
)
from backend.app.voice_analyzer_service import analyze_transcript, new_analysis_id
from backend.app.voice_analyzer_store import (
    AnalysisLinkNotFound,
    get_analysis,
    list_analyses,
    mark_reviewed,
    save_analysis,
    update_analysis,
)
from backend.app.settings_store import get_settings


router = APIRouter()


@router.post(
    "/api/v1/voice-analyses/analyze",
    response_model=VoiceAnalysisDraft,
    tags=["voice analyses"],
)
async def analyze_transcript_endpoint(
    request: AnalyzeTranscriptRequest,
) -> VoiceAnalysisDraft:
    from backend.app.voice_analyzer_store import _validate_test_case_link

    try:
        _validate_test_case_link(request)
    except AnalysisLinkNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    provider, result = await analyze_transcript(request)
    return VoiceAnalysisDraft(
        analysis_id=new_analysis_id(),
        call=request,
        result=result,
        provider=provider,
        is_mock=provider == "mock",
    )


@router.post(
    "/api/v1/voice-analyses",
    response_model=VoiceAnalysisRecord,
    status_code=status.HTTP_201_CREATED,
    tags=["voice analyses"],
)
def save_analysis_endpoint(request: VoiceAnalysisSaveRequest) -> VoiceAnalysisRecord:
    if request.save_transcript and not get_settings().store_original_transcripts:
        raise HTTPException(
            status_code=403,
            detail=(
                "Original transcript storage is disabled in Settings. Enable it "
                "there and confirm transcript storage for this analysis."
            ),
        )
    try:
        record = save_analysis(
            analysis_id=request.analysis_id,
            call=request.call,
            result=request.result,
            provider=request.provider,
            is_mock=request.is_mock,
            save_transcript=request.save_transcript,
        )
    except AnalysisLinkNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="This analysis has already been saved.") from exc
    return VoiceAnalysisRecord.model_validate(record)


@router.get(
    "/api/v1/voice-analyses/manage",
    response_model=VoiceAnalysisPage,
    tags=["voice analyses"],
)
def list_analyses_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    project: Annotated[str | None, Query(max_length=120)] = None,
    campaign: Annotated[str | None, Query(max_length=160)] = None,
    call_id: Annotated[str | None, Query(max_length=160)] = None,
    status_filter: VoiceSuggestedStatus | None = Query(default=None, alias="status"),
    review_status: Annotated[str | None, Query(max_length=20)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> VoiceAnalysisPage:
    if review_status and review_status not in {"Unverified", "Verified"}:
        raise HTTPException(
            status_code=422,
            detail="review_status must be Unverified or Verified.",
        )
    items, total = list_analyses(
        query=q,
        project=project,
        campaign=campaign,
        call_id=call_id,
        status=status_filter,
        review_status=review_status,
        page=page,
        page_size=page_size,
    )
    return VoiceAnalysisPage(
        items=[VoiceAnalysisRecord.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/api/v1/voice-analyses/export", tags=["voice analyses"])
def export_analyses_endpoint(
    q: Annotated[str | None, Query(max_length=200)] = None,
    project: Annotated[str | None, Query(max_length=120)] = None,
    campaign: Annotated[str | None, Query(max_length=160)] = None,
    call_id: Annotated[str | None, Query(max_length=160)] = None,
    status_filter: VoiceSuggestedStatus | None = Query(default=None, alias="status"),
    review_status: Annotated[str | None, Query(max_length=20)] = None,
) -> list[VoiceAnalysisRecord]:
    if review_status and review_status not in {"Unverified", "Verified"}:
        raise HTTPException(
            status_code=422,
            detail="review_status must be Unverified or Verified.",
        )
    items, _total = list_analyses(
        query=q,
        project=project,
        campaign=campaign,
        call_id=call_id,
        status=status_filter,
        review_status=review_status,
        page=None,
        page_size=None,
    )
    return [VoiceAnalysisRecord.model_validate(item) for item in items]


@router.get(
    "/api/v1/voice-analyses/{analysis_id}",
    response_model=VoiceAnalysisRecord,
    tags=["voice analyses"],
)
def get_analysis_endpoint(analysis_id: str) -> VoiceAnalysisRecord:
    record = get_analysis(analysis_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Voice analysis not found.")
    return VoiceAnalysisRecord.model_validate(record)


@router.put(
    "/api/v1/voice-analyses/{analysis_id}",
    response_model=VoiceAnalysisRecord,
    tags=["voice analyses"],
)
def update_analysis_endpoint(
    analysis_id: str,
    request: VoiceAnalysisUpdateRequest,
) -> VoiceAnalysisRecord:
    if request.save_transcript and not get_settings().store_original_transcripts:
        raise HTTPException(
            status_code=403,
            detail=(
                "Original transcript storage is disabled in Settings. Enable it "
                "there and confirm transcript storage for this analysis."
            ),
        )
    try:
        record = update_analysis(
            analysis_id,
            call=request.call,
            result=request.result,
            save_transcript=request.save_transcript,
        )
    except AnalysisLinkNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if record is None:
        raise HTTPException(status_code=404, detail="Voice analysis not found.")
    return VoiceAnalysisRecord.model_validate(record)


@router.post(
    "/api/v1/voice-analyses/{analysis_id}/review",
    response_model=VoiceAnalysisRecord,
    tags=["voice analyses"],
)
def review_analysis_endpoint(
    analysis_id: str,
    request: VoiceAnalysisReviewRequest,
) -> VoiceAnalysisRecord:
    record = mark_reviewed(analysis_id, request.reviewed_by)
    if record is None:
        raise HTTPException(status_code=404, detail="Voice analysis not found.")
    return VoiceAnalysisRecord.model_validate(record)
