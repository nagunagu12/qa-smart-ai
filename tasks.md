# QA Smart AI — Sprint Tasks

**Status (2026-11-30):** Version 0.1.0 is complete for local use: all nine modules, plus Phases 1–4.
- **Online deployment:** not performed, by decision; the configuration is prepared in DEPLOYMENT.md.
- **Source code:** pushed to the private GitHub repository `nagunagu12/qa-smart-ai` (see *Final delivery*).

## Final delivery — local completion and private GitHub upload (2026-11-30)

**Current local addresses:** website **http://127.0.0.1:5183/**, API http://127.0.0.1:8120. Start them with `qa-evidence\scripts\start-local.ps1`. Older review addresses in the sprint records below (ports 5173, 5175, 5176, 8000, 8002, 8003) are historical and no longer used.

- [x] **Module review.** Re-checked all nine modules against the PRD acceptance criteria and the latest results (final-qa-report.md §P4 and §F): every module implemented and passing.
  - Public self-registration (PRD §5.9) was intentionally replaced by Admin-created accounts (decision D1).
- [x] **Open items reconciled.**
  - LOAD-03 (20 users): resolved on PostgreSQL (Phase 3).
  - The Phase 1 intermittent stall: not seen again in single-process runs; its multi-worker cause on Windows was found in Phase 3.
  - Decisions D1–D7 and D-06/D-07/D-08: taken in earlier phases.
- [x] **Critical bugs.** None open.
- [x] **Localhost.** Website and API running and verified.
- [x] **Clean-checkout verification.** Installed and tested from a fresh clone of the commit (final-qa-report.md §F).
- [x] **README.** Rewritten: features, installation, first Admin, run steps, configuration, tests, limitations.
- [x] **Secrets.** `.gitignore` and `deploy/check_config.py` verified: no passwords, credentials, environment secrets, local databases or QA evidence data committed.
- [x] **GitHub.** Committed and pushed to the private repository; the push was verified.
- [ ] Not in scope by decision: online hosting (Render, Vercel) and real AI provider calls.
**Sprint length:** One week is a planning assumption; adjust to the user's availability.

## Current development progress — foundation and dashboard

**Status:** Frontend and backend foundation checks are complete.

- [x] Add frontend and backend project configuration and a `.gitignore`.
- [x] Write FastAPI health-check and local-only-by-default CORS implementation.
- [x] Write responsive dashboard, sample metrics/chart/activity, collapsible navigation, module placeholders, and theme toggle.
- [x] Write focused frontend and backend tests before implementing the matching features.
- [x] Document local setup, test, and startup commands in `README.md`.
- [x] Create the Python virtual environment and install Python dependencies.
- [x] Install frontend dependencies and generate/update `frontend/package-lock.json`.
- [x] Run frontend tests (3 passed), backend tests (5 passed), and the production build.
- [x] Start the frontend and verify that the browser URL returns HTTP 200.
- [x] Start the backend, verify `/health`, and confirm the dashboard reports **API connected**.

**Verification note:** Frontend and backend checks completed locally. Backend tests emit one upstream Starlette/AnyIO deprecation warning; all tests pass.

### Dependency security follow-up

- [x] Record Node.js `24.22.1` and npm `11.19.1`; inspect the frontend manifest and lockfile.
- [x] Run an initial `npm audit` and identify `vite` (high), `vitest` (critical), `tinypool` (critical), and `@vitest/mocker` (moderate).
- [x] Inspect npm's script setting and native package metadata; `ignore-scripts` is false and Windows platform packages are present.
- [x] Update Vite to `7.3.8` and Vitest to secure version `5.1.1` with targeted installs; refresh the lockfile without force.
- [x] Review npm lifecycle-script warnings without bypassing protections. Scripts remain unapproved; the successful build verifies the existing native binaries work.
- [x] Run a second audit (zero vulnerabilities), frontend tests (3 passed), and production build.
- [x] Start the frontend and verify `http://127.0.0.1:5173/` returns HTTP 200.

**Result:** Dependency advisories are resolved. npm lifecycle scripts remain governed by npm's existing approval policy; no script approval or bypass was used. The production build has a non-blocking large-bundle advisory. See the security review in `README.md`.

## Completed sprint — AI Test Case Generator

**Status:** Implemented and verified locally.

- [x] Re-read the approved PRD, architecture, tasks, test plan, and README before starting this sprint.
- [x] Add backend tests for mock generation, request validation, SQLite save/list, protected execution defaults, provider configuration, and local CORS preflight.
- [x] Add frontend tests for generation/loading, required default fields, edit/save, copy, regenerate, CSV export, and API error presentation.
- [x] Add backend request/response validation and a mock-default generation service.
- [x] Add opt-in OpenAI-compatible provider configuration using server-side environment variables and HTTPS validation.
- [x] Add SQLite persistence and list/save API endpoints for reviewed drafts.
- [x] Add the responsive generator page and route it from the existing sidebar without changing dashboard design.
- [x] Keep Actual Result empty and execution status Not Executed; protect these values from user/provider changes.
- [x] Add editable case fields, clipboard copy, CSV export, and spreadsheet-formula escaping.
- [x] Run backend tests (21 passed) and frontend tests (7 passed); fix failures.
- [x] Verify TypeScript/production build; run `npm audit` (zero vulnerabilities).
- [x] Start both services; verify API health and generate two mock cases in the browser. UI and API tests cover edit/save/copy/regenerate/CSV behavior.
- [x] Record verified results and local URLs here and in `README.md`.

