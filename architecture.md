# QA Smart AI — Architecture

**Status:** Modules 1–9 implemented locally; final E2E testing complete and awaiting user approval
**Phase:** Local MVP implementation — Modules 1–9; authentication and workspace isolation remain unimplemented

## 1. Architectural overview

Use a small, layered web application:

1. **Frontend:** React with Vite and Tailwind CSS. It displays the user interface and calls the JSON API.
2. **Backend:** Python with FastAPI. It authenticates users, validates requests, enforces workspace access, applies business rules, and returns JSON.
3. **Database:** SQLite for the initial local MVP. Python's standard-library `sqlite3` is available; an ORM or database migration tool may be selected when implementation begins.
4. **AI boundary:** a backend provider interface. The initial `mock` implementation generates schema-valid, clearly labeled example content without an external network request.

```text
Browser
  React + Vite + Tailwind
        | HTTPS in deployment; JSON API
        v
  FastAPI routes -> auth and domain services -> AI provider interface
                                   |                    |
                                   v                    +-> Mock provider (MVP)
                              SQLite database               Future configured provider
```

The Vite development server is not the production API. Production deployment must serve the compiled frontend and the FastAPI service through a documented, secure hosting arrangement.

## 2. Proposed project layout

```text
qa-smart-ai/
  frontend/
    src/
      app/              Routes, application shell, protected pages
      components/       Shared accessible UI components
      features/         Dashboard, tests, executions, bugs, AI, reports
      lib/              API client, auth state, theme, shared types
    package.json
    vite.config.*
  backend/
    app/
      api/              FastAPI routers and request/response schemas
      core/             Settings, authentication, errors
      db/               Connection/session and migrations
      models/           Persistence models
      repositories/     Workspace-scoped database operations
      services/         QA, reporting, and AI orchestration
      ai/               Provider interface and mock provider
      main.py
    tests/
    pyproject.toml or requirements.txt
  docs/
    (optional later; phase-1 planning files remain in the project root)
  PRD.md
  architecture.md
  tasks.md
  test-plan.md
  README.md
```

This is a proposed layout, not a set of folders to create during planning.

## 3. Frontend responsibilities

- Provide routed views for sign-in/registration, dashboard, test cases, execution history, bugs, AI draft tools, and reports.
- Use shared components for navigation, forms, status/severity labels, tables, confirmation prompts, and feedback messages.
- Keep API access in a small client layer; do not place database access, LLM credentials, or authorization decisions in the browser.
- Validate forms for usability, while treating the backend as the authority for validation and authorization.
- Render keyboard-accessible controls and status cues that do not depend on color.
- Apply System/Light/Dark theme centrally and persist the choice in browser-local storage, separate from backend settings.
- Load backend workspace settings once and share validated QA defaults, privacy preferences, and sanitized provider/system status across module pages.
- Show AI output as editable draft content, with an explicit save action.
- Never store passwords, access tokens, or raw transcripts in local storage.

## 4. Backend responsibilities and boundaries

- **API routes:** define versioned JSON endpoints, map validated input/output schemas, and authenticate protected requests.
- **Core/auth:** load configuration from environment variables, implement password hashing and session/token checks, and keep secret material out of source control.
- **Services:** implement dashboard aggregation, execution history rules, bug status rules, report selection, and AI orchestration.
- **Repositories:** perform parameterized, workspace-scoped persistence operations.
- **AI provider interface:** define typed operations for test-case drafts, bug-report drafts, and transcript analysis. The mock provider satisfies the same interface as a potential later provider.
- **Error handling:** return consistent, actionable HTTP errors; log enough for diagnosis without logging credentials or submitted transcript text.
- **CORS:** allow only configured frontend origins; do not use wildcard origins with credentials.

Suggested API groups (exact URLs can be finalized during implementation):

