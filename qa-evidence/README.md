# QA Smart AI — QA evidence and test tooling

Permanent local copy of the end-to-end test scripts, results, logs, screenshots and exports produced during final QA. Everything here uses **synthetic data only**.

**What is in Git (Phase 4):** only this README and the maintained test tooling in `scripts/`, which contains synthetic data and no credentials. Everything else stays local and is git-ignored:
- `databases/` (test databases);
- `logs/`, `screenshots/`, `downloads/` and `results/`;
- `review-accounts.local.json` (review-account passwords);
- `node_modules/`;
- one-off investigation scripts from earlier phases.

`deploy/check_config.py` verifies this before every push.

**Local secrets the scripts read at run time, never stored in Git:**
- the review-account passwords, from `review-accounts.local.json`, written by `seed_accounts.py`;
- the local PostgreSQL test server credentials, from `%LOCALAPPDATA%\qa-smart-ai\postgres\credentials.json`.

## Contents

| Folder | What it holds |
|---|---|
| `scripts/` | Test tooling (see below). |
| `scripts/ui/` | Playwright browser suites, with their `node_modules` (playwright-core, axe-core). |
| `results/` | Machine-readable results: `results-ui-<browser>.json`, `results-layout-<browser>.json`, `results-extra-edge.json`, `final-api.json`, `final-load.json`, `perf-<label>-<users>.json`, persistence snapshots, `pip-audit.json`, dependency freezes. |
| `logs/` | `cross-browser/`, `final-run/`, `perf/` (load matrix), `api/` (API server stdout/stderr from the last run). |
| `screenshots/` | Desktop, mobile, tablet, dark-mode, print-layout, favicon and failure screenshots. |
| `downloads/` | CSV exports and the generated report PDF captured by the tests. |
| `databases/` | Isolated synthetic SQLite databases used by the runs, including `perf-seed.sqlite3` (the fixed seed for load tests). **The project database `backend/qa_smart_ai.db` is never used.** |

## Scripts

| Script | Purpose |
|---|---|
| `restart-api.ps1 -DbName <file> [-Workers N]` | Restarts only the API on 127.0.0.1:8120 against `databases/<file>`, Mock AI, CORS limited to the 5183 origin. |
| `restart-web.ps1` | Restarts only the frontend on 127.0.0.1:5183 pointing at the API on 8120. |
| `ui/e2e.js` | Functional E2E across all nine modules (76 cases). Expects an empty database. `BROWSER=edge|chrome|firefox|webkit`. |
| `ui/ui-layout.js` | Responsive (375/768 px) and dark-mode checks (29 cases). |
| `ui/e2e-extra.js` | Copy, Regenerate, pagination, print/PDF, edits, favicon, axe-core accessibility (26 cases). |
| `ui/tc07-repro.js` | Repeated replay used to diagnose TC-07. |
| `api_checks.py <out.json>` | API boundary, negative and security checks (25 cases). |
| `load_test.py <out.json>` | Concurrency test; `LOAD_WORKERS` sets concurrent users (default 20). Criteria: 0 errors, no lost writes, p95 < 1,000 ms for every request type. |
| `perf-matrix.sh` | Load test at 1/5/10/20 users on fresh copies of the seed. Env: `LABEL`, `LEVELS`, `API_WORKERS`, `QA_SMART_AI_SQLITE_JOURNAL_MODE`. |
| `snapshot.py <out.json>` | Normalised snapshot of all data via the API (restart-persistence checks). |
| `cross-browser.sh` | Functional and layout suites on each browser, each on a fresh database. |
| `final-run.sh` | Final Edge gate: E2E, extended, API, load and API+frontend restart persistence. |
| `compare_latest_query.py` | Proves the optimised latest-status SQL returns the same rows as the original. |
| `settings_live_check.py` | Module 9 settings round-trip checks. |

## Running

From Git Bash in the project root, with the frontend already running on 5183:

```bash
bash qa-evidence/scripts/final-run.sh                                 # Edge regression gate
BROWSERS="chrome firefox webkit" bash qa-evidence/scripts/cross-browser.sh
LABEL=check bash qa-evidence/scripts/perf-matrix.sh                    # 1/5/10/20 users
```

Edge and Chrome use the installed browsers. Firefox and WebKit need Playwright's browser builds (about 530 MB, not stored here). Install them once:

```bash
cd qa-evidence/scripts/ui
PLAYWRIGHT_BROWSERS_PATH=../../tools/pw-browsers npx playwright@1.65.1 install firefox webkit
```

The scripts look for browsers in `qa-evidence/tools/pw-browsers` unless `PLAYWRIGHT_BROWSERS_PATH` is set.