**Result:** Verified on local development services. Frontend: `http://127.0.0.1:5173/`; API health: `http://127.0.0.1:8000/health`. One existing Starlette/AnyIO deprecation warning and the Vite large-bundle advisory remain non-blocking.

**Scope note:** Execution tracking, other modules, authentication, and dashboard data integration remain out of scope for this sprint.

## Completed sprint — Test Cases Management (Module 4)

**Status:** Implementation, automated checks, and the remaining AI-save-to-management verification are complete. No commit, push, or deployment was made.

- [x] Re-read the approved PRD, architecture, tasks, test plan, README, test-case persistence, and AI generator save flow.
- [x] Add backend tests first for CRUD, duplicate IDs, validation, search/filter/pagination, complete filtered exports, AI-saved record visibility, and legacy database migration.
- [x] Add frontend tests for list states, search/filter/pagination, manual create/edit, protected execution values, details, archive/restore confirmation/cancel, errors, and CSV export.
- [x] Add validated create/read/update/archive/restore API routes and preserve the original AI-generator list/bulk-save behavior.
- [x] Add SQLite migration for description, testing type, and updated timestamps without dropping existing records.
- [x] Build the Test Cases page with loading, empty, success, and error states, form validation, fixed IDs after creation, and confirmation before archive.
- [x] Keep Actual Result blank and Status Not Executed; reject user/provider attempts to set execution outcomes in this module.
- [x] Add server-side search, module/type/priority/status filters, pagination, case-insensitive duplicate prevention, and unpaginated filtered CSV export.
- [x] Keep Dashboard, both AI generators, theme, and sidebar behavior unchanged.
- [x] Full backend regression tests at Module 4 completion: **63 passed**.
- [x] Full frontend regression tests at Module 4 completion: **17 passed**.
- [x] TypeScript/production build passed; `npm audit` reported zero vulnerabilities.
- [x] Verify AI-generated mock cases appear in management after explicit save, then remove only the synthetic verification record.
- [x] Preserve existing user cases; do not commit, push, or deploy.

## Current development progress — Test Execution (Module 5)

**Status:** Implementation and automated regression verification complete; waiting for the user's manual review. No commit, push, or deployment was made.

- [x] Review the PRD, architecture, tasks, test plan, frontend, database schema, and AI generator save flow.
- [x] Complete the remaining Module 4 AI-save visibility check using synthetic data and clean it up without exposing existing case details.
- [x] Confirm completed outcomes require evidence, tester name, and environment; actual result is required too. Observation and execution notes are optional.
- [x] Write backend/API and frontend tests for transitions, validation, history, filters, archives, CSV, rollback, and legacy database migration.
- [x] Replace hard deletion with archive/restore while preserving the legacy DELETE route as a safe archive action.
- [x] Migrate the existing test-case status constraint and add an archive flag without dropping saved records.
- [x] Add SQLite execution history with immutable test-case snapshots and atomic latest-status/result updates.
- [x] Add execution API routes for recording, per-case history, filtered/paginated history, and filtered export.
- [x] Build the Test Execution page with active-case selection, test instructions, required tester-entered results/metadata/evidence, filters, history, pagination, and CSV export.
- [x] Connect the page to the existing sidebar and preserve dashboard, generators, and theme behavior.
- [x] Full backend regression tests: **80 passed** (one existing Starlette/AnyIO deprecation warning).
- [x] Full frontend regression tests: **21 passed**.
- [x] TypeScript/production build: **passed**; the existing Vite chunk-size advisory remains non-blocking.
- [x] Latest frontend audit remains **0 vulnerabilities**; no dependency manifests changed in this sprint.
- [x] Complete manual browser/API checks with synthetic data: browser-recorded Pass→Fail→Pass, archived execution rejected with HTTP 409, history retained, restore preserved the latest result, and all three runs survived an API restart.
- [x] Start isolated local review services at `http://127.0.0.1:5175/` and `http://127.0.0.1:8002/health`; verify the page, API health, exact-origin CORS, and execution/archive routes without using the project's existing SQLite database.
- [x] Receive user direction to proceed with Module 6; do not commit, push, or deploy.

**Known limitations:** Evidence is stored as a required text reference/description; file upload is not implemented. Authentication and multi-user isolation are not implemented, so keep local services bound to loopback and use synthetic data for verification.

## Current development progress — Bug Tracker (Module 6)

**Status:** Implementation, automated checks, and synthetic browser integration verification are complete. Waiting for the user's manual review; no commit, push, or deployment was made.

