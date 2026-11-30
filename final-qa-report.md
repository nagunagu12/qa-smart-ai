# QA Smart AI — Final QA Report

**Date:** 2026-11-30  **Build under test:** v0.1.0, local working tree (uncommitted)
**Environment:** Windows 11 · Microsoft Edge, Google Chrome, Firefox and WebKit via Playwright · Python 3.12 / FastAPI 0.165.0 / Starlette 1.10.0 · PostgreSQL 17.9 (local, loopback) and SQLite · React 19 / Vite 7
**Services:** website **http://127.0.0.1:5183/** · API health **http://127.0.0.1:8120/health** (loopback only)
**Data:** synthetic records only, in isolated SQLite files and isolated PostgreSQL databases (one per suite); each suite ran on its own fresh database. The project database `backend/qa_smart_ai.db` was never written; its SHA-256 (`e5c599d1…2955dc7`) was identical before and after every phase. A copy of it was opened with the upgraded code to prove its records are preserved.
**Status:** Version 0.1.0 complete for local use; source code pushed to the private GitHub repository (§F). Online deployment is prepared but not executed, by decision.

## F. Final delivery: local completion and private GitHub upload (2026-11-30)

**Scope (by decision):** complete the project for local use and upload the source code to the private GitHub repository. No online deployment and no paid hosting. The Render and Vercel configuration stays prepared but unused (§P4, DEPLOYMENT.md).

### F.1 Module completeness

| # | Module | Status | Evidence (latest runs) |
|---|---|---|---|
| 1 | Dashboard | Complete | Functional E2E (DASH-*), 4 browsers, development and production configuration |
| 2 | AI Test Case Generator | Complete (Mock AI by default) | GEN-* E2E; backend generator tests |
| 3 | AI Bug Report Generator | Complete (Mock AI by default) | BUG-GEN E2E; backend tests |
| 4 | Test Cases | Complete | TC-* E2E; isolation and race tests |
| 5 | Test Execution | Complete | EX-* E2E; immutable history tests |
| 6 | Bug Tracker | Complete | BT-* E2E; lifecycle, retest and link tests |
| 7 | Voice Agent Analyzer | Complete | VA-* E2E; privacy and duplicate-bug tests |
| 8 | Reports | Complete | REP-* E2E (including the CSV export fix P4-D2); report tests |
| 9 | Settings | Complete | SET-* E2E; per-workspace settings tests |
| — | Authentication and roles, workspaces, PostgreSQL, backup and restore | Complete | §A, §P2, §P3 and §P4 suites |

**Not implemented, by decision or scope:**
- public self-registration: replaced by Admin-created accounts, decision D1;
- live AI provider calls: Mock AI only, as approved;
- online hosting.

**No open critical, high or medium defects.** All defects found in the phases were fixed and covered by tests: §A.4, §P2.4, §P3.4, §P4.4.

### F.2 Final verification

| Check | Result |
|---|---|
| Latest full regression (§P4.2) | 562/562 browser checks on 4 browsers against the production simulation. Smoke test 8 passed, 1 skipped (live-host only). Load test 12/12 (1/5/10/20 users). Backend 244 passed on SQLite (0 failed) and 232 on PostgreSQL (0 failed). Frontend 62 passed. |
| Changes since that regression | Documentation and repository settings only: README, ignore rules, `.gitattributes`, docs. No application code changed. |
| **Clean checkout of the commit** (fresh clone, then the README steps) | 159 files, 0 database files. Fresh Python 3.12 virtual environment, with `pip install -r backend/requirements-dev.txt` and `pip check` clean. Backend tests: **244 passed, 0 failed** (6 PostgreSQL-only skipped). Quick start: first Admin created with the CLI, API healthy and ready, sign-in 200 in the Default workspace, dashboard data 200. Frontend `npm ci`: **62 passed**; production build OK. `deploy/check_config.py`: OK. |
| Localhost | Website http://127.0.0.1:5183/ (HTTP 200) and API http://127.0.0.1:8120/health/ready (`ready`, database ok), on the local PostgreSQL review database |
| Secrets and data excluded from Git | `deploy/check_config.py` OK. No credential patterns and none of the local test secrets in any committed file; no personal identifiers. Ignored and confirmed: `.env` files, `backend/qa_smart_ai.db` and every SQLite file, backups and dumps, keys and certificates, `qa-evidence` data and `review-accounts.local.json`, `node_modules`, `.venv`. |
| Project database | Never written; SHA-256 `e5c599d1…2955dc7` unchanged. |

### F.3 GitHub

- **Repository:** `https://github.com/nagunagu12/qa-smart-ai`, **private**. Verified: HTTP 404 without credentials.
- **Pushed to `main`:** the application commit "QA Smart AI 0.1.0: nine modules complete, auth, workspaces, PostgreSQL" and this documentation commit. The remote `main` was checked to match the local commit after the push.
- **Contents:** application code, tests, documentation, `deploy/` tools, the CI workflow and Dependabot, and the sanitized test tooling in `qa-evidence/scripts`.
- **GitHub Actions** runs the CI workflow on the push. Its result is visible in the repository's **Actions** tab, which requires sign-in (private repository).

### F.4 Known limitations

- **Hosting:** runs on localhost only, by decision. Online deployment is prepared but not executed.
- **Accounts:** no email-based password reset, MFA or SSO; Admins reset passwords.
- **20 concurrent users** requires PostgreSQL. SQLite fails the 10- and 20-user targets. On Windows, run one API process.
- **AI:** real AI providers are tested only with mocked connections.
- **Not tested:** real Safari and physical mobile devices, and manual screen-reader use.
- **Evidence and PDFs:** evidence is text references (no uploads); PDFs come from the browser's print function.
- **Build warning:** Vite reports a non-blocking large-bundle advisory.

---

## P4. Previous phase — Secure Online Deployment (2026-11-30): prepared and verified locally, NOT deployed

**Deployment readiness: ready to deploy after your approval.** Configuration, safeguards and tooling are complete and verified on a local production simulation. Not yet done, because each needs your approval: creating the paid Render services, pushing the new commits to GitHub, and publishing the Vercel site. The live smoke test (`deploy/smoke_test.py`) is therefore not yet executed against real hosts.

### P4.1 What was built

| Area | Implementation |
|---|---|
| Phase 3 status | LOAD-03 (20 users) **resolved on PostgreSQL** (§P3.3), and passed again here in production mode through HTTPS (P4.3). |
| Render (`render.yaml`) | PostgreSQL 17, paid `basic-256mb` (daily backups and point-in-time recovery; the free plan has none and expires after 30 days), **`ipAllowList: []`**: no internet access, private network only. The API (`starter`, same region): `pip install -r backend/requirements.txt`; uvicorn with `--proxy-headers` and 2 workers; health check `/health/ready`; deploys only after CI passes (`autoDeployTrigger: checksPass`). All secrets are `sync: false` (Render Dashboard only); the database URL comes from the database (`fromDatabase`). |
| Vercel (`frontend/vercel.json`, `.env.production`) | Proxies `/api/*`, `/health` and `/health/ready` to Render, so the browser sees one origin and the session cookie is first-party. **Strict CSP** (`default-src 'self'`, no inline script or style, no `eval`, `frame-ancestors 'none'`, `upgrade-insecure-requests`), HSTS, `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP. Hashed assets are `immutable`; `index.html` is `no-cache`. Build calls `/api` on its own origin. |
| API production mode (`QA_SMART_AI_ENV=production`) | Refuses to start unless: PostgreSQL with `sslmode` require, verify-ca or verify-full (added automatically when missing); `Secure` cookies with `SameSite` lax or strict; API docs off; HTTPS-only origins; no real AI provider without a key; complete and strong bootstrap settings. HSTS and a deny-all CSP on API responses; `nosniff`, `DENY`, `no-referrer` and `Permissions-Policy` always; `no-store` on API data. `/health/ready` checks the database and migrations (503 without details). |
| First Admin | `QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL` and `_PASSWORD` (Render secrets) create the first Admin only when no account exists. A password change is forced at first sign-in; remove the variables afterwards. Logged without the password. |
| Logging | The `qa_smart_ai` logger writes the startup summary (database URL without its password), bootstrap notices and readiness failures to stdout for Render's log stream. Level: `QA_SMART_AI_LOG_LEVEL`. |
| GitHub | `.github/workflows/ci.yml`: configuration and secret check; backend tests on SQLite and PostgreSQL 17 (with `pg_dump` 17); frontend tests, build and `npm audit`. `.github/dependabot.yml` (pip, npm, actions). Runtime and dev requirements split (pytest no longer installed in production). `.gitignore` allows only the public `frontend/.env.production`. |
| Deployment tooling | `deploy/check_config.py`: configuration consistency and secret scan of everything Git would publish (also searches for the actual local test secrets). `deploy/smoke_test.py`: 9 post-deployment checks. `deploy/local-vercel-sim.mjs`: serves the build with the real `vercel.json`. `DEPLOYMENT.md`: step-by-step instructions, backups, rollback, operations. |

### P4.2 Test results (final state)

The production simulation applies the real `vercel.json` (headers, CSP and rewrites) over HTTPS on `https://localhost:5190`, in front of the API in production mode (exactly the `render.yaml` environment) on PostgreSQL over TLS 1.3, with Secure cookies.

| Suite (production simulation) | Edge | Chrome | Firefox | WebKit | Total |
|---|---|---|---|---|---|
| Functional E2E, all 9 modules (76) | 76/76 | 76/76 | 76/76 | 76/76 | **304/304** |
| Responsive + dark mode (29) | 29/29 | 29/29 | 29/29 | 29/29 | **116/116** |
| Authentication and roles (17) | 17/17 | 17/17 | 17/17 | 17/17 | **68/68** |
| Workspace isolation and roles (12) | 12/12 | 12/12 | 12/12 | 12/12 | **48/48** |
| Extended, including axe-core accessibility under the strict CSP (26) | 26/26 | — | — | — | **26/26** |
| **Browser total** | | | | | **562 executed · 562 passed · 0 failed · 0 blocked** |
| Smoke test (`deploy/smoke_test.py`) | | | | | **8 passed · 0 failed · 1 skipped** (SMOKE-08 HTTP→HTTPS redirect exists only on the real hosts) |
| Load, production mode through HTTPS, 1/5/10/20 users × 3 criteria | | | | | **12/12 passed** (P4.3) |

