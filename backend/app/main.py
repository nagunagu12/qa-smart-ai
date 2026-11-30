import logging
import os
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from backend.app.auth_routes import router as auth_router, users_router
from backend.app.database import require_workspace_for_request, reset_workspace_database
from backend.app.bug_report_routes import router as bug_report_router
from backend.app.bug_tracker_routes import router as bug_tracker_router
from backend.app.execution_routes import router as execution_router
from backend.app.reports_routes import router as reports_router
from backend.app.settings_routes import router as settings_router
from backend.app.test_case_routes import router as test_case_router
from backend.app.voice_analyzer_routes import router as voice_analyzer_router
from backend.app.workspace_routes import router as workspace_router
from backend.app.security import qa_access, settings_access
from backend.app import production
from backend.app.version import APP_VERSION


DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)


def parse_allowed_origins(value: str | None = None) -> list[str]:
    """Parse explicit browser origins, permitting plain HTTP only on localhost."""
    if value is None:
        return list(DEFAULT_ALLOWED_ORIGINS)
    if not value.strip():
        return []

    origins: list[str] = []
    for candidate in value.split(","):
        candidate = candidate.strip().rstrip("/")
        if not candidate:
            continue
        if candidate == "*" or "*" in candidate:
            raise ValueError("CORS origins cannot contain a wildcard.")

        parsed = urlsplit(candidate)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.netloc
            or parsed.path
            or parsed.query
            or parsed.fragment
            or parsed.username
            or parsed.password
        ):
            raise ValueError(
                "Each CORS origin must be an HTTP(S) origin without a path."
            )

        hostname = (parsed.hostname or "").lower()
        if parsed.scheme == "http" and hostname not in {
            "localhost",
            "127.0.0.1",
            "::1",
        }:
            raise ValueError("Non-local CORS origins must use HTTPS.")

        normalized = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
        if normalized not in origins:
            origins.append(normalized)

    return origins


allowed_origins = parse_allowed_origins(
    os.environ.get("QA_SMART_AI_ALLOWED_ORIGINS")
)

# Interactive API docs are useful locally; set QA_SMART_AI_API_DOCS=false on internet-facing deployments.
_docs = os.environ.get("QA_SMART_AI_API_DOCS", "true").strip().lower() in {"1", "true", "yes", "on"}

def _configure_logging() -> None:
    """App messages (startup summary, bootstrap, readiness failures) go to stdout for the host's log
    stream. Never log secrets: database URLs are shown without passwords, tokens and passwords never."""
    logger = logging.getLogger("qa_smart_ai")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        logger.addHandler(handler)
        logger.propagate = False
    logger.setLevel(os.environ.get("QA_SMART_AI_LOG_LEVEL", "INFO").strip().upper() or "INFO")


@asynccontextmanager
async def lifespan(_app):
    _configure_logging()
    # Production: refuse unsafe settings before serving anything (the deploy then fails its health check).
    production.enforce_production_settings()
    logging.getLogger("qa_smart_ai").info(production.startup_summary())
    production.bootstrap_first_admin()
    yield


app = FastAPI(
    lifespan=lifespan,
    docs_url="/docs" if _docs else None,
    redoc_url="/redoc" if _docs else None,
    openapi_url="/openapi.json" if _docs else None,
    title="QA Smart AI API",
    version=APP_VERSION,
    description="QA Smart AI API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    # Credentials (the session cookie) are allowed only for the explicit origins above.
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Accept", "Content-Type", "X-CSRF-Token"],
)

class WorkspaceIsolationMiddleware:
    """Fail closed: inside a request, QA data is reachable only after the workspace dependency
    has bound the request to the selected workspace's database."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.inner(scope, receive, send)
            return
        token = require_workspace_for_request()
        try:
            await self.inner(scope, receive, send)
        finally:
            reset_workspace_database(token)


app.add_middleware(WorkspaceIsolationMiddleware)
app.add_middleware(production.SecurityHeadersMiddleware)  # outermost: every response gets the headers

# Public: /health and sign-in. Everything else requires an authenticated session.
app.include_router(auth_router)
app.include_router(users_router)  # Admin only
app.include_router(workspace_router)  # list/select for everyone; create/update Admin; members for Managers

# QA modules: every role may read; Admin and QA Tester may change data or run AI.
_qa = [Depends(qa_access)]
app.include_router(test_case_router, dependencies=_qa)
app.include_router(execution_router, dependencies=_qa)
app.include_router(bug_report_router, dependencies=_qa)
app.include_router(bug_tracker_router, dependencies=_qa)
app.include_router(voice_analyzer_router, dependencies=_qa)
app.include_router(reports_router, dependencies=_qa)
# Settings: every role may read; only Admin may change or test them.
app.include_router(settings_router, dependencies=[Depends(settings_access)])


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    """Liveness: the process is up (no dependencies)."""
    return {
        "status": "healthy",
        "service": "qa-smart-ai-api",
    }


@app.get("/health/ready", tags=["health"])
def readiness_check():
    """Readiness for the hosting health check: the database is reachable and migrated."""
    ready, body = production.readiness()
    return JSONResponse(body, status_code=200 if ready else 503)