- [x] Review the existing requirements, architecture, tasks, test plan, UI, database, AI-report persistence, and failed-execution workflow.
- [x] Add backend tests for legacy-data migration, field validation, ID uniqueness, summaries, filtering, CSV, archive/restore, status history, retests, AI-report visibility, and failed-execution links.
- [x] Add Bug Tracker UI tests for create/edit/detail, filters, transitions, retests, archive/restore, CSV, and error/loading states.
- [x] Extend the existing bug-report SQLite store transactionally; retain old IDs and values, support legacy `Resolved`, and add append-only status/retest/execution-link tables.
- [x] Add validated summary, list, export, manual-create, detail, update, transition, retest, archive, and restore APIs.
- [x] Add the responsive tracker page with real database summary cards, search, filters, pagination, detail/history views, and CSV export.
- [x] Connect saved AI-generated reports and failed test executions to Bug Tracker. Generated reports remain Draft/Not Verified; execution links are validated and history is not overwritten.
- [x] Enforce lifecycle rules: closing requires a passing evidence-backed retest; failed retests reopen the bug.
- [x] Verify synthetic browser flow: create and save a test case, record a failed execution, open the prefilled bug form, save it, and confirm the linked test/execution data and history.
- [x] Verify mock AI generation and explicit save; confirm the report appears in Bug Tracker as Draft and Not Verified.
- [x] Verify status history, retest transitions, archive/restore, filters, summary values, reload persistence, and retained legacy synthetic bug.
- [x] Full backend regression tests: **91 passed**.
- [x] Full frontend regression tests: **26 passed**.
- [x] TypeScript and production build: **passed**. Vite reports a non-blocking large-bundle advisory.
- [x] `npm audit --audit-level=moderate`: **0 vulnerabilities**.
- [x] Keep all verification data in the isolated review SQLite database; preserve the project database and existing records.
- [x] Receive user direction to proceed with Module 7. Do not commit, push, or deploy.

**Review services:** website `http://127.0.0.1:5176/`; API health `http://127.0.0.1:8003/health`. Keep them bound to loopback.

**Known limitations:** evidence remains text references (no file uploads); authentication/workspace isolation and production deployment are not implemented. Existing frontend bundle-size and upstream Starlette/AnyIO deprecation/pytest collection warnings are non-blocking.

## Current development progress — Voice Agent Analyzer (Module 7)

**Status:** Module 7 implementation and verification were completed before the user authorized Module 8. Do not start Module 9, commit, push, or deploy before approval.

- [x] Re-read README, PRD, architecture, tasks, test plan, existing application modules, persistence, and provider integration.
- [x] Add test-first API coverage for mock analysis, invalid input, campaign-scoped validation checks, evidence safety, transcript retention, persistence, test-case linking, review, and duplicate bug finding links.
- [x] Add validated analysis schemas, conservative mock output, configured-provider evidence checks, SQLite save/list/filter/update/review routes, and source-linked bug validation.
- [x] Keep mock analysis clearly labeled, results Unverified until tester review, actual execution fields untouched, and raw transcript storage opt-in.
- [x] Add responsive analyzer UI for English, Hindi, Hinglish, and Telugu; review/edit results, copy, save, reopen, filter, CSV, link test cases, and create Bug Tracker drafts.
- [x] Preserve source analysis/finding IDs when a finding is sent to Bug Tracker; initialize bugs as Draft/Not Verified with blank actual result.
- [x] Add UI tests for analysis, result editing/saving/review, bug draft handoff, export; add CSV transcript-exclusion and App navigation tests.
- [x] Focused backend analyzer/Bug Tracker/AI bug-report regression tests: **46 passed** (isolated temporary databases).
- [x] Frontend tests: **30 passed**; TypeScript and production build passed. Vite still reports the existing non-blocking large-bundle advisory.
- [x] Run the complete backend regression suite (**106 passed**) and frontend suite (**31 passed**); run the frontend security audit (**0 vulnerabilities**) and backend `pip check` (no broken requirements).
- [x] Start local services against an isolated review database; API health and local CORS preflight return HTTP 200. Synthetic browser checks covered analysis, editing, saving, reload, review, test-case linking, and Bug Tracker handoff/deduplication; regression suites cover Modules 1–6.
- [x] Update documentation with final verified totals and local URLs; compare the project database fingerprint with its recorded baseline (unchanged).
- [x] Stop after Module 7 and wait for the user's manual review and approval.

**Verification result:** Module 7 was verified on an isolated local database with synthetic review records. Production build passed with a non-blocking large-chunk advisory; backend tests report an upstream Starlette/AnyIO deprecation.

**Known limits at Module 7 completion:** Mock AI intentionally does not interpret transcript meaning or invent findings; a tester must assess campaign checks. Evidence is stored as text excerpts/references (no audio or file uploads). Authentication and workspace isolation are not implemented; keep services bound to loopback. `pip-audit` is unavailable, so Python package CVE scanning was not performed.

## Current development progress — Reports (Module 8)

**Status:** Implementation, automated regression/security checks, and isolated synthetic browser verification were complete before Module 9. Awaiting user manual review; no commit, push, or deployment.