| Other checks | Result |
|---|---|
| Backend pytest, SQLite | **244 passed, 0 failed, 6 skipped** (PostgreSQL-only) |
| Backend pytest, PostgreSQL | **232 passed, 0 failed, 18 skipped** (SQLite-file-only) |
| New production tests (`test_production.py`) | 26 tests, within the totals above: every unsafe setting refused (12 cases), refusal at startup, TLS default, security headers, HSTS and CSP in production, cookie flags, readiness (both engines), bootstrap (3 cases), secret-free startup log |
| Frontend Vitest | **62 passed** (16 files), including the new `apiFetch` and Reports export tests |
| TypeScript / production build | Exit 0 / built; the bundle contains no API host (same-origin) |
| `deploy/check_config.py` | OK: 131 publishable files clean, 6 local secret values searched. A planted fake AWS key and private key were both caught. |
| Pushed Git history (4 commits) | No credentials, no local secrets, no database or env files |
| PostgreSQL TLS | `pg_stat_ssl`: every API connection encrypted (TLSv1.3); `sslmode=require` was added automatically |
| Dependencies | `npm audit` 0 (all and production); `pip-audit` no known vulnerabilities (runtime and dev requirements); `pip check` clean |
| Project database | Never written; SHA-256 `e5c599d1…2955dc7` unchanged |

**Superseded runs (not counted above):**

| Run | Cause | Resolution |
|---|---|---|
| First Edge run on the simulation: page never "network idle" | **Real defect P4-D1** (below) | Fixed; rerun passed |
| Two runs overlapped (a cancelled job kept running) | Test orchestration | All runs stopped; one clean run |
| Edge extended, auth and workspace: axe-core injection blocked by the CSP; page checks called the API cross-origin | Test harness vs strict CSP (the CSP worked as intended) | axe loaded via evaluate; checks go through the same origin; affected suites rerun |
| Edge AUTH-01 counted same-origin page assets as API calls | Test harness (same-origin API) | Now counts only `/api` and `/health`; rerun 17/17 |
| WebKit REP-06: CSV export link produced no download | **P4-D2** (below) | Fixed; WebKit and the other browsers' functional suites rerun 76/76 |
| WebKit WS-12: a stylesheet blocked by the CSP | Injected by WebKit's automation inspector (`web-inspector://bootstrap.js`), not the app | Only inspector-sourced reports filtered; rerun 12/12 |

### P4.3 Performance in production mode

Measured through the HTTPS front (the Vercel-like proxy), with the API in production mode on PostgreSQL over TLS, in one process on this Windows machine. Production on Render runs 2 processes.

| Users | p95 ms: create / execute / list / summary | Req/s | Errors | Writes stored | Result |
|---:|---|---:|---:|---|---|
| 1 | 28 / 41 / 34 / 135 | 38.3 | 0 | 15/15 · 15/15 | Pass |
| 5 | 53 / 55 / 42 / 118 | 104.4 | 0 | 75/75 · 75/75 | Pass |
| 10 | 145 / 121 / 96 / 677 | 69.7 | 0 | 150/150 · 150/150 | Pass |
| 20 | 374 / 322 / 321 / 574 | 77.7 | 0 | 300/300 · 300/300 | **Pass** |

### P4.4 Defects found and fixed in this phase

| ID | Severity | Found by | Defect | Fix and verification |
|---|---|---|---|---|
| P4-D1 | **High (availability)** | First production-simulation run (page never idle) | API responses are now `Cache-Control: no-store`, and browsers keep such a request open until its body is read. The app often ignores bodies, for example the 401 sign-in check and successful saves. Over HTTP/1.1 (6 connections per host) a few such requests could block all later requests. | `apiFetch` reads every body immediately and returns an equivalent response. Unit test: the network body is drained at once and the caller still gets it. All suites pass on the simulation. |
| P4-D2 | Medium (WebKit) | WebKit REP-06 on HTTPS | The Reports "Export CSV" was a plain download link. WebKit on HTTPS produced no download, while blob downloads worked (shown with interception). | The link now fetches through `apiFetch` and saves via a blob, like the other exports; errors show on the page. It is still a link (same name and role). New unit test; functional 76/76 on all four browsers. |
| — | Configuration | Smoke test design | The first smoke check expected sign-out to need CSRF. Sign-out is deliberately exempt (it only ends your own session; `SameSite=Lax` blocks cross-site sends). | The check now tests CSRF on a state-changing endpoint. |
| — | Tooling | Runs | A race starting the simulator; test helpers fixed to the dev URLs. | The launcher waits for the port; `BASE_URL`, `API_URL`, `IGNORE_HTTPS_ERRORS` and `QA_INSECURE_TLS` (local only) added. |

No open product defects.

### P4.5 Security verification summary

- **HTTPS everywhere:** Vercel and Render terminate TLS; HSTS on site and API; `upgrade-insecure-requests`. Database connections use TLS (`sslmode=require`; on Render the database is also unreachable from the internet).
- **Cookies:** `Secure; HttpOnly; SameSite=Lax; Path=/`, first-party through the `/api` rewrite. CSRF token on every state-changing request.
- **CORS:** HTTPS origins only, no wildcard; foreign origins get no access headers (SMOKE-05).
- **Authentication, roles and isolation in production mode:** auth 68/68 and workspace 48/48 across 4 browsers; every backend security and isolation test on both engines.
- **Secrets:**
  - none in Git, `render.yaml` or `vercel.json` (enforced by `check_config.py` in CI);
  - Render injects the database URL; bootstrap and AI keys are dashboard-only;
  - `VITE_*` contains no secrets;
  - logs never include passwords or tokens;
  - local test credentials stay outside the project.
- **Unsafe configuration cannot go live:** production mode refuses to start, so the health check fails and Render keeps the previous version.

### P4.6 Known limitations

- **Not deployed:** real-host checks pending, namely SMOKE-08 (HTTP→HTTPS), the real certificate and CDN behaviour, Render's 2-process mode on Linux, and remote PostgreSQL latency.
- **Costs:** Render `basic-256mb` PostgreSQL and the `starter` web service are paid. Free plans are unsuitable: no database backups, the database deleted after 30 days, and the API sleeping when idle.
- **Origin not locked to Vercel:** the Render API URL is public too. It still requires sessions, CSRF and HTTPS, and returns no data without sign-in. Vercel's secret-header lock was not used because the secret would sit in `vercel.json`. Sign-in rate limiting by IP relies on `X-Forwarded-For`, and the per-account limit (5 failures) still applies.
- **Free Vercel Hobby** is for non-commercial use; use Pro for business use.
- **Code rollback does not roll back the database:** keep migrations backward-compatible (DEPLOYMENT.md §11).
- **Not tested:** real Safari and mobile devices, manual screen readers, a live OpenAI call (not approved), Render point-in-time recovery (needs the paid service).

### P4.8 Repository preparation and plan options (2026-11-30, after review)

| Check | Result |
|---|---|
| **GitHub visibility** | Was public (HTTP 200 without credentials; only the initial commit, which scanned clean). **Now private**: the owner changed it on 2026-11-30, verified by HTTP 404 for the repository page and API without credentials. |
| Files Git would publish | 158 files. `deploy/check_config.py`: OK. No credential patterns, none of the 6 local test secrets, no personal identifiers (owner email, Windows user or absolute paths), and no database, dump, key or certificate files. Env files: only the two `.env.example` files and the public `frontend/.env.production`. |
| Sanitized test tooling included | `qa-evidence/README.md` and the maintained `qa-evidence/scripts`: the browser suites and helper, API, load, seed and snapshot scripts, the regression and simulation runners, and the PostgreSQL helper. They contain synthetic accounts (`@example.test`) only; secrets are read at run time from git-ignored or out-of-project files. |
| Kept local (git-ignored) | Test databases, logs, screenshots, downloads, results, `review-accounts.local.json`, `node_modules`, and one-off investigation scripts. All verified with `git check-ignore`. |
| Line endings | `.gitattributes` keeps shell, Python and YAML files LF for Linux CI and Render. |
| CI and blueprint syntax | `ci.yml` (3 jobs), `dependabot.yml` and `render.yaml` parse. Render: Singapore for both resources, `ipAllowList: []`, three dashboard-only secrets. **GitHub Actions has not run yet**; it runs on the first push. |
| Regression after these changes | Only repository files and docs changed since the final runs in P4.2, so those results stand. |

**Plan options** (USD list prices as of 2026-11-30; details and limitations in DEPLOYMENT.md §3):

| Option | Estimate |
|---|---|
| A. All free | $0. The free database expires after 30 days with no backups, the API sleeps, and Vercel Hobby is non-commercial only. Not suitable for company use. |
| **B. Recommended** | Render Starter API $7 + PostgreSQL basic-256mb ≈ $6 + storage + Vercel Pro $20 per developer seat ≈ **$34/month** |
| C. Team administration on Render | Option B + Render Pro workspace $25 ≈ $59/month |

**Additional limitation:** Vercel's Hobby terms count work by a paid employee as commercial, so company use needs Vercel Pro. A cheaper alternative, the website as a Render static site, is noted in DEPLOYMENT.md §3 but not built or tested.

### P4.7 How to get the website and repository links (after approval)

See DEPLOYMENT.md for the full steps.
1. **GitHub link:** `https://github.com/nagunagu12/qa-smart-ai`. Choose private or public, run `deploy/check_config.py`, commit on a branch, push, open a pull request, wait for CI to pass, then merge.
2. **Render:** New → Blueprint from the repository. Enter the Vercel origin and the bootstrap Admin, then apply (paid). Note the API URL, `https://qa-smart-ai-api.onrender.com` unless Render adds a suffix; if it does, update `vercel.json` and re-run the check.
3. **Vercel:** Add New → Project, Root Directory `frontend`, then Deploy. **The website link is the Vercel production URL** (for example `https://qa-smart-ai.vercel.app`); a custom domain is optional.
4. Sign in with the bootstrap Admin, change the password, remove the bootstrap variables, and run `deploy/smoke_test.py --site <Vercel URL> --api <Render URL>` with a synthetic account.