| Area | Example operations |
|---|---|
| Authentication | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me` |
| Dashboard | `GET /api/v1/reports/summary` (shared database-backed metrics and execution trend) |
| Test cases | `GET/POST /api/v1/test-cases`, `GET/PUT /api/v1/test-cases/{id}`, `POST /api/v1/test-cases/{id}/archive` and `/restore`, filtered `GET /api/v1/test-cases/manage`, unpaginated filtered `GET /api/v1/test-cases/export`; retain `POST /api/v1/test-cases/bulk` for generator saves. Legacy `DELETE /api/v1/test-cases/{id}` archives instead of deleting. |
| Executions | `POST /api/v1/test-cases/{id}/executions`, paginated `GET /api/v1/test-cases/{id}/executions`, filtered/paginated `GET /api/v1/executions/manage`, and filtered unpaginated `GET /api/v1/executions/export` |
| Bugs | `GET /api/v1/bugs/summary`, paginated/filterable `GET /api/v1/bugs/manage`, filtered `GET /api/v1/bugs/export`, manual `POST /api/v1/bugs/manual`, AI-report `POST /api/v1/bugs`, `GET/PUT /api/v1/bugs/{id}`, and `POST /api/v1/bugs/{id}/transition`, `/retests`, `/archive`, `/restore` |
| AI drafts | `POST /api/v1/ai/test-cases`, `POST /api/v1/ai/bug-report`; voice analysis uses `POST /api/v1/voice-analyses/analyze`, `POST/GET/PUT /api/v1/voice-analyses`, `/manage`, `/export`, and `POST /{analysis_id}/review` |
| Reports | Filtered `GET /api/v1/reports/summary` with optional details; `GET /api/v1/reports/export.csv` for summary, execution history, failed cases, bug summary, and voice analyses |

All resource endpoints must scope reads, writes, counts, and exports to the authenticated user's workspace. Never rely on an ID being hard to guess as authorization.

## 5. Data model proposal

| Entity | Important fields and relationships |
|---|---|
| `Workspace` | ID, unique name, description, storage (`main` for Default, otherwise `ws-<id>-<random>.sqlite3`), archived flag, created by/at (control database) |
| `WorkspaceMember` | Workspace ID, user ID, role (Manager, QA Tester, Viewer), added by/at; one row per user and workspace (control database) |
| `User` | ID, normalized unique email, password hash, account role (Admin or Member), active flag, last workspace ID, timestamps (control database) |
| `Session` | Token hash, user ID, selected workspace ID, CSRF token, idle and absolute expiry (control database) |
| `TestCase` | ID, workspace ID, module, scenario, title, description, preconditions, ordered steps, test data, expected/actual results, testing type, priority, status, archive state, timestamps |
| `TestExecution` | ID, test-case ID, immutable test-case snapshot, outcome (`Pass`, `Fail`, `Blocked`, `UTR`), required actual result, tester name, environment, evidence reference, optional observation/notes, server-generated UTC execution timestamp |
| `Bug` | Unique ID; project/module; title and description; reproduction context; expected/actual result and observation; severity, priority, lifecycle status and reproducibility; environment/evidence; optional test/execution links; reporter/assignee; resolution/retest fields; archive state and timestamps |
| `BugStatusHistory` | Append-only status transitions, actor, notes, and UTC timestamp |
| `BugRetest` | Append-only tester-entered result, actual result, observation, environment, evidence, optional test/execution links, and UTC timestamp |
| `BugExecutionLink` | Preserves the relationship between a bug and an initial failed execution or linked retest execution |
| `VoiceAnalysis` | Call metadata, business rules, optional explicitly retained raw transcript, structured analysis JSON, provider/review metadata, and timestamps; optional test-case reference |

QA entities below `User` have no workspace column: each workspace's QA tables live in that workspace's own database (§6, Phase 2), so ownership is the database a row is stored in. Use foreign keys and indexes for normalized email, test-case-to-execution history, and common status/severity filters. Enable SQLite foreign-key enforcement on every connection. Store timestamps consistently in UTC.

Voice analysis content is persisted only after an explicit save. The original transcript is omitted by default and stored only with an explicit retention choice; exact evidence excerpts remain in the saved analysis. Analysis exports omit the raw transcript. Optional linked test cases are validated for existence, but analysis never changes their execution status or actual result. A bug created from a saved finding stores its source analysis/finding IDs; a partial unique constraint and server-side validation prevent duplicate bug creation for that finding. The bug remains a Draft with Not Verified reproducibility and no fabricated actual result.

### Deletion and history

Test cases are archived rather than permanently deleted. Archived records remain readable, can be restored, and cannot receive new executions. Execution records are append-only and include a JSON snapshot of the relevant case fields. Recording an execution and updating the case's latest status/result happen in one SQLite transaction. Editing test-case details and saving generated cases must not reset that latest result. A new case starts as Not Executed with an empty actual result; only a tester-submitted completed execution may populate them.

For compatibility, the generator's existing `GET /api/v1/test-cases` remains an unpaginated list and its bulk-save route is unchanged. The management screen uses separate paginated/filterable and export routes. SQLite startup adds missing description, testing-type, updated-time, and archive columns to legacy test-case tables, then migrates the former Not Executed-only status constraint to allow the latest outcomes. The migration copies all existing records and timestamps; it does not drop test cases. Execution status, environment, and required fields are also constrained by validation and SQLite.

Evidence in this local sprint is a required text reference/description, not a file upload. Every completed outcome requires actual result, tester name, environment, and evidence; observations and execution notes are optional. Not Executed remains the initial case state and does not create a completed execution row.

### Bug lifecycle, history, and migration

The tracker reuses the existing SQLite `bug_reports` table so AI-generated reports remain visible. Startup adds the tracker fields and history/link tables, and rebuilds the bug table transactionally only when its status constraint must expand. Existing bug IDs and stored values, including legacy `Resolved` statuses, are copied rather than discarded. New workflow statuses are Draft, Open, In Progress, Fixed, Retest, Closed, and Reopened.

The normal transitions are Draft→Open→In Progress→Fixed→Retest→Closed; a Closed bug may be Reopened and a Reopened bug may return to In Progress. A legacy Resolved bug remains readable and can move to Retest or Reopened. Closing requires the latest recorded retest to be Pass with evidence. Failed retests append a history record and reopen the defect. A retest linked to an execution validates that the outcome and test case match; execution records are never changed. Archiving hides a bug from active lists and summary counts but preserves the bug, status history, retests, and execution links.

Manual bug creation uses `POST /api/v1/bugs/manual`; reviewed AI bug reports continue to use `POST /api/v1/bugs`. The tracker summary counts only non-archived database records. Open Bugs counts Open and Reopened; In Progress Bugs counts In Progress, Fixed, and Retest; Closed Bugs counts Closed. Bug list and export filters support query, module, severity, priority, status, assignee, and archive selection. Local development currently has no authentication or workspace isolation; bind services to loopback and use synthetic data.

## 6. Authentication and security design

**Implemented (Phase 1):**
- Admin-controlled accounts with roles Admin, QA Tester and Viewer. The first Admin is created with `python -m backend.app.manage create-user`; there is no public sign-up.
- Argon2id password hashing (`argon2-cffi`); policy of 12–128 characters, no email name, not overly repetitive. Unknown emails still cost one hash verification.
- Server-side sessions (`sessions` table) keyed by the SHA-256 of a random token held in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` via configuration). 2-hour idle and 12-hour absolute expiry; revoked on sign-out, password change, role change, deactivation and admin reset.
- Synchronizer CSRF token per session, required in `X-CSRF-Token` for POST/PUT/PATCH/DELETE.
- Sign-in throttling from `login_attempts` (5 failures per email or 20 per IP in 15 minutes → 429); `auth_events` audit log without secrets.
- Authorization in FastAPI dependencies applied at router inclusion (`security.py`): `qa_access` (all roles read; Admin/QA Tester write and run AI), `settings_access` (Admin writes) and `admin_access` (`/api/v1/users`). Only `/health`, sign-in and sign-out are public.
- CORS allows credentials only for explicit origins. API docs can be disabled with `QA_SMART_AI_API_DOCS=false`.
- Frontend: `AuthProvider` checks `/api/v1/auth/me` before loading any data; `apiFetch` sends cookies and the CSRF token; role-aware navigation and actions. The server remains the authority.
- Workspace isolation (FR-12) is implemented in Phase 2; see below.