- [x] Re-read README, PRD, architecture, tasks, test plan, current frontend/backend, database stores, and dashboard code.
- [x] Add test-first API coverage for empty data, latest-versus-history metrics, archived cases, failed-case drilldown, filters, retests, voice verification, CSV privacy/formula safety, and invalid filters.
- [x] Build reports schemas and filtered aggregation over the existing SQLite stores; do not duplicate or migrate project records.
- [x] Add the reports summary and report-type CSV endpoints, including generation time, applied filters, safe formula escaping, and default evidence/transcript exclusion.
- [x] Add the Reports page with summary cards, status/trend/distribution charts, current and historical execution tables, bug/retest details, voice review state, filters, CSV exports, and browser print/PDF.
- [x] Replace dashboard sample statistics, chart, and activity with data from the same reports API; link dashboard summary cards to matching report filters.
- [x] Preserve latest status versus historical runs; exclude archived cases from active totals while retaining archived execution history.
- [x] Keep unverified voice suggestions separate from tester-confirmed results.
- [x] Verify with a temporary isolated SQLite database containing synthetic pass/fail/retest, archived-case, bug, and verified/unverified voice records. Confirm dashboard metrics, 1 current failed case, historical run records, and database-derived charts/activity.
- [x] Verify failed-test navigation/filter scope, all report tables, verified/unverified voice display, CSV filter links and HTTP response/privacy, print-mode navigation hiding, and empty database behavior.
- [x] Full backend regression tests: **113 passed**. Full frontend regression tests: **36 passed**.
- [x] TypeScript/production build passed; Vite reports a non-blocking large-bundle advisory. `npm audit`: **0 vulnerabilities**. Backend `pip check`: no broken requirements.
- [x] Confirm project database SHA-256 matches the recorded baseline; only the isolated temporary database was written.
- [x] Update README, PRD, architecture, tasks, and test-plan; no commit, push, or deployment made.

**Review services:** website `http://127.0.0.1:5182/`; API health `http://127.0.0.1:8119/health`. Both are bound to loopback and use a temporary SQLite database with synthetic records only.

**Known limitations at Module 8 completion:** Browser Print / Save PDF relies on the user's browser; there is no server-generated PDF. Authentication and workspace isolation are not implemented. Python dependency CVE scanning was not run. The frontend build emits a non-blocking bundle-size advisory; pytest emits existing collection/deprecation warnings.

## Current development progress — Settings (Module 9)

**Status:** Implementation and automated regression/security checks are complete. Awaiting user manual review. Final end-to-end verification is intentionally deferred until approval. Do not commit, push, or deploy.

- [x] Review the existing project structure, planning documents, AI-provider boundary, database, theme, transcript handling, and module settings integration points.
- [x] Add test-first backend coverage for persisted defaults, validation, reset safety, credential secrecy, provider opt-in, mocked connection testing, transcript-retention consent, and QA defaults.
- [x] Add persisted settings API routes for read, update, reset, provider connection test, and system/provider status.
- [x] Keep provider credentials in backend environment configuration and ensure settings/status responses never contain secret values.
- [x] Require external-AI enablement before provider requests; keep Mock AI as the default and avoid silent fallback.
- [x] Require both workspace preference and per-analysis consent before retaining an original transcript.
- [x] Add Settings UI for workspace/QA defaults, AI status, privacy controls, System/Light/Dark theme, reset confirmation, and actual system information.
- [x] Apply supported defaults, timezone/date formatting, theme behavior, and report/CSV privacy preferences across existing modules.
- [x] Verify preference reset does not delete QA records through backend tests.
- [x] Run full backend regression tests: **126 passed** (existing pytest collection and Starlette/AnyIO deprecation warnings).
- [x] Run full frontend regression tests: **42 passed** (includes 2 Settings load/normalization regression tests added when Module 9 was resumed).
- [x] TypeScript check and production build passed; Vite reports a non-blocking large-bundle advisory (~826 kB uncompressed).
- [x] `npm audit`: **0 vulnerabilities**. Backend `pip check`: no broken requirements.
- [x] Start the frontend and API on dedicated loopback ports using a new isolated SQLite file. Frontend, health endpoint, and Settings API returned HTTP 200; Settings reported Mock AI and database connected; API credentials were not returned.
- [x] Verify local CORS preflight allows only the configured review origin `http://127.0.0.1:5183`; no project database was used.
- [x] Confirm Mock AI's Test Connection reports ready without making an external connection.
- [x] Resumed after the previous assistant session stopped: re-verified all Module 9 work and fixed two remaining issues:
  - `backend/tests/test_bug_tracker.py` imported `app.main` instead of `backend.app.main`, so the documented `pytest backend\tests` command aborted at collection. Aligned it with the other test modules.
  - The Settings form ignored saved settings that loaded after the page had mounted (it showed defaults as "Unsaved changes", and saving would have overwritten the saved values). After a save, server-normalized values (for example trimmed whitespace) also left the form marked dirty. Fixed in `SettingsPage.tsx` with regression tests.
- [x] Live API round-trip on the isolated review API with synthetic data: 19/19 checks passed (persistence, whitespace normalization, validation of timezone/enum/empty/unknown fields, default priority applied by the Mock generator, Mock Test Connection, opt-in and missing-credential gating with no silent Mock fallback, reset to privacy-safe defaults, a QA record surviving reset, and no secret fields in responses). Review settings were left at their defaults. Project database SHA-256 was unchanged.
- [x] Final end-to-end regression completed after user approval. See the Final end-to-end testing section and `final-qa-report.md`.

**Verification boundary:** Automated unit/API/component regression checks and build/security checks are complete. No browser end-to-end testing or live external AI-provider request was performed for Module 9. Do not use project QA data during manual verification; use synthetic data and a separate local database.

**Manual-review services:** website `http://127.0.0.1:5183/`; API health `http://127.0.0.1:8120/health`. They use an empty, session-local SQLite database, separate from the project database.

**Known limitations:** Authentication and workspace isolation remain unimplemented; keep local services on loopback and do not expose real project data publicly. Python dependency compatibility was checked, but a Python CVE audit was not run. Provider connection checks may contact the configured provider only when explicitly invoked; this module's test suite uses mocked transport.

## Phase 4 — Secure Online Deployment