---

*Sections P3, P2, A and 0–8 below are the previous phases, kept for history.*

## P3. Previous phase — Database Migration and Operations (2026-11-30)

### P3.1 What was built

| Area | Implementation |
|---|---|
| PostgreSQL support | `QA_SMART_AI_DATABASE_URL=postgresql://…` selects PostgreSQL; otherwise SQLite as before. A dialect adapter (`backend/app/pg.py`) gives all nine modules' store code a connection that behaves like SQLite's. It translates placeholders, case-insensitive search and filters, JSON fields, null-safe comparisons and timestamps, and handles generated IDs and error types. Route and business code is unchanged. |
| Isolation on PostgreSQL | Account data lives in schema `public`; each workspace has its own schema (`ws_default`, `ws_<id>_<random>`). Every connection's `search_path` is exactly one schema, so a workspace connection cannot name account tables or another workspace's tables: PostgreSQL reports them as nonexistent. |
| Migrations | Version numbers are shared across engines (v1 authentication, v2 workspaces). On PostgreSQL they apply in one transaction under an advisory lock. Workspace schemas are created on first use. |
| Existing data | `manage db-import-sqlite --source <main file>`. The source is only read: a consistent copy is upgraded and imported in **one transaction**. Every table is verified by row count and an order-independent content fingerprint, and the source's SHA-256 is checked before and after. Sessions are not copied, so users sign in again with their existing passwords. |
| Backup / restore | `manage db-backup` writes a **full** backup, including every workspace, with a manifest of SHA-256 checksums and per-table row counts. SQLite backups are folders of consistent copies; PostgreSQL backups are `pg_dump` archives. `manage db-restore` refuses tampered or corrupt backups, takes a safety backup first, checks row counts afterwards and refuses while the API runs. On PostgreSQL, if loading fails, the previous data is loaded back automatically. This resolves the Phase 2 limitation that backups covered the main file only. |
| Concurrency | A warm connection pool (10–20 per process). When the pool is exhausted, a short-lived extra connection is opened instead of deadlocking. Hot paths no longer hold one connection while taking another. On PostgreSQL, test-case IDs are kept unique by a unique index, so creates are no longer serialised. Report row access is faster. |
| Local test server | Portable PostgreSQL 17.9 (official EDB binaries) under `%LOCALAPPDATA%\qa-smart-ai\postgres`: loopback-only (127.0.0.1:55432), SCRAM authentication, not a Windows service. Its credentials are stored there, outside the project, and never printed. |

### P3.2 Test results (final state)

Browser suites, API checks and load tests ran against the API on **PostgreSQL**, each suite on its own fresh database.

| Suite | Edge | Chrome | Firefox | WebKit | Total |
|---|---|---|---|---|---|
| Functional E2E, all 9 modules (76) | 76/76 | 76/76 | 76/76 | 76/76 | **304/304** |
| Responsive + dark mode (29) | 29/29 | 29/29 | 29/29 | 29/29 | **116/116** |
| Authentication and roles (17) | 17/17 | 17/17 | 17/17 | 17/17 | **68/68** |
| Workspace isolation and roles (12) | 12/12 † | 12/12 | 12/12 | 12/12 | **48/48** |
| Extended (26) | 26/26 | — | — | — | **26/26** |
| API boundary / negative / security (25) | — | — | — | — | **25/25** |
| Restart persistence: data and dashboard identical after API + frontend restart (2) | 2/2 | — | — | — | **2/2** |
| Load matrix on PostgreSQL, 1/5/10/20 users × 3 criteria (12) | — | — | — | — | **12/12** |
| **End-to-end total** | | | | | **601 executed · 601 passed · 0 failed · 0 blocked · 0 skipped** |

† Edge workspace: the first run hit defect P3-D7 (2 passed, 1 failed, 9 blocked). After the fix, the rerun on a fresh database passed 12/12; the superseded run is listed under P3.4.

| Other checks | Result |
|---|---|
| Backend pytest on **SQLite** | **219 passed, 0 failed, 5 skipped** (the 5 need a PostgreSQL server) |
| Backend pytest on **PostgreSQL** | **207 passed, 0 failed, 17 skipped** (the 17 inspect SQLite files directly; each behaviour has a PostgreSQL equivalent) |
| Frontend Vitest | **59 passed** (15 files), including a new regression test for P3-D7 |
| TypeScript / production build | Clean (exit 0) / built |
| Edge gate, 20-user load on the regression database | LOAD-01, -02, -03 all passed |
| SQLite baseline load matrix (same tool, same time; reference only, not counted above) | 7 of 12 passed. SQLite fails at 10 users (LOAD-03) and at 20 users (LOAD-01, -02, -03). |

**What the new backend tests cover (both engines unless noted):**
- SQL dialect translation (7 cases).
- Generated keys returned on insert; rows behave like SQLite rows (duplicate column names, case-insensitive names).
- Unsafe storage names are rejected.
- Full backup → change → restore brings back every workspace exactly, including exports, summaries and settings.
- A tampered backup is refused and nothing changes.
- Restore is refused while the API port is open.
- Ten simultaneous creates of one test-case ID admit exactly one.
- PostgreSQL only:
  - schema isolation (account tables and other workspaces unreachable);
  - SQLite → PostgreSQL import of two workspaces compared through the API, with passwords working and source bytes unchanged;
  - import refused into a non-empty database;
  - 20 concurrent writers lose nothing;
  - migrations are idempotent.

### P3.3 Performance — LOAD-03 resolved on PostgreSQL

The criteria are unchanged: 0 errors, no lost writes, and p95 < 1,000 ms for every request type, with each user signed in as QA Tester. For a fair comparison, each user count ran on SQLite and then on PostgreSQL back to back, using the same synthetic seed, the same corrected tool, one API process and the same background load.

| Users | SQLite p95 ms (create / execute / list / summary) | SQLite req/s | SQLite result | PostgreSQL p95 ms | PostgreSQL req/s | PostgreSQL result |
|---:|---|---:|---|---|---:|---|
| 1 | 20 / 20 / 11 / 86 | 61.5 | Pass | 92 / 74 / 35 / 278 | 24.4 | **Pass** |
| 5 | 169 / 179 / 95 / 657 | 43.9 | Pass | 94 / 69 / 33 / 244 | 102.5 | **Pass** |
| 10 | 541 / 518 / 106 / **1,011** | 41.8 | Fail (LOAD-03) | 153 / 114 / 87 / 393 | 104.7 | **Pass** |
| 20 | **2,273 / 1,799** / 292 / **1,983** | 34.7 | Fail (LOAD-01, -02, -03): 1 create failed with "database is locked" after the 5 s lock timeout | 402 / 390 / 297 / 806 | 62.8 | **Pass**: 0 errors, 300/300 cases and 300/300 executions stored |

- **LOAD-03 (20 concurrent users) is resolved on PostgreSQL.** It passed in this final matrix, in the Edge regression gate, and in two earlier interleaved rounds after the fixes (summary p95 892 and 953 ms).
- **The summary margin is narrow** (806–953 ms against 1,000 ms) on this busy development laptop. More headroom needs more API processes on Linux, or computing report aggregates in SQL.
- **A single user is slower on PostgreSQL** (a network round trip per query instead of a local file). It scales where SQLite stops: about 2.4× the throughput at 5–10 users, and SQLite's single writer lock is gone.
- **Machine load:** absolute numbers are higher than in Phase 2. During this phase other applications (VS Code, Chrome, Copilot, Discord) used substantial CPU, which is why the comparison is interleaved.

**How the 20-user result was reached (all measured, in order):**
1. The first multi-worker runs hung intermittently. Diagnosis: **on Windows, Uvicorn workers sharing one listening socket miss accept wake-ups.** A request sat in the accept queue with every worker idle, and was served the moment another connection arrived (reproduced and confirmed). The Proactor loop is no fix either: only one worker can attach to the socket. Locally the API therefore runs as one process.
2. **The load tool measured its own startup.** Building an HTTP client costs about 1.4 s on this machine, and 20 at once delayed the first timed requests by about 9 s inside the tool. Clients are now built and signed in before timing starts. The workload and criteria are unchanged, and SQLite was re-measured with the corrected tool, as shown above.
3. **The pool started from one connection and grew one at a time**, which left a burst tail of about 1.5 s. It now starts warm.
4. **Test-case creation held its connection while reading the new case back**, which doubled pool demand. It now releases it first: create p95 went from 1,628 to 468 ms.
5. **Row access in the adapter lower-cased every field name.** Summary rows are now read without that overhead.

### P3.4 Defects found and fixed in this phase

| ID | Severity | Found by | Defect | Fix and verification |
|---|---|---|---|---|
| P3-D1 | **High (availability, Windows)** | Stalled E2E runs; diagnosed with `py-spy`, `netstat` and a wake-up test | With `--workers`, Windows Uvicorn misses accept wake-ups, so requests hang until another connection arrives. | Mitigated: one API process locally and on Windows (`engine.sh`, README, architecture §12). Linux multi-process remains available. Not a code defect in the app. |
| P3-D2 | **High (security fidelity)** | PostgreSQL backend test (absolute session expiry) | The adapter's rows returned the *last* column of a duplicated name, where SQLite returns the first. The session absolute-expiry check would have read the user's creation time instead of the session's. | First column now wins; covered by tests. Never reached a running site. |
| P3-D3 | High (availability) | 20-writer concurrency test | Pool deadlock: requests holding one connection waited for a second while the pool was exhausted. | A short-lived extra connection after 0.25 s; 20 writers, 0 errors, nothing lost. |
| P3-D4 | Medium (performance) | Load test | The cold pool grew one connection at a time (burst tail ~1.5 s). | Warm minimum of 10, opened before first use. |
| P3-D5 | Medium (performance) | Load test | Test-case creation held a connection during read-back (create p95 1,628 ms at 20 users). | Connection released first (468 ms); creation is no longer serialised on PostgreSQL (unique index on `upper(test_case_id)`); race test: exactly one of 10 succeeds. |
| P3-D6 | Medium (correctness) | PostgreSQL backend tests | SQLite-only SQL (`IS NOT ?`) and boolean parameters failed on PostgreSQL. | Translated and bound as 0/1; covered by tests. |
| P3-D7 | Low (UX; existed since Phase 2) | Edge WS-01 on PostgreSQL | The Workspaces page cleared the name or email field *after* its refresh finished, wiping text typed in the meantime. | Fields clear as soon as the server confirms. New unit test fails on the old code and passes now. Edge rerun 12/12; Chrome, Firefox and WebKit ran with the fix. |
| P3-D8 | Medium (measurement) | Profiling of the load generator | Client construction inside the timed window inflated first-request latencies, in all phases' 20-user numbers. | Clients are ready before timing; criteria unchanged; SQLite re-measured. |
| — | Tooling | Runs | The restart script ran the import from the wrong folder; Node-side API calls had no deadline; sign-in failures gave no detail. | Fixed; stalls now fail visibly with diagnostics (`logs/request-stalls.log`, sign-in screenshot and state). |
| — | Docs | Review | README's Security/Configuration paragraphs sat under the migrations heading. | Own heading. |

