"""Local concurrency / light load test (synthetic data, isolated DB on :8120).

LOAD_WORKERS concurrent clients (default 20) x 15 iterations. Each iteration: create a test case, record an
execution, then read the managed list and the reports summary. Checks for server errors,
lost or duplicated writes, and latency.
"""
import json
import os
import statistics
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import os as _os
import sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import qa_auth  # noqa: E402  (signed-in clients)
import httpx

API = "http://127.0.0.1:8120"
WORKERS = int(os.environ.get("LOAD_WORKERS", "20"))  # concurrent clients
ITERATIONS = 15                                       # iterations per client
RUN = uuid.uuid4().hex[:6].upper()
latencies: dict[str, list[float]] = {"create": [], "execute": [], "list": [], "summary": []}
errors: list[str] = []


def timed(kind, fn):
    start = time.perf_counter()
    try:
        response = fn()
    except httpx.HTTPError as exc:  # transport failures count as errors, not crashes
        latencies[kind].append((time.perf_counter() - start) * 1000)
        errors.append(f"{kind} {type(exc).__name__}: {exc}"[:160])
        return None
    latencies[kind].append((time.perf_counter() - start) * 1000)
    if response.status_code >= 400:
        errors.append(f"{kind} HTTP {response.status_code}: {response.text[:120]}")
    return response


phase_started: list[float] = []
# Every client is created and signed in before timing starts. Creating an httpx client costs
# ~1.4 s of Python time on Windows (SSL context), so 20 at once delayed the first timed requests
# by up to ~9 s inside this load generator, not in the API (measured 2026-11-30, Phase 3).
ready = threading.Barrier(WORKERS, action=lambda: phase_started.append(time.perf_counter()))


def worker(index: int):
    client = qa_auth.client('QA Tester', timeout=30)  # already signed in; closed below
    ready.wait()
    try:
        for i in range(ITERATIONS):
            case_id = f"TC-LOAD-{RUN}-{index:02d}-{i:02d}"
            timed("create", lambda: client.post("/api/v1/test-cases", json=dict(
                test_case_id=case_id, module_name=f"Load {RUN}", test_scenario="Load", test_case_title=f"Load case {index}-{i}",
                test_case_description="Synthetic", preconditions="None", test_steps="1. x", test_data="x", expected_result="x",
                actual_result="", testing_type="Functional", priority="Low", status="Not Executed")))
            timed("execute", lambda: client.post(f"/api/v1/test-cases/{case_id}/executions", json=dict(
                status="Pass" if i % 2 else "Fail", actual_result="Synthetic load run", tester_name="Load Tester",
                environment="QA", evidence="Synthetic ref")))
            timed("list", lambda: client.get("/api/v1/test-cases/manage", params={"q": f"TC-LOAD-{RUN}"}))
            timed("summary", lambda: client.get("/api/v1/reports/summary"))
    finally:
        client.close()

with ThreadPoolExecutor(max_workers=WORKERS) as pool:
    list(pool.map(worker, range(WORKERS)))
elapsed = time.perf_counter() - phase_started[0]  # the timed phase only (after every client signed in)

expected = WORKERS * ITERATIONS
admin = qa_auth.client('Admin', timeout=30)
total = admin.get("/api/v1/test-cases/manage", params={"q": f"TC-LOAD-{RUN}", "page_size": 1}).json()["total"]
executions = admin.get("/api/v1/executions/manage", params={"q": f"TC-LOAD-{RUN}", "page_size": 1}).json()["total"]
admin.close()


def pct(values, p):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * p))]


requests = sum(len(v) for v in latencies.values())
report = {
    "workers": WORKERS, "iterations": ITERATIONS, "requests": requests, "seconds": round(elapsed, 1),
    "throughput_rps": round(requests / elapsed, 1), "errors": len(errors), "error_samples": errors[:5],
    "expected_cases": expected, "stored_cases": total, "expected_executions": expected, "stored_executions": executions,
    "latency_ms": {k: {"p50": round(statistics.median(v)), "p95": round(pct(v, 0.95)), "max": round(max(v))} for k, v in latencies.items()},
}
checks = [
    ("LOAD-01", f"No server or client errors under {WORKERS} concurrent clients", report["errors"] == 0),
    ("LOAD-02", "No lost or duplicated writes (cases and executions exactly as sent)", total == expected and executions == expected),
    ("LOAD-03", "p95 latency under 1,000 ms for every request type", all(v["p95"] < 1000 for v in report["latency_ms"].values())),
]
results = [dict(id=i, module="Cross-module", type="Performance", name=n, status="PASS" if ok else "FAIL", detail=json.dumps(report["latency_ms"]) if i == "LOAD-03" else "") for i, n, ok in checks]
print(json.dumps(report, indent=1))
for r in results:
    print(f"{r['status']:7} {r['id']} {r['name']}")
json.dump({"report": report, "results": results}, open(sys.argv[1], "w"), indent=2)