**Status:** Prepared and verified locally (2026-11-30). **Not deployed.** Creating paid Render services, pushing to GitHub and publishing the Vercel site wait for user approval.

- [x] Phase 3 results reviewed: LOAD-03 resolved on PostgreSQL (§P3.3).
- [x] Render blueprint (`render.yaml`):
  - private PostgreSQL 17 on a paid plan with backups (`ipAllowList: []`), with the API in the same region;
  - readiness health check, deploy only after CI passes, proxy headers;
  - every secret `sync: false`.
- [x] Vercel (`frontend/vercel.json`, `frontend/.env.production`): the `/api` and `/health` proxy (same-origin cookies), a strict CSP, HSTS and the other security headers, and caching rules.
- [x] API production mode (`backend/app/production.py`):
  - refuses unsafe settings; TLS to the database (`sslmode=require` by default);
  - security headers with HSTS and CSP;
  - `/health/ready`;
  - first-Admin bootstrap from secrets;
  - logs without secrets.
- [x] GitHub:
  - CI covers the configuration and secret check, backend tests on SQLite and PostgreSQL 17, and frontend tests, build and audit;
  - Dependabot;
  - runtime and dev requirements split;
  - `.gitignore` reviewed;
  - the pushed history scanned clean.
- [x] Deployment tooling: `deploy/check_config.py`, `deploy/smoke_test.py`, `deploy/local-vercel-sim.mjs`, and the local production simulation (TLS on the test PostgreSQL server).
- [x] Defect found and fixed: the frontend left `no-store` API responses unread, which keeps the request open and can exhaust browser connections (P4-D1).
- [x] Docs: DEPLOYMENT.md (new), README, architecture §13, PRD release gates, implementation plan, test plan, final QA report §P4.
- [x] Repository preparation (after review):
  - sanitized test tooling included and everything sensitive excluded (verified; 158 files clean);
  - `.gitattributes`;
  - private-first commit and push workflow, plan options with costs, Singapore region;
  - instructions for the team (DEPLOYMENT.md §3, §4, §14).
- [x] GitHub repository made private by the owner (verified 2026-11-30: 404 without credentials).
- [ ] **Awaiting approval:**
  - push the commits to GitHub (decide private or public);
  - create the Render Blueprint (paid);
  - create the Vercel project (public URL);
  - run `deploy/smoke_test.py` against the live site.

## Phase 3 — Database Migration and Operations

**Status:** Complete locally (2026-11-30). Awaiting user review; no commit, push, deployment, or start of Phase 4.

- [x] PostgreSQL support behind `QA_SMART_AI_DATABASE_URL` (SQLite stays the local default).
  - A dialect adapter (`pg.py`) lets all nine modules' store code run unchanged on both engines.
  - Each workspace is a schema; every connection sees exactly one schema.
- [x] Migrations share version numbers across engines.
  - On PostgreSQL they apply in one transaction under an advisory lock.
  - Workspace schemas are created on first use.
- [x] Existing data preserved.
  - `manage db-import-sqlite` copies a consistent, upgraded *copy* of the source and writes everything in one transaction.
  - Every table is verified by row count and content fingerprint; the source's SHA-256 is checked before and after.
  - The project database copy migrated with its records verified; the original is unchanged.
- [x] Full backup and restore on both engines (`manage db-backup` / `db-restore`).
  - Every workspace is included, with a manifest of checksums and row counts.
  - Tampered backups are refused, and a safety backup is taken first.
  - PostgreSQL rolls back automatically if loading fails; restore refuses while the API runs.
  - Resolves the Phase 2 limitation that backups covered the main file only.
- [x] Concurrency, all diagnosed and fixed:
  - pool deadlock from nested connection checkouts (overflow connection);
  - cold pool growth (warm minimum);
  - nested checkout in test-case creation;
  - per-field row-access overhead in reports;
  - test-case creation no longer serialised on PostgreSQL (unique index enforces case-insensitive IDs).
- [x] Found and documented a Windows platform problem: Uvicorn `--workers` misses accept wake-ups, so requests stall until another connection arrives. This is the likely cause of the Phase 1 "intermittent stall" item too. Local runs therefore use one process.
- [x] Found and fixed a measurement flaw in the load tool (client construction inside the timed window); SQLite was re-measured with the corrected tool for a fair comparison.
- [x] **LOAD-03 (20 users) resolved on PostgreSQL**; SQLite still fails under the same conditions. Details in final-qa-report.md §P3.
- [x] Docs: README, architecture §12, implementation plan, test plan, final QA report.
- [ ] User review and approval; Phase 4 (HTTPS and deployment) only when approved.

## Phase 2 — Workspace and Data Isolation

**Status:** Complete locally (2026-11-30). Awaiting user review; no commit, push, deployment, or start of Phase 3.