**Implemented (Phase 2 — workspaces and data isolation):**
- **Two-level roles.** The account role (`users.role`) is Admin or Member. The workspace role (`workspace_members.role`) is Manager, QA Tester or Viewer. An Admin acts as Manager in every workspace, so Admins need no membership rows. A Member's effective role is their membership role in the selected workspace.
- **Control database.** The main SQLite file (`QA_SMART_AI_DATABASE_PATH`) holds `users`, `sessions`, `login_attempts`, `auth_events`, `workspaces`, `workspace_members` and `schema_migrations`. It also holds the Default workspace's QA tables (`workspaces.storage = 'main'`), so upgrading moves no records.
- **One database file per workspace.** Each new workspace's QA tables (test cases, executions, bugs and their history and links, voice analyses, settings) live in `<db folder>/workspaces/ws-<id>-<random>.sqlite3`. These tables have no `workspace_id` column, so no query can filter on the wrong workspace or forget the filter: isolation holds by construction in all nine modules. Per-workspace IDs (such as test-case IDs) and per-workspace settings follow from this without extra code. The file name carries a random suffix and is never reused: after a database restore, workspace IDs can be issued again, and a new workspace must never open an older workspace's leftover file.
- **Request binding, fail closed.** `WorkspaceIsolationMiddleware` marks every request "workspace required". The `workspace_principal` dependency (used by `qa_access` and `settings_access`) resolves the caller's workspace and binds that workspace's database path to a `ContextVar`. The value propagates into the synchronous endpoint's worker thread. `database.resolve_database_path()` raises `WorkspaceNotSelected` when a request reaches the store layer without that binding, so a new route that forgets authorization fails instead of reading the Default workspace.
- **Selection.** The selected workspace is stored on the server-side session (`sessions.workspace_id`); the client never sends a workspace ID with data requests. `POST /api/v1/workspaces/{id}/select` (CSRF-protected) changes it and also records `users.last_workspace_id` for the next sign-in. If the selected workspace becomes unavailable (membership removed, workspace archived), the next request falls back to the last-used or first accessible workspace. A user with none gets 403 "You have not been added to a workspace yet."
- **No enumeration.** A workspace the caller cannot access returns 404 on every workspace endpoint (select, members), the same as a workspace that does not exist.
- **Management API** (`workspace_routes.py`): list accessible workspaces; create, rename and archive (Admin); list, add, re-role and remove members (Admin or that workspace's Manager). Guards: names are unique; the Default workspace cannot be archived; the last Manager of a workspace cannot be demoted or removed. Membership changes invalidate the affected user's cached sessions, so they take effect on the next request. Workspace and membership changes are written to `auth_events`.
- **Versioned migrations** (`migrations.py`, table `schema_migrations`). v1 is the Phase 1 authentication schema; an existing Phase 1 database is recognised and recorded as v1. v2 creates `workspaces` and `workspace_members`, inserts the Default workspace (id 1), rebuilds `users` with the Admin/Member check and `last_workspace_id`, maps Phase 1 roles (Admin → Admin; QA Tester → Member + QA Tester in Default; Viewer → Member + Viewer in Default), adds `sessions.workspace_id` and clears sessions. Each migration runs in one `BEGIN IMMEDIATE` transaction with a `foreign_key_check` before commit. Before pending migrations run on a database that holds data, a consistent copy is taken with the SQLite backup API into `<db folder>/backups/`. `restore_backup` checks the backup's integrity and keeps a safety copy of the current file; `manage db-restore` refuses while the API port is listening.
- **Frontend.** `AuthProvider` exposes the current workspace, effective role and accessible workspaces. The header shows a **Workspace** switcher when two or more are available. The app tree is keyed by workspace ID, so switching remounts every page and no previous workspace's data stays on screen. The **Workspaces** page (Admins and Managers) creates workspaces and manages members; navigation and actions follow the effective role. The server remains the authority.
- **Production (Phase 3, implemented):** on PostgreSQL each workspace is a schema, selected per request through the connection's `search_path` (see §12).

**Design guidance (still applies):**

- Hash passwords using a maintained password-hashing implementation; choose concrete packages and safe parameters during implementation.
- Use backend-managed secure sessions or another documented authentication method; do not persist bearer credentials in browser local storage.
- If cookie-based authentication is chosen, set `HttpOnly`, `Secure` in deployed HTTPS environments, and an appropriate `SameSite` policy; implement CSRF defenses for state-changing requests.
- Normalize email addresses and return generic login errors that do not confirm account existence.
- Put secret keys, production database paths, and future provider API keys in environment configuration. Check in placeholders only; never commit live secrets.
- Validate lengths, formats, enums, and payload sizes on the server. Use parameterized SQL/ORM operations.
- Protect every record query and mutation with a workspace constraint; derive ownership from the authenticated identity rather than a trusted client-supplied workspace ID.
- Set CORS to explicitly configured origins. Add request rate limiting for authentication and, if introduced, paid AI operations.
- Do not log passwords, cookie/session values, API keys, or raw transcript contents. Return safe error details to the client.
- Treat transcript and user-generated text as untrusted data. Do not execute it, render it as unsanitized HTML, or treat it as system instructions.
- Keep mock AI in-process and deterministic; do not call an external service in mock mode.

## 7. AI provider and mock behavior

Mock is selected by default. The supported provider types are `mock` and `openai-compatible`. Provider credentials and base URL are read only from backend environment configuration (`LLM_API_KEY` and `LLM_BASE_URL`); model selection can use saved workspace settings or `LLM_MODEL`. Workspace settings may select a provider and model, but secrets are never persisted in the settings table or returned by the API. Unknown provider values or invalid provider configuration must produce a clear startup/request error, not silently return fake success.

Real provider requests require the workspace's explicit `allow_external_ai_calls` setting. Reading/saving settings and selecting a provider do not make a network request. The separate Test Connection operation is user-triggered and checks the configured provider's models endpoint; it must return sanitized errors. Mock mode makes no external requests. The Module 9 automated tests mock provider HTTP and made no paid/live provider calls.

The provider interface returns typed draft schemas:

- Test case: title, preconditions, ordered steps, expected result.
- Bug report: summary, reproduction steps, expected result, actual result, suggested severity.
- Voice transcript analysis: summary, observations, expected/actual results, suggested status, findings, exact transcript evidence, missing information, recommendations, and campaign-scoped validation checks.

The mock provider should produce predictable, clearly labeled output suitable for UI development and tests. For voice transcripts it conservatively returns Needs Review, does not infer a call outcome or defects, and only cites text actually present in the transcript. The UI must not imply that mock output is a genuine analysis. Future provider integration requires explicit user approval, configured credentials, timeout/error handling, privacy disclosure, and tests confirming that mock mode still makes no external calls. Provider-returned transcript quotes and timestamps are checked against the submitted text before persistence.

## 8. Reporting and metric rules

- Dashboard and Reports use the same reports API and aggregation over the existing test-case, execution, bug, and voice-analysis SQLite stores; report data is not duplicated into a new table.
- “Latest execution” means the greatest `(executed_at, execution_id)` per active case. Cases with no run are Not Executed. Archived cases do not contribute to active test-case status totals, but all their prior executions remain visible in historical reporting.
- Pass rate = latest Pass active cases / active cases with a completed latest execution × 100. Execution coverage = active cases with a matching recorded execution / active cases × 100. A zero denominator yields 0%.
- Historical execution totals and daily trends count run records independently from the latest status of each case. Filters affect metrics, charts, report details, and exports using the same filter values; fields are applied only to record types where they exist.
- Open Bugs counts Open and Reopened. In Progress Bugs counts In Progress, Fixed, and Retest. Closed Bugs counts Closed. Archived bugs are excluded.
- Voice suggested outcomes and review state are separate. Unverified AI suggestions have no tester-confirmed status and are never counted as confirmed Pass or Fail.
- `GET /api/v1/reports/summary` validates filters and supplies summary metrics, chart series, filter options, activity, and optionally detail rows. The dashboard uses the same endpoint. `GET /api/v1/reports/export.csv` generates one selected report with generation time and applied filters.
- CSV columns are explicit and formula-safe for values beginning with `=`, `+`, `-`, or `@`. Exclude evidence references, raw transcripts, transcript excerpts, and credentials from report exports by default. Browser print / Save PDF is a client-side printable view, not a server-generated PDF.

## 11. Settings and privacy preferences

The backend persists one validated workspace preference record in the existing SQLite database. `GET/PUT /api/v1/settings` reads and updates the record; `POST /api/v1/settings/reset` restores documented defaults without deleting QA entities. The provider connection test is a separate `POST /api/v1/settings/test-connection` action. Settings responses include the application version, database/API health, selected provider, and sanitized status only—never key values.

Workspace settings cover the display name, project/tester/language defaults, timezone/date format, QA form defaults, provider/model, external-call opt-in, transcript-retention consent, and report privacy preferences. The browser stores only the System/Light/Dark theme preference; it is not authoritative workspace data and contains no credentials.

Original transcript storage requires both `store_original_transcripts=true` in workspace settings and `save_transcript=true` for a specific saved analysis. New analysis remains unverified until a named tester review. Report and CSV privacy controls can hide names/evidence; sensitive columns are excluded from CSV by default. Reset changes only preferences, never tests, execution histories, bugs, analyses, or report data.

Settings are stored per workspace (Phase 2); only that workspace's Managers and Admins may change them. Until the HTTPS deployment (Phase 4) is done, keep local services on loopback; settings and real project data must not be exposed through a public deployment. Before deployment, add authentication/authorization, per-user or per-workspace isolation, HTTPS, secret management, and a deployment security review.

## 9. Local development and deployment assumptions

- Local development uses a Vite frontend server and a FastAPI/Uvicorn backend with a local SQLite database.
- Keep local database files and environment files out of version control; provide an example environment file with non-secret placeholders.
- **Production database: PostgreSQL (Phase 3).** See §12. SQLite remains the zero-setup default for local development; both engines run the same store code.

## 12. Database engines, operations and concurrency (Phase 3)

**Engine selection.** `QA_SMART_AI_DATABASE_URL=postgresql://…` selects PostgreSQL; otherwise the SQLite file `QA_SMART_AI_DATABASE_PATH` is used. `database.py` resolves a *target* for every connection: a `Path` (SQLite) or a `PgTarget(url, schema)` (PostgreSQL). The stores do not know which engine they run on.

**PostgreSQL layout and isolation.**
- `public` holds the control data: users, sessions, workspaces, workspace_members, auth_events, login_attempts and schema_migrations.
- Each workspace has its own schema: `ws_default` for the Default workspace (storage `main`), and `ws_<id>_<random>` for the others. The name is derived from the workspace's storage name and validated against a strict pattern.
- Every pooled connection is given `search_path` = exactly one schema. A workspace connection therefore cannot name account tables or another workspace's tables: PostgreSQL reports them as nonexistent. That is the same isolation-by-construction as one SQLite file per workspace, now enforced by the database server.
- Workspace schemas and tables are created on first use, under a transaction-scoped advisory lock, so several API processes never race on DDL.
- Column types deliberately mirror SQLite: ISO-8601 text timestamps, 0/1 integer flags and JSON stored as text. Both engines therefore return identical values, and data copies between them without conversion. Generated keys use `GENERATED BY DEFAULT AS IDENTITY`.

**Dialect adapter (`pg.py`).** It gives the stores a connection that behaves like `sqlite3.Connection`:
- **Transactions:** implicit for writes, autocommit otherwise. `with connection:` commits or rolls back.
- **Rows:** read by name or position, case-insensitively; for a duplicated column name, the first column wins.
- **IDs and errors:** `lastrowid` comes from `RETURNING`. Constraint violations are raised as `sqlite3.IntegrityError`, and connection failures as `sqlite3.OperationalError`, so route code is unchanged.
- **Translated SQL:**
  - `?` → `%s` (literal `%` escaped)
  - `LIKE` → `ILIKE` (SQLite's LIKE is case-insensitive)
  - `x = ? COLLATE NOCASE` → `lower(x) = lower(?)`
  - `ORDER BY x COLLATE NOCASE` → `lower(x)`
  - `json_extract(c,'$.k')` → `jsonb_extract_path_text(c::jsonb,'k')`
  - `IS [NOT] ?` → `IS [NOT] DISTINCT FROM`
  - `CURRENT_TIMESTAMP` → the same text format SQLite produces
- **Locking:** `BEGIN IMMEDIATE` (SQLite's writer serialisation) becomes a per-schema transaction advisory lock.
- **Values:** booleans are bound as 0/1, and `numeric` results are returned as floats.

**Connection pooling.** There is one `psycopg_pool` pool per API process (`QA_SMART_AI_PG_POOL_MAX`, default 20). Some store operations read through a second connection while still holding the first. So when the pool is exhausted for more than 0.25 s, a short-lived extra connection is opened instead of waiting, which avoids a pool deadlock under load. The pool opens a warm minimum (`QA_SMART_AI_PG_POOL_MIN`, default 10) before first use, because growing one connection at a time made a burst of requests wait.

**Concurrency.** PostgreSQL removes SQLite's single-writer lock: concurrent writes no longer queue behind one database file. Hot paths avoid holding one pooled connection while taking another (test-case creation reads back after releasing its connection), and rows are read without per-access overhead. One API process met the 20-user target locally (final-qa-report §P3). On Linux (Render) more processes can be added for headroom. On Windows, Uvicorn's multi-worker mode is not used: workers sharing one listening socket miss accept wake-ups, so requests stall until another connection arrives (diagnosed in Phase 3; also seen with the Proactor loop). The 5-second in-process session cache means a revocation reaches other processes within 5 seconds (documented since Phase 1).

**Migrations.** The control-schema migrations share version numbers across engines (v1 authentication, v2 workspaces). On PostgreSQL, DDL is transactional, so each run applies all pending versions in one transaction under the DDL advisory lock.

**Backup and restore (`db_ops.py`, `manage db-backup | db-restore`).**
- Backups are full: every workspace is included, with a manifest of SHA-256 checksums and per-table row counts.
- **SQLite:** a folder of consistent copies (SQLite backup API) of the main file and every workspace file.
- **PostgreSQL:** a `pg_dump` custom-format archive of the whole database, checked with `pg_restore --list` when written.
- Restore:
  1. Verifies the backup against its manifest (and SQLite's integrity check).
  2. Takes a full safety backup of the current data.
  3. Restores. SQLite pages are written into the live files through the backup API. PostgreSQL schemas are emptied and the archive is loaded with `pg_restore --single-transaction`; if loading fails, the safety backup is loaded back automatically.
  4. Checks the row counts against the manifest.
- The CLI refuses to restore while the API port is open.

**SQLite → PostgreSQL import (`manage db-import-sqlite`).**
1. Takes a consistent copy of the main file and every workspace file, and upgrades that copy with the app's own SQLite migrations. The source is only read; its SHA-256 is checked before and after.
2. Refuses unless the target has no user data.
3. Writes the control tables and every workspace schema in one PostgreSQL transaction and resets the identity sequences.
4. Verifies every table by row count and an order-independent content fingerprint.
5. Does not copy sessions, so users sign in again with their existing passwords.
- Deployment must use HTTPS, a production-grade server setup, restricted origins, persistent database storage, backups, and secret management.
- No production hosting target, public-registration policy, or AI provider is selected in this planning phase.

## 10. Proposed technology and quality tools

| Area | Proposed choice |
|---|---|
| UI | React, Vite, Tailwind CSS, TypeScript |
| API | Python, FastAPI, Pydantic, Uvicorn |
| Persistence | SQLite; use either `sqlite3` directly or a small ORM/migration layer after reviewing team familiarity |
| Backend tests | pytest and FastAPI's test client; add HTTPX if required by the selected FastAPI test setup |
| Frontend tests | Vitest and React Testing Library; browser-level tests can use Playwright if available and justified |
| Formatting/lint | Standard Python formatter/linter and ESLint/TypeScript checks, selected and pinned when scaffolding begins |

These are proposed implementation dependencies, not installed or added during phase 1.

## 13. Production deployment (Phase 4, prepared; not yet deployed)

**Topology.**
- **Vercel** hosts the static React build. It proxies `/api/*`, `/health` and `/health/ready` to the **Render** web service.
- Render runs FastAPI with uvicorn, 2 workers, behind Render's HTTPS proxy, with `--proxy-headers`.
- Render talks to **Render PostgreSQL 17** over the private network with TLS (`sslmode=require`). The database accepts no internet connections (`ipAllowList: []`).
- The browser sees one origin, so the session cookie is first-party (`Secure; HttpOnly; SameSite=Lax`) and credentialed CORS is unnecessary.
- Configuration as code: `render.yaml`, `frontend/vercel.json`, `frontend/.env.production` (`VITE_API_BASE_URL=` empty), `.github/workflows/ci.yml`. Render deploys `main` only after CI passes (`autoDeployTrigger: checksPass`).

**Production mode (`QA_SMART_AI_ENV=production`, `production.py`).** At startup the API refuses to run unless:
- the database is PostgreSQL with `sslmode` require, verify-ca or verify-full (a URL without `sslmode` gets `require` added);
- cookies are `Secure` with `SameSite` lax or strict;
- the API docs are disabled;
- `QA_SMART_AI_ALLOWED_ORIGINS` lists HTTPS origins only;
- no real AI provider is set without a key;
- any bootstrap Admin settings are complete and the password meets the policy.

A misconfigured deploy therefore fails its health check, and Render keeps the previous version live.

**HTTP security headers.**
- **API, every response:** `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. `Cache-Control: no-store` on `/api/*`.
- **API, production only:** HSTS and `Content-Security-Policy: default-src 'none'`.
- **Site (Vercel):** a strict CSP (`default-src 'self'`; no inline scripts or styles, no `eval`, `frame-ancestors 'none'`, `upgrade-insecure-requests`), plus HSTS, `nosniff`, `DENY`, `Referrer-Policy` and `Permissions-Policy`. Hashed assets are `immutable` and `index.html` is `no-cache`.
- The frontend's `apiFetch` reads every response body immediately (P4-D1). Browsers keep a `no-store` request open until its body is read, which could otherwise exhaust HTTP/1.1 connections.

**Health, logging, bootstrap.**
- **Health:**
  - `GET /health`: liveness.
  - `GET /health/ready`: the database is reachable and migrated; `503` with no details otherwise. It is Render's `healthCheckPath`.
- **Logging:** the `qa_smart_ai` logger writes the startup summary (database URL without its password), bootstrap notices and readiness failures to stdout. Level: `QA_SMART_AI_LOG_LEVEL`.
- **First Admin:** `QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL` and `_PASSWORD` (Render secrets) create the first Admin only when no account exists. A password change is forced at first sign-in, and the variables are removed afterwards. This is needed because the host may offer no shell for `manage create-user`.

**Secrets.**
- The database URL is injected by Render (`fromDatabase`). Bootstrap credentials and any future `LLM_API_KEY` are dashboard-only (`sync: false`).
- `deploy/check_config.py` (run in CI) fails if a secret value appears in the configuration or in any file Git would publish, if the ignore rules miss databases, backups, keys or environment files, or if `render.yaml` and `vercel.json` disagree.

**Backups and rollback.**
- Render paid PostgreSQL provides daily backups and point-in-time recovery. `manage db-backup` adds full verified archives.
- Vercel and Render keep previous deployments for instant rollback.
- Database changes are not rolled back by a code rollback, so migrations must stay backward-compatible (expand, then contract).
- See DEPLOYMENT.md.