**Remaining defects:** none open in the application. One limitation stays open: **SQLite at 10–20 concurrent users** (latency, and at 20 users one "database is locked" error). This is expected for SQLite's single writer, and **PostgreSQL is the supported answer for shared use.**

### P3.5 Migration, backup and restore verification

| Check | Result |
|---|---|
| Project database → PostgreSQL | A *copy* of `backend/qa_smart_ai.db` was imported into the isolated database `qa_project_import`: the workspace row and test case were verified (count and fingerprint), and "source files unchanged" confirmed. The original's SHA-256 (`e5c599d1…2955dc7`) is unchanged; the original was never opened by the import. |
| Phase 2 review database → PostgreSQL | Imported into `qa_review_phase3` (2 workspaces, 21 tables), with the source's SHA-256 identical before and after. All four review accounts sign in, and their per-workspace roles are exactly as in Phase 2. **This is the database behind the review website now.** |
| PostgreSQL backup → change → restore | Drill on `qa_project_import`: a workspace created after the backup was gone after restore; row counts matched the manifest; a safety archive was written first. |
| Tampered PostgreSQL archive | Refused ("does not match its manifest"); nothing changed. |
| SQLite full backup → change → restore | Covered by backend tests on both engines: every workspace's exports, summaries and settings are identical to backup time. |
| Restore while the API runs | Refused (CLI and test). |
| Migrations | Idempotent on both engines; the PostgreSQL control schema reports v1 and v2. |

### P3.6 Security verification

| Check | Result |
|---|---|
| Authentication, roles, CSRF, sessions on PostgreSQL | Auth E2E 68/68 (4 browsers), and every backend security test on PostgreSQL passed. |
| Workspace isolation on PostgreSQL | Workspace E2E 48/48, every backend isolation test, and database-level schema isolation (a workspace connection cannot reach account tables or other workspaces). |
| SQL injection | Parameters are always bound; schema names come only from validated storage names (strict pattern, injection-style input rejected in tests); API check API-TC-04 passed. |
| Credentials | 750 project and evidence files scanned: **0** review passwords, **0** PostgreSQL passwords, **0** session tokens. The one flagged line is the restart script building a URL at runtime (no literal secret). The PostgreSQL credentials file lives outside the project; backups and dumps are git-ignored; `.env.example` holds placeholders only. |
| Local database server exposure | Listens on 127.0.0.1 only, uses SCRAM-SHA-256, and is not a service. |
| Dependencies | `npm audit` 0 vulnerabilities; `pip-audit` no known vulnerabilities (36 packages, including psycopg 3.3.9 and psycopg-pool 3.3.3); `pip check` clean. |
| Project database | Never written; SHA-256 unchanged. |
| External AI | None configured or called; Mock AI remains the default. |

### P3.7 Known limitations

- **Windows: one API process.** Multi-worker Uvicorn on Windows stalls (P3-D1). On Linux (Render) more processes can be added for headroom.
- **Narrow margin at 20 users:** summary p95 is 806–953 ms. More users need more processes (Linux) or SQL-side report aggregation.
- **Measured on a busy development laptop.** Production performance on Render is unmeasured until Phase 4.
- **SQLite is for local, light use.** It fails the 10- and 20-user criteria; use PostgreSQL for teams.
- **PostgreSQL backups need the client tools** (`pg_dump`/`pg_restore`, set with `QA_SMART_AI_PG_BIN`). On Render, managed PostgreSQL also has its own backups.
- **Import does not copy sessions:** everyone signs in once after moving to PostgreSQL.
- **Local PostgreSQL is a portable server, not a Windows service.** After a reboot, start it (`pg_ctl -D "%LOCALAPPDATA%\qa-smart-ai\postgres\data" start`) before the review API.
- **Session revocation across processes** may take up to 5 seconds (unchanged since Phase 1).
- **Not executed:** a Render or HTTPS deployment; remote PostgreSQL with `sslmode=require`; Linux multi-process load; PostgreSQL versions other than 17.9; real Safari and mobile devices; a live OpenAI call (not approved).

### P3.8 Review environment

- Website **http://127.0.0.1:5183/** · API health **http://127.0.0.1:8120/health** · database: local PostgreSQL `qa_review_phase3` (migrated from the Phase 2 review database).
- **Accounts:** `review.admin@example.test` (Admin); `review.manager@example.test`, `review.tester@example.test` and `review.viewer@example.test` (Members: Manager, QA Tester and Viewer in Default; in "Sample Mobile QA", review.manager is Manager and review.tester is Viewer).
- **Passwords** are only in the git-ignored `qa-evidence/review-accounts.local.json` (reset when the review API was started).

---


## P2. Previous phase — Workspace and Data Isolation (2026-11-30)

### P2.1 What was built