- [x] Reviewed architecture §6, PRD FR-12, the Phase 1 authentication code and implementation-plan Phase 2. Decisions taken with you: two-level roles (account Admin/Member; workspace Manager/QA Tester/Viewer), only Admins create workspaces, existing data becomes one Default workspace.
- [x] Workspaces: create, rename, archive/restore (Admin); Default cannot be archived; unique names; never deleted.
- [x] Membership: add, change role, remove (Admin or that workspace's Manager); last-Manager guard; changes apply on the member's next request; audit events.
- [x] Isolation: one database file per workspace (Default stays in the main file), bound per request from the session; fail-closed middleware; non-members get 404 (no enumeration). Covers all nine modules, including dashboard, reports, CSV exports and settings.
- [x] Selection and switching: stored on the server session, remembered for next sign-in; header switcher; "No workspace access yet" page; the app remounts on switch so no data from the previous workspace stays on screen.
- [x] Migrations: versioned (`schema_migrations`), automatic backup before migrating, one transaction per step, foreign-key check, `manage migrate | db-status | db-backup | db-restore` (restore refuses while the API runs). A project-database copy migrated with records unchanged and rolled back exactly; the original's SHA-256 is unchanged.
- [x] Frontend: Workspaces page, switcher, role-aware navigation using the effective workspace role, Users page with account role plus first workspace and role.
- [x] Tests: backend 205 passed (23 workspace, 36 auth, 146 existing); frontend 58 passed; E2E 601 executed, 600 passed, 1 failed (LOAD-03 at 20 users), 0 blocked. Details in final-qa-report.md §P2.
- [x] Defects found and fixed: migration transaction committed early; Workspaces page kept the first-render workspace; pre-migration backup taken after the first write; **a new workspace could open a leftover data file of an earlier workspace with the same ID (High, security)**.
- [x] Docs: README, architecture, PRD, test-plan, implementation-plan, final-qa-report.
- [ ] Not met: 20 concurrent users (LOAD-03), unchanged from Phase 1; needs Phase 3 (PostgreSQL, multiple workers).
- [ ] User review and approval; Phase 3 only when approved.

## Phase 1 — Authentication and User Management

**Status:** Complete locally. Awaiting user approval; no commit, push, deployment, or start of Phase 2.

- [x] Reviewed architecture §6, the PRD (FR-01) and implementation-plan Phase 1 against your decisions (admin-controlled registration; Admin / QA Tester / Viewer; one workspace; Vercel + Render; PostgreSQL later; OpenAI later with Mock default).
- [x] Backend: users, server-side sessions, Argon2id hashing, CSRF, sign-in throttling, audit log, role dependencies on every router, Admin user management API, first-Admin CLI, configurable cookie and docs settings.
- [x] Frontend: sign-in, forced password change, account menu, Admin Users page, `apiFetch` with credentials and CSRF, role-aware navigation and actions.
- [x] Tests: backend 181 passed (35 security); frontend 52 passed; auth E2E 17/17 on Edge, Chrome, Firefox and WebKit; functional 76/76 and layout/dark 29/29 on all four; extended 26/26; API 25/25; persistence 2/2; build and audits clean.
- [x] Load with auth: 1/5/10 users pass, 20 users fails LOAD-03 (SQLite and single process; Phase 3). A 10-user regression from per-request session reads was fixed with a 5-second session cache.
- [x] Existing records preserved (verified on a copy of the project database; original SHA-256 unchanged).
- [ ] Open: one unreproduced intermittent request stall in an Edge run (three later runs clean); watch in the next phase.
- [ ] User review and approval; then Phase 2 (workspace isolation) only when approved.

## Performance optimisation and stabilisation

**Status:** Complete. Awaiting user approval; no commit, push, or deployment.

- [x] LOAD-03 investigated by profiling: repeated per-request table setup (4 extra connections), ~7 ms per SQLite file open, unclosed settings connections, correlated subqueries, per-row JSON parsing, N+1 retests.
- [x] Fixed without architectural change: one-time report setup per database (with replacement recovery), per-thread connection reuse, `connection_scope()`, window-function latest-status query, `json_extract`, batched retests. Report output proven identical (7 filter sets, 628 cases).
- [x] Load matrix on a fixed seed, original criteria unchanged: 1/5/10 users pass (10 previously failed); 20 users still fails LOAD-03 (create p95 1.9 s, summary 1.6 s). Single-user summary 414 → 45 ms; throughput 12.7 → 35.4 req/s.
- [x] WAL and multi-worker measured as opt-in experiments only; defaults unchanged; `.gitignore` excludes WAL sidecars.
- [x] Regression: E2E 76/76, extended 26/26, API 25/25, persistence 2/2; backend 146 passed; frontend 43 passed; build passed; audits clean; project database SHA-256 unchanged.
- [x] QA scripts, results, logs, screenshots, exports and synthetic databases moved to `qa-evidence/` with relative paths and a README.
- [x] `implementation-plan.md` written for authentication, workspace isolation, database migration, HTTPS and real AI (not implemented).
- [ ] User decisions D1–D7 in `implementation-plan.md`, and whether to adopt WAL or multiple workers for more than 10 concurrent users.

## Defect fixing and final regression (after final QA report review)

**Status:** Complete. Awaiting user approval; no commit, push, or deployment. Full details are in `final-qa-report.md`.

- [x] D-06 favicon: SVG copy of the existing logo, linked in `index.html`; no 4xx on page loads.
- [x] D-07 report status filters: unknown `test_status`/`bug_status`/`voice_status` return 422 (case-insensitive, "Open" group kept); 4 tests.
- [x] D-08 dependencies: FastAPI 0.165.0, Starlette 1.10.0, uvicorn 0.54.0, pytest 9.2.0; `pip-audit` clean.
- [x] D-09 light-mode text contrast (WCAG AA), fixed with user approval; dark mode unchanged.
- [x] D-10 accessibility: label-in-name, focusable report tables, chart text alternatives; axe shows 0 serious/critical violations on 9 pages.
- [x] D-11 (High) table rebuild and backfill write on every DB connection, causing "database is locked" HTTP 500s and lost writes under concurrency; fixed with 6 tests. Load test: 0 errors, 300/300 writes.
- [x] D-12 frontend test timeouts under parallel load; D-13 Vitest drive-letter launcher (`npm test`).
- [x] TC-07 intermittent failure traced to test-script synchronisation (10/10 replays passed); suite corrected.
- [x] Cross-browser: Edge, Chrome, Firefox and WebKit each 76/76 functional and 29/29 responsive/dark mode.
- [x] Extended 26/26 (Copy, Regenerate, pagination, print/PDF, edits, accessibility); API 25/25; restart persistence (API and frontend) identical.
- [x] Backend **138 passed**; frontend **43 passed**; build passed; npm audit 0; project database SHA-256 unchanged.
- [ ] LOAD-03 open as a known limitation: reports summary p95 3.1 s under 20 concurrent clients (220 ms single-user).
- [ ] User review and approval.

## Final end-to-end testing and integration verification

**Status:** Complete. Awaiting user approval; no commit, push, or deployment.

- [x] Browser E2E (Edge via Playwright) across all nine modules on an isolated synthetic SQLite database: **76/76 passed**.
- [x] Responsive (375/768 px) and dark-mode checks on all nine pages: **29/29 passed**.
- [x] API boundary, negative, and security checks: **24/25 passed**. 1 Low finding (D-07) left open for a product decision.
- [x] Restart persistence (API and frontend restarted, data identical): passed.
- [x] Backend **128 passed**; frontend **43 passed**; TypeScript and production build passed; `npm audit` 0 vulnerabilities; `pip check` clean.
- [x] `pip-audit` run for the first time: 8 `starlette` 0.46.2 advisories (D-08, deployment blocker) and 1 dev-only `pytest` advisory.
- [x] Fixed D-01 (Medium: voice analysis HTTP 500 on any transcript line over 2,000 chars), D-02 (missing page padding on three pages), D-03 (trend chart ignored the date format), D-04 (Escape did not close dialogs or the mobile menu), and D-05 (flaky unit-test timeout).
- [x] Project database SHA-256 unchanged.
- [ ] User review and approval of `final-qa-report.md`. Decide on D-06, D-07, and the D-08 dependency upgrade.

## Current development progress — AI Bug Report Generator

**Status:** Implementation and regression verification complete.

- [x] Re-read the PRD, architecture, tasks, test plan, README, and existing generator/API implementation.
- [x] Add backend tests for valid/invalid issue details, safe draft defaults, severity/priority, saving/listing, evidence requirements, and configured-provider behavior.
- [x] Add frontend tests for form validation, generated report edits, review status, save/copy/regenerate/CSV, and API error states.
- [x] Reuse shared OpenAI-compatible provider configuration and error handling; keep mock mode as the default.
- [x] Add validated generation, save, and list endpoints backed by SQLite.
- [x] Add editable report fields, including severity, priority, reproducibility, status, evidence, and optional IDs.
- [x] Keep generated reports in Draft and Not Verified; require evidence before an explicitly reviewed report can be saved as Reproducible.
- [x] Keep the existing test-case generator working while sharing API configuration and CSV safety helpers.
- [x] Run full backend regression tests (41 passed) and frontend tests (12 passed).
- [x] Verify TypeScript/production build and `npm audit` (zero vulnerabilities).
- [x] Start the updated services and verify the live browser mock-generation, editing, and copy flow; save and CSV behavior are covered by automated UI/API tests.
- [x] Update README, tasks, and test-plan with behavior and verified results.

**Result:** Frontend: `http://127.0.0.1:5173/`; API health: `http://127.0.0.1:8000/health`. One existing Starlette/AnyIO deprecation warning and the Vite large-bundle advisory remain non-blocking.

## Original planning backlog (historical)

The sprint lists below are the **original pre-implementation plan**, kept for reference. Their scope was delivered through the module sprints above and Phases 1–4, often in a different order or form (for example, Admin-created accounts instead of public registration, and per-workspace databases or schemas). Their checkboxes were not updated item by item; the authoritative status is in the sections above and in final-qa-report.md.

## Working agreements

- Deliver one small, demonstrable increment per sprint.
- Keep mock AI selected by default and test that it makes no external calls. Only use a real provider when the user explicitly configures it.
- Add focused tests with each behavior; keep workspace authorization and transcript privacy in scope from the first implementation.
- Finish the acceptance checks for a sprint before marking it complete.
- Do not make paid/live AI calls unless the user explicitly configures the provider; do not add audio upload or unapproved features.

## Sprint 0 — Approval and project setup

**Sprint outcome:** Approved scope, runnable frontend/backend skeleton, and safe local configuration.

- [x] Review and approve `PRD.md`, `architecture.md`, `tasks.md`, and `test-plan.md`.
- [ ] Resolve MVP decisions that affect data ownership, signup, authentication/session behavior, and test deletion/history.
- [x] Scaffold the React/Vite/Tailwind/TypeScript frontend and FastAPI backend.
- [ ] Add dependency manifests, lockfiles where supported, formatting/lint/test commands, and ignore rules.
- [x] Add documented environment-variable loading and a placeholder example configuration; create no live secrets.
- [x] Add a FastAPI health endpoint and a minimal frontend shell; verify both start locally.
- [ ] Add a database connection/bootstrap path with SQLite foreign-key enforcement and a migration/version strategy.
- [ ] Write setup instructions and verify them from a clean checkout.

**Exit check:** frontend and API start using documented commands; health check works; configuration contains no committed secret; automated checks run.

## Sprint 1 — Authentication and workspace foundations

**Sprint outcome:** A user can register, sign in, and reach a protected workspace.

- [ ] Define workspace/user persistence and unique normalized email handling.
- [ ] Implement registration, login, logout, and current-user endpoints.
- [ ] Choose and implement secure password hashing and backend-managed session protection.
- [ ] Add frontend registration/login forms, protected navigation, and sign-out.
- [ ] Add generic authentication errors, server-side input validation, and safe error handling.
- [ ] Test unauthenticated access denial and workspace ownership boundaries.

**Exit check:** authentication acceptance criteria pass; passwords and session secrets are never exposed in API responses or browser storage.

## Sprint 2 — Test cases and execution history

**Sprint outcome:** A tester can create tests and record multiple pass/fail/blocked runs.

- [ ] Implement test-case schema, workspace-scoped persistence, and validation.
- [ ] Add test-case list, detail, create, edit, search, and archive/delete behavior.
- [ ] Define and implement immutable execution history and historical case snapshot behavior.
- [ ] Add execution recording and chronological execution history.
- [ ] Build usable test-case and execution screens with loading, empty, validation, and failure states.
- [ ] Add backend and frontend tests for test CRUD, history preservation, and workspace isolation.

**Exit check:** a user can create a case, run it twice with different outcomes, and still see both runs in order.

## Sprint 3 — Bug tracking and dashboard

**Sprint outcome:** A QA lead can track defects and see consistent workspace health counts.

- [ ] Implement bug persistence, controlled severity/status values, and workspace-scoped API.
- [ ] Add create, list, search, filter, edit, resolve, and reopen workflows.
- [ ] Implement shared dashboard aggregation using the documented latest-execution and open-bug rules.
- [ ] Build dashboard cards, empty states, list navigation, and responsive bug screens.
- [ ] Add tests for severity/status filters, latest-run calculations, not-run tests, and dashboard isolation.

**Exit check:** manually reconcile dashboard numbers against saved records; bug filters and status changes behave as specified.

## Sprint 4 — Mock AI and transcript analysis

**Sprint outcome:** All three AI-assisted workflows create safe, editable mock drafts.

- [ ] Define typed schemas and the backend AI provider interface.
- [ ] Implement deterministic mock test-case generation and draft review/save flow.
- [ ] Implement deterministic mock bug-report generation with editable suggested severity.
- [ ] Implement text-only transcript analysis with a privacy notice and no default transcript persistence.
- [ ] Add clear mock/simulated labels and ensure the server never makes an external call in mock mode.
- [ ] Add tests for schema validation, empty/oversized input, draft edits, explicit save, and transcript non-retention.

**Exit check:** every AI module returns valid drafts in mock mode; no raw transcript is saved; saved drafts require a user action.

## Sprint 5 — Reports, theme, and accessibility

**Sprint outcome:** Users can export useful QA summaries and use the app in either theme.

- [ ] Build report view with shared backend summary metrics.
- [ ] Implement workspace-scoped CSV export and spreadsheet-formula-safe cell escaping.
- [ ] Add theme control, operating-system preference, local preference persistence, and both theme styles.
- [ ] Review keyboard access, semantic forms, focus states, non-color status cues, and mobile layout.
- [ ] Test empty exports, filtered exports, sensitive-field exclusion, theme persistence, and core keyboard paths.

**Exit check:** exported CSV matches selected workspace/filters; no credentials or raw transcripts appear in output; both themes meet core usability checks.

## Sprint 6 — End-to-end verification and release readiness

**Sprint outcome:** The MVP is ready for user review with verified setup, test results, and known limitations.

- [ ] Run the complete test plan and fix issues introduced by the MVP.
- [ ] Exercise the full registration-to-report user journey on desktop and a mobile viewport.
- [ ] Review authorization, validation, CSV safety, transcript retention, logging, CORS, and secret handling.
- [ ] Check dependency lockfiles and ensure local database/environment files are ignored.
- [ ] Update README with final commands, configuration, troubleshooting, and MVP limitations.
- [ ] Demo acceptance criteria and obtain user confirmation before any real LLM integration or deployment.

**Exit check:** critical and high-priority checks pass; any deferred defects and production gaps are written down.

## Dependencies and order

- Sprint 0 is a prerequisite for each implementation sprint.
- Sprint 1 must precede all workspace-protected feature work.
- Sprint 2 is a prerequisite for dashboard execution metrics in Sprint 3.
- Sprint 4 can begin after Sprint 0; its draft-saving flows that write cases/bugs depend on the corresponding Sprint 2/3 models and should integrate after those models exist.
- Sprint 5 report totals depend on Sprint 3 aggregation; accessibility and theme foundations may be implemented earlier if useful.
- Sprint 6 depends on all features selected for the approved MVP.

## Out of backlog until separately approved

- Paid/third-party LLM calls, voice/audio capture, CI integrations, SSO, multi-workspace tenancy, PDF exports, and production deployment.
