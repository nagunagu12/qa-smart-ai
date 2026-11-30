"""Capture a normalized snapshot of all QA data via the API (for restart-persistence comparison)."""
import json
import sys
import os as _os
import sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import qa_auth  # noqa: E402  (signed-in clients)
import httpx

c = qa_auth.client("Admin", timeout=30)


def items(path, **params):
    body = c.get(path, params={"page_size": 100, **params}).json()
    return body if isinstance(body, list) else body.get("items", body)


snap = {
    "settings": c.get("/api/v1/settings").json()["settings"],
    "summary": {k: v for k, v in c.get("/api/v1/reports/summary").json()["summary"].items()},
    "test_cases": sorted((t["test_case_id"], t["status"], t["test_case_title"], t["is_archived"]) for t in items("/api/v1/test-cases/manage") + items("/api/v1/test-cases/manage", archived="true")),
    "executions": sorted((e["execution_id"], e["test_case_id"], e["status"]) for e in items("/api/v1/executions/manage")),
    "bugs": sorted((b["bug_id"], b["status"], len(c.get(f"/api/v1/bugs/{b['bug_id']}").json()["retests"])) for b in items("/api/v1/bugs/manage") + items("/api/v1/bugs/manage", archived="true")),
    "users": sorted((u["email"], u["role"], u["is_active"]) for u in c.get("/api/v1/users").json()),
    "voice": sorted((v["analysis_id"], v["review_status"]) for v in items("/api/v1/voice-analyses/manage")),
}
json.dump(snap, open(sys.argv[1], "w"), indent=1, default=str)
print({k: (len(v) if isinstance(v, list) else "ok") for k, v in snap.items()})