| Area | Implementation |
|---|---|
| Roles | **Two levels.** Account: **Admin** (all workspaces, acting as Manager; Users page; creates workspaces) or **Member**. Workspace: **Manager** (QA work, that workspace's settings and members), **QA Tester** (QA work and AI drafts), **Viewer** (read, report, export). A Member may hold a different role in each workspace. |
| Workspaces | Create, rename, archive and restore (Admins only). Names are unique. The Default workspace cannot be archived, and workspaces are never deleted. Page: **Workspaces**; CLI: `manage create-workspace`. |
| Membership | Add by email, change role, remove (Admins, or that workspace's Managers). Every workspace keeps at least one Manager. Changes apply on the member's next request. Workspace and membership changes are audited in `auth_events`. |
| Isolation | **One database file per workspace.** The Default workspace keeps the existing main file; new workspaces use `workspaces/ws-<id>-<random>.sqlite3`. QA tables carry no workspace column, so no query can forget a filter. The file is chosen per request from the session's workspace; middleware makes any request that reaches the data layer unbound fail (fail closed). |
| Unauthorized access | The workspace always comes from the server-side session, never from the request. A workspace you cannot access is not listed, and every request naming it answers **404**, the same as a nonexistent one. Write and manage actions are checked against the **effective role in the selected workspace**. |
| Selection | Stored on the session (`sessions.workspace_id`) and remembered for the next sign-in. Header **Workspace** switcher (two or more workspaces); a "No workspace access yet" page for accounts without one. The app remounts on switch, so nothing from the previous workspace stays on screen. |
| Migrations | Versioned (`schema_migrations`). v1 is the Phase 1 authentication schema; v2 adds workspaces, maps roles and creates the Default workspace. **Automatic backup before migrating** (SQLite backup API, `backups/<name>.before-vN-<time>`); one transaction per step with a foreign-key check. `manage migrate`, `db-status`, `db-backup` and `db-restore`; restore verifies integrity, keeps a safety copy and refuses while the API is running. |
| Existing data | Phase 1 roles map as Admin → Admin, QA Tester → Member + QA Tester in Default, Viewer → Member + Viewer in Default. All existing QA records become the Default workspace unchanged. Old sessions end once; users sign in again. |

### P2.2 Test results (final state)

All browser suites ran on their own fresh synthetic database.

| Suite | Edge | Chrome | Firefox | WebKit | Total |
|---|---|---|---|---|---|
| **Workspace isolation and roles E2E (12) — new** | 12/12 | 12/12 | 12/12 | 12/12 | **48/48** |
| Authentication and roles E2E (17, updated for the new roles) | 17/17 | 17/17 | 17/17 | 17/17 | **68/68** |
| Functional E2E, all 9 modules signed in (76) | 76/76 | 76/76 | 76/76 | 76/76 | **304/304** |
| Responsive + dark mode (29) | 29/29 | 29/29 | 29/29 | 29/29 | **116/116** |
| Extended: Copy, Regenerate, pagination, print/PDF, edits, accessibility (26) | 26/26 | — | — | — | **26/26** |
| API boundary / negative / security (25) | — | — | — | — | **25/25** |
| Restart persistence: data and accounts identical after API + frontend restart (2) | 2/2 | — | — | — | **2/2** |
| Load matrix, 1/5/10/20 users × 3 criteria (12) | — | — | — | — | **11/12** |
| **End-to-end total** | | | | | **601 executed · 600 passed · 1 failed · 0 blocked** |
| Backend pytest | **205 passed**: 146 existing, 36 authentication, 23 workspace/migration | | | | |
| Frontend Vitest | **58 passed** (15 files), including the Workspaces page, switcher and no-workspace screen | | | | |
| Migration drill on a copy of the project database | Migrated; QA records unchanged; backup equals the original; rollback restored it exactly; restore blocked while the API ran | | | | |
| TypeScript / build / `npm audit` / `pip-audit` (33 packages) / `pip check` | Clean / built / 0 vulnerabilities / no known vulnerabilities / no broken requirements | | | | |

**Runs that were superseded (shown for transparency, not counted above):**

| Run | Result | Cause | Action |
|---|---|---|---|
| Edge workspace, first run | 4 passed, 1 failed, 7 blocked | Test read the members table before it refreshed (the notice appears first). | Test waits for the new row; then 12/12. Product unchanged. |
| Edge authentication and workspace, cross-browser run | 16/17 and 2/12 | The computer slept for about 2.5 days in the middle of the run (log times Nov 27 21:36 → Nov 30 11:19); timeouts on resume. | Both rerun on fresh databases: 17/17 and 12/12. |
| Chrome workspace, cross-browser run | 11/12 (WS-04 dashboard showed 3 cases instead of 1) | **Real defect P2-D4** (below). | Fixed; Chrome rerun 12/12. Firefox and WebKit ran after the fix (12/12 each). |

**Timing note:** the Edge functional, extended, API, persistence and load-gate runs, and the Chrome functional, layout and authentication runs, finished before fixes P2-D3 and P2-D4. Those fixes change only the pre-migration backup and how a *new* workspace's file is named, which those suites do not exercise. All 205 backend tests and every counted workspace E2E run were executed after both fixes.

**What the 12 workspace E2E checks cover (each browser):**
- An Admin creates two workspaces and assigns different roles per workspace through the UI.
- Records created in one workspace are invisible in the other after switching from the header.
- Dashboard, Reports and CSV export show only the selected workspace.
- The same account is QA Tester in Default and Viewer elsewhere: the UI hides writes, and the server returns 403 when the UI is bypassed.
- A Member cannot see or select another workspace; every other workspace ID answers 404.
- A Default Viewer can write where they are QA Tester.
- A Manager manages their own workspace's members but cannot create workspaces (403), open Users, or manage another workspace.
- Removing a member moves their live session back to a workspace they can open.
- An archived workspace disappears from the switcher and keeps its records.
- axe-core shows no serious or critical issues on the Workspaces page and switcher.
- No unexpected console or HTTP errors.

**What the 23 backend workspace tests cover:**
- Phase 1 → v2 migration: backup taken, role mapping correct, QA records unchanged, old sessions ended.
- The backup is the database exactly as it was (pre-auth and Phase 1 databases).
- Migrations are idempotent with no needless backup.
- Restore rolls back and keeps a safety copy; a corrupt backup is refused with nothing changed.
- CLI backup, status and restore.
- Isolation of every module: list, get, update, archive, status transitions, executions, retests, voice analyses, exports and reports. All foreign IDs answer 404, and nothing changes.
- The same test-case ID and different settings coexist in two workspaces.
- A workspace's data lives in its own file and leaves the main file alone.
- A new workspace never opens a leftover file of an earlier one (P2-D4).
- Non-members get 404 without enumeration; an account with no workspace gets 403.
- Roles apply per workspace.
- Manager limits; QA Testers and Viewers cannot manage members; the last-Manager guard.
- Removal takes effect immediately; archived workspaces cannot be selected and Default cannot be archived.
- Unique names; CSRF is required to switch; Admins create a user directly into a workspace.
- Unbound data access fails closed.

### P2.3 Performance — 1, 5, 10, 20 concurrent users (with workspaces)

Same synthetic seed and unchanged criteria (0 errors, no lost writes, p95 < 1,000 ms for every request type). Each user signs in as QA Tester. Every request is authenticated, CSRF-checked and bound to a workspace. Each seed copy was also migrated (with a backup) at start-up.

| Users | p95 ms: create / execute / list / summary | Req/s | Errors | Writes stored (cases / executions) | Result | Phase 1 p95 (same order) |
|---:|---|---:|---:|---|---|---|
| 1 | 22 / 16 / 10 / 40 | 35.0 | 0 | 15/15 · 15/15 | **Pass** | 53 / 65 / 9 / 49 |
| 5 | 154 / 74 / 87 / 391 | 46.9 | 0 | 75/75 · 75/75 | **Pass** | 186 / 152 / 66 / 446 |
| 10 | 435 / 226 / 131 / 910 | 39.0 | 0 | 150/150 · 150/150 | **Pass** | 517 / 384 / 115 / 992 |
| 20 | 1,974 / 660 / 220 / 1,570 | 37.2 | 0 | 300/300 · 300/300 | **Fail (LOAD-03)** | 2,231 / 1,926 / 270 / 1,690 |

- Workspace binding added no measurable overhead; most figures are slightly better than Phase 1.
- At 20 users there are still no errors and no lost writes (LOAD-01 and LOAD-02 pass), but create and summary p95 exceed 1 second. The cause is unchanged: SQLite writer locking in a single API process.
- The Edge load gate in the final run gave the same outcome at 20 users.
- **The 20-user requirement is still not met.** It is planned for Phase 3 (PostgreSQL and multiple workers).

### P2.4 Defects found and fixed in this phase

| ID | Severity | Found by | Defect | Fix and verification |
|---|---|---|---|---|
| **P2-D4** | **High (security: cross-workspace disclosure)** | Chrome WS-04 (dashboard showed 3 cases in a workspace holding 1) | Workspace data files were named only by ID (`ws-2.sqlite3`). If a workspace ID is issued again (after restoring an older control-database backup, or with several control databases in one folder), the new workspace opened the earlier workspace's file and showed its records. | Files are now `ws-<id>-<16 random hex>.sqlite3`, and an existing file is never reused. Regression test reproduces the ID-reuse scenario; it fails on the old code and passes now. Chrome rerun 12/12; Edge, Firefox and WebKit 12/12. Old synthetic test files were left in place, not deleted. |
| P2-D3 | Medium (rollback fidelity) | Migration drill on a project-database copy | The "before" backup was taken after the migration had already created its tracking table (and, on Phase 1 databases, recorded v1). Data was unharmed, but the backup was not the untouched original. | Pending versions are now read without writing; the backup is taken first. New test: the backup's schema and rows equal the original for pre-auth and Phase 1 databases. Drill repeated: backup equals original; rollback exact. |
| P2-D2 | Medium (UI) | Frontend unit test | The Workspaces page remembered the workspace it first showed, so after switching it could manage the wrong workspace's members. | Derived on every render; covered by tests. |
| P2-D1 | Medium (migration) | Backend test during development | The v1 migration used `executescript`, which commits implicitly, so a failing migration could leave a partial schema. | Statements run one by one inside the transaction. |
| — | Test tooling | Edge WS-02 | Members table counted before it refreshed. | Test waits for the new row. |
| — | Test tooling | Script syntax | An apostrophe broke a string in the updated auth E2E script. | Fixed before any run. |

No open product defects remain from this phase apart from the existing LOAD-03.

### P2.5 Security verification

| Check | Result |
|---|---|
| Cross-workspace read, update, archive, transition, execute, export and report by ID, search and filter (all nine modules) | **Blocked**: foreign IDs answer 404; lists, dashboards, reports and CSV contain only the selected workspace; nothing in the other workspace changed (backend and 4 browsers). |
| Selecting or probing a workspace you do not belong to | **404** for every ID; not listed; no enumeration. |
| Client-supplied workspace | Not accepted: the workspace is taken only from the server-side session. Switching needs a valid session and CSRF token (403 without it). |
| Role enforcement per workspace | UI hides actions, and the server independently returns 403: Viewer writes, Manager creating workspaces, QA Tester/Viewer managing members, Manager opening Users. |
| Membership removal / archiving | Applies on the next request; the session falls back to an accessible workspace. |
| Account without a workspace | 403 on QA endpoints; UI shows "No workspace access yet". |
| Fail-closed binding | A route reaching the data layer without a workspace raises an error instead of using the Default data. |
| Workspace file reuse | Fixed (P2-D4); verified by regression test and 4 browsers. |
| Credentials | No review password or session-token value in any of 562 project/evidence files; review passwords only in the git-ignored `qa-evidence/review-accounts.local.json`. No credentials in documents or this report. |
| Dependencies | `npm audit` 0, `pip-audit` no known vulnerabilities (33 packages), `pip check` clean. |
| Project database | `backend/qa_smart_ai.db` never written: SHA-256 `e5c599d1…2955dc7` unchanged. |
| External AI | None configured or called; Mock AI remains the default. |

### P2.6 Known limitations

- **Admins see every workspace.** This is by design (account Admin = Manager everywhere). Give the Admin role sparingly.
- **One selected workspace per session.** All tabs in a browser session switch together, so two workspaces side by side need two browsers or profiles.
- **No workspace deletion** (archive only). Moving records between workspaces is not supported.
- **Backups cover the main file.** `db-backup` and automatic migration backups copy the main (control + Default) database. Workspace files in `workspaces/` must be backed up with it (README).
- **Rollback** means restoring a backup and running the code version that matches it. Restore refuses while the API is listening.
- **Session cache:** with several API processes, a removed member or revoked session may still be accepted for up to 5 seconds by another process (unchanged from Phase 1).
- **Production database:** on PostgreSQL (Phase 3) the per-workspace file becomes a schema per workspace (or a `workspace_id` column with row-level security). Not yet built.
- **20 concurrent users not met** (LOAD-03, P2.3).
- **Not executed:** real Safari and physical mobile devices, a real HTTPS deployment, manual screen-reader testing, multi-process API runs, and a live OpenAI call (not approved).

### P2.7 Review environment and demo accounts

- Website: **http://127.0.0.1:5183/** · API health: **http://127.0.0.1:8120/health** (loopback only).
- Database: fresh synthetic `qa-evidence/databases/qa-review-phase2.sqlite3`, never the project database.
- Accounts: four synthetic review accounts. `review.admin@example.test` is an Admin. `review.manager@example.test`, `review.tester@example.test` and `review.viewer@example.test` are Members who are Manager, QA Tester and Viewer in the Default workspace.
- A second workspace, **Sample Mobile QA**, has `review.manager` as Manager and `review.tester` as Viewer, so the switcher and per-workspace roles can be tried directly.
- Passwords are **not** in this report; they are only in the git-ignored `qa-evidence/review-accounts.local.json`.
- To use your own account instead, create one with a hidden password prompt (commands in README → *Accounts, roles and sign-in* and *Workspaces*). Point `QA_SMART_AI_DATABASE_PATH` at the database you want.

---


## A. Previous phase — Authentication and User Management (2026-11-27)

### A.1 What was built

| Area | Implementation |
|---|---|
| Accounts | Admin-controlled registration: no public sign-up and no default account. The first Admin is created with `python -m backend.app.manage create-user` (hidden password prompt). Admins add users on the new **Users** page with a temporary password; the user must change it at first sign-in. |
| Roles | **Admin** (everything, plus users and settings) · **QA Tester** (all QA work and AI drafts; settings read-only) · **Viewer** (read, filter, report, export). |
| Passwords | Argon2id (`argon2-cffi` 25.1.0); 12–128 characters, no email name, not overly repetitive; generic sign-in errors; equal effort for unknown emails. |
| Sessions | Server-side; random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` by configuration), only its SHA-256 stored. 2 h idle / 12 h absolute expiry. Revoked on sign-out, password change, admin reset, role change and deactivation. Validated sessions are cached in memory for 5 seconds (see A.6). |
| CSRF | Per-session synchronizer token required in `X-CSRF-Token` on every POST/PUT/PATCH/DELETE. |
| Brute force | 5 failures per email or 20 per IP within 15 minutes → HTTP 429. |
| Enforcement | Central FastAPI dependencies: every endpoint except `/health`, sign-in and sign-out requires a session; QA writes and AI need Admin or QA Tester; settings writes and `/api/v1/users` need Admin; at least one active Admin must remain. |
| Audit | `auth_events` records sign-in success and failure, lockouts, sign-out, password changes and resets, and user changes; never passwords or tokens. |
| Frontend | Sign-in page, forced password change, account menu (name, role, change password, sign out), Admin-only Users page, role-aware navigation and actions. No auth data in browser storage. |
| Configuration | `QA_SMART_AI_COOKIE_SECURE`, `…_COOKIE_SAMESITE`, `…_SESSION_IDLE_MINUTES`, `…_SESSION_MAX_HOURS`, `…_API_DOCS` (disable docs on internet-facing hosts); `VITE_API_BASE_URL=` (empty) for the recommended Vercel `/api` rewrite to Render. |
| Existing data | Only new tables (`users`, `sessions`, `login_attempts`, `auth_events`). A copy of the project database kept its records byte-for-byte; the original was never written (SHA-256 unchanged). |

### A.2 Test results (final state)

| Suite | Edge | Chrome | Firefox | WebKit | Total |
|---|---|---|---|---|---|
| Authentication and roles E2E (17) | 17/17 | 17/17 | 17/17 | 17/17 | **68/68** |
| Functional E2E, all 9 modules signed in (76) | 76/76 | 76/76 | 76/76 | 76/76 | **304/304** |
| Responsive + dark mode (29) | 29/29 | 29/29 | 29/29 | 29/29 | **116/116** |
| Extended: Copy, Regenerate, pagination, print/PDF, edits, accessibility (26) | 26/26 | — | — | — | **26/26** |
| API boundary / negative / security (25) | — | — | — | — | **25/25** |
| Restart persistence: same accounts and passwords work after API + frontend restart (2) | 2/2 | — | — | — | **2/2** |
| Load matrix, 1/5/10/20 users (12) | — | — | — | — | **11/12** |
| **End-to-end total** | | | | | **553 executed · 552 passed · 1 failed · 0 blocked** |
| Backend pytest | 181 passed (146 existing + 35 security) | | | | |
| Frontend Vitest | 52 passed (43 existing + 9 sign-in, role and Users tests) | | | | |
| Build / `npm audit` / `pip-audit` / `pip check` | Passed / 0 / no known vulnerabilities / clean | | | | |

**Timing note:** the Chrome, Firefox and WebKit suites, the API checks and the persistence check ran before the 5-second session cache was added (A.3). After that change, Edge was re-verified (functional 76/76 three times, extended 26/26 twice, authentication 17/17), along with all 181 backend tests and the load matrix. The cache is backend-only and browser-independent.

**What the 17 authentication E2E checks cover:**
- No data is loaded before sign-in, and there is no public sign-up.
- Errors are generic for wrong passwords and unknown emails.
- The cookie is HttpOnly and SameSite=Lax, and invisible to scripts and web storage.
- Sessions survive a reload; after sign-out, the old cookie is rejected.
- The Viewer UI is read-only, and the server returns 403 when a Viewer's write or AI request bypasses the UI.
- Viewers can still export CSV.
- QA Testers can create and execute but have read-only Settings and no Users page.
- An Admin can add a user with a one-time temporary password, and the forced password change rejects a weak choice.
- Deactivation ends a live session; a password reset invalidates the old password.
- Brute-force lockout works.
- Other websites cannot read the API with a user's session.
- The sign-in and Users pages have no serious accessibility violations.

**What the 35 backend security tests cover:**
- Every one of the 50 API operations returns 401 without a session, except the three public ones.
- Cookie flags, and that `SameSite=None` without `Secure` is refused.
- Generic errors, inactive accounts, rate limiting and fresh tokens on every sign-in.
- Hashed-only storage of passwords and tokens.
- CSRF required and forged tokens rejected.
- Sign-out, idle and absolute expiry, forced password change and the password policy.
- Password change signs out other devices.
- A full role × endpoint matrix for all three roles.
- User creation, duplicates and weak temporary passwords.
- Revocation on role change, deactivation and reset; the last-Admin guard.
- An audit log free of secrets.
- Preservation of existing records, credentialed CORS only for configured origins, and the CLI bootstrap (password never printed).
- Disabling API docs.
- Session-cache behaviour (A.6).

### A.3 Performance with authentication — 1, 5, 10, 20 concurrent users

Same synthetic seed and unchanged criteria as before (0 errors, no lost writes, p95 < 1,000 ms for every request type). Each user signs in once as QA Tester; every request is authenticated and CSRF-checked.

| Users | p95 ms: create / execute / list / summary | Req/s | Errors | Writes stored | Result | Previous phase (no auth) |
|---:|---|---:|---:|---|---|---|
| 1 | 53 / 65 / 9 / 49 | 30.1 | 0 | 15/15 | **Pass** | Pass |
| 5 | 186 / 152 / 66 / 446 | 36.9 | 0 | 75/75 | **Pass** | Pass |
| 10 | 517 / 384 / 115 / 992 | 33.8 | 0 | 150/150 | **Pass** (summary 8 ms under target) | Pass |
| 20 | 2,231 / 1,926 / 270 / 1,690 | 30.3 | 0 | 300/300 | **Fail (LOAD-03)** | Fail |

**How we got here:**
- The first load run with authentication **regressed the 10-user level** (summary p95 1,159 ms). The cause was an extra database read on every request to validate the session; in SQLite's default journal mode, more read transactions make writers wait longer.
- Adding a 5-second in-memory session cache (A.6) restored 10 users to a pass.
- 20 users still fails for the reasons established in the performance phase: SQLite writer locking and a single Python process.
- Your production target of PostgreSQL plus multiple workers is the planned fix (implementation-plan Phase 3). **The 20-user requirement is therefore not met yet.**

### A.4 Issues found and resolved during this phase

| Issue | Type | Resolution |
|---|---|---|
| Account-menu button's accessible name did not contain its visible initials (WCAG 2.5.3) | Product (accessibility) | Name now starts with the initials; axe clean. |
| 10-user load regression from per-request session lookups | Product (performance) | 5-second session cache; 10 users passes again. Covered by tests. |
| API docs (`/docs`, `/openapi.json`) public on an internet-facing host | Product (hardening) | `QA_SMART_AI_API_DOCS=false` disables them; tested. |
| `VITE_API_BASE_URL=""` would silently fall back to port 8000, breaking the planned Vercel rewrite | Product (configuration) | Empty now means same origin. |
| Frontend unit tests timing out under full parallelism (five heavier App tests added) | Test tooling | `maxWorkers: 4`; stable and faster. |
| Load test crashed in the first gate run (re-entered an already-open HTTP client) | Test tooling | Fixed; the full matrix then ran. |
| WebKit dark-mode setup raced the app's own theme write; AUTH-03 failure blocked AUTH-05 | Test tooling | Theme switched through the UI button; cookie captured first. Re-run on WebKit only: 29/29, 17/17. |
| Evidence screenshot captured a one-time temporary password (synthetic account) | Evidence hygiene | Screenshot deleted; the suite now reloads before capture; scan confirms no passwords in evidence. |
| API logs overwritten on each restart | Test tooling | One log per run/database. |

### A.5 Open item — intermittent request stall (not reproduced)

- **What happened:** one Edge functional run, the first after the session-cache change, saw pages stuck "Loading…" from EX-08 onward (57 passed, 7 failed, 12 blocked).
- **What followed:** three subsequent fresh-database runs passed completely (76/76 ×3, extended 26/26 ×2) with zero API errors. A targeted test of the session-refresh path under parallel requests also passed.
- **Missing evidence:** that run's API log had been overwritten by the next restart. The tooling is now fixed so this can't happen again.
- **Status:** cause unknown, **left open**, and it should be watched in the next phase.

### A.6 Security notes and known limitations

- **Session cache trade-off:** within one API process, revocation is immediate. With several API processes (production), another process may accept a revoked session for **up to 5 seconds**. This is tested and documented.
- **SameSite on WebKit:** the server sends `SameSite=Lax` to every browser (verified). Playwright's Windows WebKit build does not record the attribute, so stored SameSite was verified on Chromium and Firefox only. **Real Safari (macOS/iOS) was not tested.**
- **Not yet deployed or HTTPS:** cookies are `Secure` only once `QA_SMART_AI_COOKIE_SECURE=true` on HTTPS. Use the recommended Vercel `/api` rewrite so cookies stay first-party.
- **Rate limiting** counts by client IP. Behind Render's proxy, run uvicorn with proxy headers (`--proxy-headers --forwarded-allow-ips`) so the real client IP is used.
- **No self-service password reset by email** (Admins reset passwords), **no MFA/SSO**, and **one shared workspace** (Phase 2 adds isolation).
- **SQLite still in use:** 20 concurrent users not yet met (A.3).
- **Review accounts:** the local review accounts' passwords live only in `qa-evidence/review-accounts.local.json` (git-ignored). Never use them outside local testing.
- **Not executed:**
  - A live OpenAI call (not approved).
  - Real Safari and physical mobile devices.
  - Testing a real HTTPS deployment.
  - Manual screen-reader testing.
  - Multi-process (multi-worker) authentication behaviour beyond the cache tests.

---

*Sections 0–8 below are the previous phases, kept for history.*

## 0. Previous phase — performance optimisation and stabilisation (2026-11-27)

### 0.1 LOAD-03 investigation

Profiling showed the reports summary spent most of its time on overhead, not report logic:

| Cause (measured) | Cost before | Fix |
|---|---|---|
| The summary re-ran "create/migrate tables" through **four extra database connections on every request** | ~46 ms per summary | Run that setup once per database file per process; it re-runs automatically if the file is replaced (tested) |
| Opening an existing SQLite file costs **~7 ms** on this machine, and requests opened 2–6 connections each | ~7 ms per connection | Reuse connections per worker thread inside `get_connection()`. `close()` keeps its contract (uncommitted work is rolled back); threads never share a connection |
| Settings reads used `with get_connection()` without closing, so they always opened a new connection (~10 ms on every settings-dependent request) | ~10 ms | `connection_scope()` commits or rolls back, then closes, so the connection is reused |
| Latest-status query used two correlated subqueries per test case | ~26 ms at 630 cases | One window-function pass (`ROW_NUMBER`, `COUNT OVER`) |
| Every execution snapshot's JSON was parsed in Python for three fields | ~9 ms | `json_extract` in SQL with the same fallbacks |
| One retest query per bug (N+1) | grows with bugs | One query, grouped in Python |

**Correctness safeguards (nothing weakened):**
- The optimised Reports output was compared field by field with the original code's live API output across 7 filter combinations with full details on 628 test cases: **identical in every case**. Done once after the first changes and again after the query rewrite.
- `compare_latest_query.py` proves the new latest-status query returns the same rows as the old one, including executions that share a timestamp.
- An index on (test case, executed_at) was tested and **rejected**: no gain, so no schema change.

### 0.2 Concurrency retest — original acceptance criteria, unchanged

Criteria per level: LOAD-01 no errors · LOAD-02 no lost or duplicated writes · LOAD-03 p95 < 1,000 ms for **every** request type. Each level ran on a fresh copy of the same synthetic seed (332 test cases, 331 executions, 28 bugs, 26 voice analyses), 15 iterations per user.

| Users | Baseline (before) p95 ms: create / execute / list / summary | Result | **Final** p95 ms: create / execute / list / summary | Result | Throughput before → final |
|---:|---|---|---|---|---|
| 1 | 100 / 49 / 27 / 414 | Pass | **40 / 14 / 7 / 45** | **Pass** | 12.7 → **35.4** req/s |
| 5 | 196 / 212 / 102 / 658 | Pass | **158 / 86 / 41 / 444** | **Pass** | 24.0 → **43.1** req/s |
| 10 | 377 / 279 / 157 / **1,189** | **Fail** | **464 / 280 / 138 / 768** | **Pass** | 25.6 → **43.1** req/s |
| 20 | **2,035 / 1,557** / 267 / **1,746** | **Fail** | **1,935** / 717 / 262 / **1,598** | **Fail** | 23.9 → **37.4** req/s |

All levels had **0 errors and every write stored**. Result: **1, 5 and 10 concurrent users now meet the original criteria** (10 users previously failed); **20 users still fails LOAD-03**. Single-user summary p95 improved about 9× (414 → 45 ms).

**Why 20 users still fails:** in SQLite's default rollback-journal mode, writers wait for readers (create p95 about 1.9 s), and the summary is CPU work inside one Python process (p95 about 1.6 s). Neither can be removed without changing the database mode or the process model, which the plan covers.

**Opt-in experiments (informational, defaults unchanged)** at 20 users:

| Configuration | p95 ms: create / execute / list / summary | Req/s | Outcome |
|---|---|---|---|
| WAL journal mode (measured before the settings-connection fix) | 103 / 65 / 77 / 3,077 | 27.4 | Writes fixed; summary worse (WAL grew to 8.8 MB from checkpoint starvation) |
| 4 API worker processes | 2,008 / 563 / 199 / 803 | 53.0 | Summary fixed; writes still lock-bound |
| WAL + 4 workers | 127 / 71 / 21 / 1,056 | 66.0 | Closest: only summary over target by 56 ms |
| WAL + 8 workers | 187 / 80 / 14 / 562 | 33.9 | Latency passes, but **3 requests timed out (LOAD-01 fail)**; multi-process instability on Windows needs investigation |

WAL is available as an opt-in (`QA_SMART_AI_SQLITE_JOURNAL_MODE=WAL`) and `.gitignore` now excludes `-wal`/`-shm` sidecar files. Neither WAL nor multiple workers is enabled by default; adopting either is part of `implementation-plan.md` (Phase 3) for your decision.

### 0.3 Regression after the performance changes (fresh synthetic database, Edge)

| Suite | Result |
|---|---|
| Functional E2E, all 9 modules | **76/76** |
| Extended (Copy, Regenerate, pagination, print/PDF, edits, favicon, accessibility) | **26/26** |
| API boundary / negative / security | **25/25** |
| Restart persistence (API and frontend restarted; data and dashboard identical) | **2/2** |
| Load at 20 users (default configuration) | **2/3** (LOAD-03 fail; 53.7 req/s, 0 errors, 300/300 writes) |
| Backend pytest | **146 passed** (8 new: connection reuse ×6, summary connection count, database-replacement recovery) |
| Frontend Vitest (`npm test`) | **43 passed** |
| Production build | Passed |
| `pip-audit` / `npm audit` / `pip check` | No known vulnerabilities / 0 vulnerabilities / no broken requirements |
| API error log | 0 "database is locked", 0 tracebacks |

**This phase in total (formal checks):** 144 executed. 142 passed, 2 failed (both LOAD-03 at 20 users: the acceptance matrix and the regression load run), 0 blocked. The 69 experiment and before-measurement checks above are evidence, not counted. **Not re-run this phase:** Chrome, Firefox and WebKit suites and the responsive/dark-mode suite. The frontend did not change and the backend changes are browser-independent; the previous phase's results on all four engines stand.

### 0.4 Evidence moved to a permanent folder

All scripts, results, logs, screenshots, exports and synthetic databases are in **`qa-evidence/`** in the project (see `qa-evidence/README.md`). Scripts use paths relative to that folder; the load matrix, regression and evidence above were produced from there. The folder is already git-ignored, so it can't be committed by accident. The Firefox/WebKit browser builds (about 530 MB) are not copied; the README has the one-line install command.

### 0.5 Production-readiness plan

Authentication, workspace isolation, database migration, HTTPS and real AI integration are planned in **`implementation-plan.md`**, with the decisions needed from you first. **None of it is implemented.**

---

*Sections 1–8 below are the previous phase (defect fixing and cross-browser regression), kept for history.*

## 1. Summary

| Measure | Result |
|---|---|
| End-to-end test cases executed | **476** |
| Passed | **475** |
| Failed | **1** (LOAD-03, a performance target under 20 concurrent clients; see §5) |
| Blocked | **0** |
| Not executed | **6** areas (see §6) |
| Backend automated tests (pytest) | **138 passed** |
| Frontend automated tests (Vitest, via `npm test`) | **43 passed** (stable across repeated full runs) |
| TypeScript check + production build | Passed. JS 828 kB (217 kB gzip), CSS 54 kB; non-blocking bundle-size advisory |
| Python vulnerability scan (`pip-audit`, all 29 installed packages) | **No known vulnerabilities** |
| npm audit (all / production only) | **0 vulnerabilities** |
| `pip check` | No broken requirements |
| Secret scan (source, CSV/PDF exports) | Clean. The only match is a deliberate fake fixture value in a backend test |
| Defects addressed in this phase | 8: D-06 to D-13 (2 High, 2 Medium, 4 Low); **all 8 fixed and re-verified** |

## 2. Results by suite

| Suite | Edge | Chrome | Firefox | WebKit | Total |
|---|---|---|---|---|---|
| Functional E2E (all 9 modules, 76 cases) | 76/76 | 76/76 | 76/76 | 76/76 | **304/304** |
| Responsive 375/768 px + dark mode (29 cases) | 29/29 | 29/29 | 29/29 | 29/29 | **116/116** |
| Extended: Copy, Regenerate, pagination, print/PDF, edits, favicon, accessibility (26) | 26/26 | — | — | — | **26/26** |
| API boundary / negative / security (25) | — | — | — | — | **25/25** |
| Load and concurrency (3) | — | — | — | — | **2/3** |
| Restart persistence: API **and** frontend restarted (2) | 2/2 | — | — | — | **2/2** |
| **Total** | | | | | **475/476** |

Edge ran last, as the final regression gate, after every fix (76/76 on a fresh database). Chrome, Firefox and WebKit ran on the same frontend before the last two backend fixes (D-11) and one chart-labelling change (D-10). Those changes are browser-independent and were re-verified on Edge and by the automated suites.

## 3. Results by module

| # | Module | Total | Pass | Fail | Blocked |
|---|---|---:|---:|---:|---:|
| 1 | Dashboard | 41 | 41 | 0 | 0 |
| 2 | AI Test Case Generator | 47 | 47 | 0 | 0 |
| 3 | AI Bug Report Generator | 31 | 31 | 0 | 0 |
| 4 | Test Cases | 59 | 59 | 0 | 0 |
| 5 | Test Execution | 59 | 59 | 0 | 0 |
| 6 | Bug Tracker | 81 | 81 | 0 | 0 |
| 7 | Voice Agent Analyzer | 51 | 51 | 0 | 0 |
| 8 | Reports | 49 | 49 | 0 | 0 |
| 9 | Settings | 38 | 38 | 0 | 0 |
| — | Cross-module (navigation, CORS, XSS, favicon, contrast, persistence, load) | 20 | 19 | 1 | 0 |
| | **Total** | **476** | **475** | **1** | **0** |

Counts include every engine: each functional and layout case is counted once per browser. The single failure is LOAD-03 (cross-module).

**Newly executed in this phase** (all passed): Copy test cases / Copy bug report / Copy analysis (clipboard verified); Regenerate for both generators; pagination on Test Cases, execution history, the execution case list, Bug Tracker and saved analyses (10 + 2 or 10 + 1, with Next disabled on the last page); editing bugs from the list and from the detail dialog (status and history unchanged; empty title rejected); editing a saved, verified voice analysis (changes persist and verification resets to Unverified); print layout (navigation, header, buttons and filters hidden; content shown); Save as PDF (multi-page A4, 8–10 pages); cross-browser on four engines; and an automated WCAG 2.1 A/AA scan (axe-core) on all nine pages.

## 4. Defects

### Carried over from the previous report

| ID | Severity | Details | Root cause | Impact | Resolution |
|---|---|---|---|---|---|
| D-06 | Low | Every page load logged a 404 for `/favicon.ico`. | `index.html` had no icon link and the project had no icon asset. | Console noise on every page; no tab icon. | **Fixed.** `frontend/public/favicon.svg` reproduces the existing sidebar logo (same indigo square and flask icon) and is linked from `index.html`. Verified: served 200, no 4xx/5xx on any page load, included in the production build. |
| D-07 | Low | The Reports API accepted any text for `test_status`, `bug_status` and `voice_status` and returned an empty report instead of a 422. | These three filters were free-text strings, unlike severity, priority and environment. | Bad links or API calls failed silently; inconsistent with Module 8's "invalid filters are rejected" requirement. | **Fixed without needing a product decision.** The database CHECK constraints already limit stored statuses to a closed set, so values outside it can never match. Unknown values now return 422 listing the allowed values; matching stays case-insensitive and the "Open" group still covers Reopened. 4 regression tests added. |
| D-08 | High for deployment | 8 advisories in `starlette` 0.46.2 (via FastAPI 0.115.12); 1 dev-only advisory in `pytest` 8.3.5. | Outdated pinned dependencies. | Request-handling vulnerabilities if the API were ever exposed. | **Fixed.** FastAPI 0.165.0 (Starlette 1.10.0), uvicorn 0.54.0, pytest 9.2.0; httpx kept at 0.28.1. Proven first in a separate virtual environment, then applied. `pip-audit`: no known vulnerabilities. All 138 backend tests and every E2E suite pass on the new stack. |

### Found and fixed in this phase

| ID | Severity | Details | Root cause | Impact | Resolution |
|---|---|---|---|---|---|
| D-11 | **High** | Under 20 concurrent clients, 21–68 of 1,200 requests failed with **HTTP 500 "database is locked"**: 4–12 test cases per run were **lost**, follow-on calls returned 404, and p95 latency was about 6 s. | (1) The "does this table need migrating?" checks in `test_case_store` and `bug_report_store` removed whitespace from the stored schema but not from the status names (`'not executed'`, `'in progress'`), so they never matched. **Both tables were therefore copied, dropped and rebuilt on every database connection, including reads**, under an exclusive write lock. (2) Both stores also ran an unconditional backfill `UPDATE` on every connection, which takes the write lock even when no rows change. | Lost writes and server errors under concurrent use; per-request cost that grew with the amount of data. | **Fixed.** Status names are normalised the same way as the schema, and the backfill runs only when a row needs it. Genuinely old databases are still migrated; a copy of the project database was upgraded with records preserved exactly. 6 regression tests added, including reads succeeding while another connection holds the write lock. Re-test: **0 errors, 300/300 writes stored, zero "database is locked" log entries, throughput 9 → 24 requests/s.** |
| D-09 | Medium | 139 elements of light-mode secondary text failed WCAG 2.1 AA contrast (1.4.3). | Tailwind `slate-400` text on white (2.6:1) and `slate-500` on the grey page background (4.48:1). | Hard to read for low-vision users; fails AA. | **Fixed with your approval:** light mode only, `slate-400 → slate-500` and `slate-500 → slate-600` where on grey. Dark mode, layout, sizes and brand colours unchanged; icons deliberately untouched. Contrast scan passes on all 9 pages, and the dark-mode suite still passes 29/29 on every browser. |
| D-10 | Medium | Accessibility (axe, serious): the logo, the "AI Test Case Generator" nav item and the CSV export link had accessible names that didn't contain their visible text (19 nodes); report tables scrolled horizontally but weren't keyboard-focusable (4); the pie chart's SVG sectors had no text alternative and left a hidden focus stop. | `aria-label`s that differed from the visible text; scroll regions without `tabIndex`; Recharts' default SVG roles. | Problems for screen-reader and voice-control users and for keyboard users of wide tables. | **Fixed, no visual change.** Labels are used only when the sidebar is collapsed (icon-only); otherwise the visible text is the name. The export link reads "Export CSV: …". Report tables are focusable, named regions. Charts are named images with the same values in the tables. axe: **0 serious or critical violations on all nine pages.** |
| D-12 | Low (test suite) | Frontend unit tests intermittently exceeded the 5 s default under a fully parallel run. | Character-by-character typing into large forms under jsdom. | Flaky CI signal. | **Fixed.** Project-wide `testTimeout: 15000` in `vite.config.ts`. Stable 43/43 across repeated full runs. |
| D-13 | Low (tooling) | Starting the tests from a lowercase-drive path (`c:\…`) made every test file fail with "Cannot read properties of undefined (reading 'config')". | On Windows, Vite resolves the same module under two drive-letter spellings. | Test runs broke depending on how the terminal was opened. | **Fixed for `npm test`:** `frontend/scripts/run-vitest.mjs` starts Vitest from a canonical `C:\` path. Verified from the exact lowercase path that used to fail. Running `npx vitest` directly still bypasses the launcher. |

**TC-07 investigation (not a product defect):** TC-07 failed intermittently on Edge only. Root cause: the test waited for the case title text, which also appears in the table row, so it could continue before the details dialog opened. The dialog then covered the Edit button. A replay that waits for the dialog itself passed **10/10** on Edge; the suite was corrected and TC-07 then passed on all four browsers and in the final Edge gate.

**Not reproduced as defects:** list pages do not refetch in a loop (0 requests while idle; filter changes debounce into one request); stale responses are discarded; regenerating saved drafts never overwrites a case's execution status, actual result or archive state.

## 5. Remaining failure and known limitations

- **LOAD-03 (failed in the previous phase; see §0 for the optimisation results).** After the D-11 fix: create p95 737 ms, execute 681 ms, list 333 ms, but **summary p95 3.1 s** (300 new records). Single-user latency is fine even on 2,069 cases: summary about 220 ms, every other endpoint 15–25 ms. Cause: the summary is aggregated in Python on each call inside one API process, so simultaneous requests queue. Improving it needs architectural changes (caching, SQL aggregation or multiple workers), which were out of scope.
- **No authentication, authorization, or workspace isolation.** The API must stay on loopback.
- **SQLite** suits single-user local use; it is not a multi-user production database.
- Starlette 1.x prints a deprecation warning in tests recommending `httpx2` for its test client. The app itself still uses `httpx` for provider calls; no functional impact.
- No server-side PDF; reports use the browser's Print / Save PDF.
- Frontend bundle about 828 kB uncompressed (non-blocking advisory).
- Mock AI does not interpret transcript meaning; testers must review every draft.

## 6. Not executed (not counted as passed)

| Area | Reason |
|---|---|
| Real external AI provider (OpenAI-compatible) | Needs your permission and credentials; only Mock AI, consent gating and missing-key handling were tested. |
| Manual screen-reader testing (NVDA / JAWS / VoiceOver) | Not automatable here; covered only by axe-core automated checks. |
| Real Safari on macOS / iOS and physical mobile devices | Not available on this machine; WebKit (Safari's engine) on Windows and 375/768 px emulation were used instead. |
| Multi-user and permission scenarios | The application has no authentication or user model. |
| Network, HTTPS or production-deployment testing | Deployment not authorised; services run on loopback only. |
| Load beyond 20 concurrent clients, soak or endurance testing | Out of scope for a local single-user app; a 20-client mixed read/write test was run. |

## 7. Production readiness

**Local, single-user use with synthetic or non-confidential data: ready.** All nine modules and their integrations pass on four browser engines. The dependency stack has no known vulnerabilities, data persists across restarts of both API and frontend, concurrent writes are no longer lost, and accessibility meets automated WCAG 2.1 AA checks.

**Production or any networked deployment: not ready.** Remaining blockers:
1. Authentication, authorization, and per-user or per-workspace data isolation.
2. HTTPS behind a reviewed configuration, and real secret management for provider keys.
3. A multi-user database (replacing SQLite) with backups.
4. Concurrency beyond 10 simultaneous users (LOAD-03 at 20 users; see §0.2 and implementation-plan.md Phase 3).
5. The not-executed items in §6 that matter for your release, especially a real-provider test, manual screen-reader checks and real Safari.

## 8. Files changed in this phase

Backend: `requirements.txt` (dependency upgrade), `app/reports_routes.py` (D-07), `app/test_case_store.py` and `app/bug_report_store.py` (D-11); tests `tests/test_reports.py` and new `tests/test_database_concurrency.py`.
Frontend: `index.html` and new `public/favicon.svg` (D-06); `package.json`, new `scripts/run-vitest.mjs` and `vite.config.ts` (D-12, D-13); `src/App.tsx`, `src/features/reports/ReportsPage.tsx` and the page components' class names (D-09, D-10); `ReportsPage.test.tsx` and `BugReportPage.test.tsx` (updated accessible name; per-file timeout replaced by the global one).
Documentation: this report, `README.md`, `tasks.md`, `test-plan.md`.

**Performance phase:** `backend/app/database.py` (connection reuse, `connection_scope`, opt-in WAL), `backend/app/reports_store.py` (one-time setup, window query, `json_extract`, batched retests), `backend/app/settings_store.py` and `settings_routes.py` (connections closed), tests `backend/tests/test_connection_reuse.py` (new) and `test_reports.py`, `.gitignore` (WAL sidecars), new `qa-evidence/` and `implementation-plan.md`.

**Authentication phase:** new `backend/app/auth_schemas.py`, `auth_store.py`, `auth_routes.py`, `security.py`, `manage.py`; `main.py` (routers protected, credentialed CORS, docs flag); `backend/requirements.txt` (argon2-cffi); tests `backend/tests/conftest.py`, `test_auth.py`. Frontend: new `src/features/auth/` (auth context, sign-in and password pages, Users page and tests); `src/lib/api.ts` (`apiFetch`, CSRF, same-origin base); `App.tsx` (auth gate, account menu, role-aware navigation); role-aware actions in Test Cases, Test Execution, Bug Tracker, Voice Agent Analyzer and Settings; `App.test.tsx`; `vite.config.ts` (`maxWorkers`). Config and docs: `.env.example`, `frontend/.env.example`, README, architecture.md, implementation-plan.md, tasks.md, test-plan.md; `qa-evidence/scripts` (seeded review accounts, signed-in API clients, `e2e-auth.js`).
