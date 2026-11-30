# QA Smart AI

QA Smart AI is a web workspace for software QA teams:
- AI-assisted drafting of test cases and bug reports;
- test-case management and execution history;
- bug tracking with retests;
- review of voice-agent call transcripts;
- database-backed dashboards and reports.

It is multi-user, with sign-in, roles and separate workspaces.

**Stack:** React 19 + Vite + TypeScript + Tailwind CSS 4 (frontend); FastAPI + Uvicorn on Python 3.12 (backend); SQLite (default) or PostgreSQL.

## Status

**Version 0.1.0: complete and tested locally** (2026-11-30).
- **Modules:** all nine are implemented, together with authentication and roles, workspaces with data isolation, PostgreSQL support, and full backup and restore.
- **AI:** Mock AI is the default; no external AI service is called unless you configure one.
- **Hosting:** the app runs on your own computer (localhost). It is **not deployed online**. The configuration for a later deployment (Render + Vercel) is prepared and documented in [DEPLOYMENT.md](DEPLOYMENT.md), but no hosting service has been created.
- **Test results:** see [final-qa-report.md](final-qa-report.md).

## Features

| # | Module | What it does |
|---|---|---|
| 1 | **Dashboard** | Live totals for test cases, pass/fail, executions and open bugs; execution chart; recent activity; links to drill-downs. |
| 2 | **AI Test Case Generator** | Turn a feature description and acceptance criteria into 1–20 editable test-case drafts; regenerate, copy, export CSV, or save into Test Cases. |
| 3 | **AI Bug Report Generator** | Turn issue details (and optional evidence) into a structured bug report draft with suggested severity and priority; edit, copy, export, or save into the Bug Tracker. |
| 4 | **Test Cases** | Create, edit, search, filter, archive and restore test cases; IDs unique regardless of case; CSV export of every matching record. |
| 5 | **Test Execution** | Record Pass / Fail / Blocked / UTR with actual result, tester, environment and evidence. Every run is kept as immutable history with a snapshot of the case. |
| 6 | **Bug Tracker** | Lifecycle Draft → Open → In Progress → Fixed → Retest → Closed (and Reopened). Evidence-backed retests, status history, links to failed executions, archive/restore, CSV export. |
| 7 | **Voice Agent Analyzer** | Review call transcripts (English, Hindi, Hinglish, Telugu) against business rules. Cites exact transcript lines; reviewer verification; raw transcript not stored unless you opt in; findings become bug drafts. |
| 8 | **Reports** | Filtered metrics, charts and detail tables for tests, executions, bugs and voice analyses; CSV exports (formula-safe, privacy options); Print / Save PDF. |
| 9 | **Settings** | Per-workspace defaults (project, tester, environment, priorities, time zone, date format), AI provider choice and consent, privacy options, system information. Theme: System / Light / Dark. |

**Across the app:**
- **Accounts:** sign-in with Argon2id-hashed passwords, server-side sessions, CSRF protection and lockout after repeated failures. Accounts are created by an Admin; there is no public sign-up.
- **Roles:** account Admin or Member, plus a per-workspace role (Manager, QA Tester or Viewer). The UI and the server enforce the same rules.
- **Workspaces:** each team's data is fully separated (a separate database file on SQLite, a separate schema on PostgreSQL), with a header switcher.
- **Data safety:** test cases and bugs are archived, never deleted; execution history is immutable.
- **Databases:** SQLite with no setup, or PostgreSQL for teams and up to 20 concurrent users. Versioned migrations with automatic backups; full, verified backup and restore.
- **Accessibility and layout:** keyboard and screen-reader labels, responsive layout down to phone width, light and dark themes.

## Open the existing local environment (this computer)

The project's local environment runs three services on this computer:

| Service | Address |
|---|---|
| **Website** | **http://127.0.0.1:5183/** |
| API | http://127.0.0.1:8120 (health: http://127.0.0.1:8120/health/ready) |
| PostgreSQL (local test server) | 127.0.0.1:55432, database `qa_review_phase3` |

**Start everything** (after a restart of the computer, or whenever the website shows `ERR_CONNECTION_REFUSED`). From the project folder in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File qa-evidence\scripts\start-local.ps1
```

- **Order:** it starts PostgreSQL, then the API, then the website, and skips anything already running.
- **Recovery:** after an unclean shutdown, PostgreSQL may need a few minutes to recover; the script waits.
- **Data:** it **never deletes, recreates or reseeds data**.
- **Result:** at the end it prints `Website : HTTP 200` and the link to open.

**Then open http://127.0.0.1:5183/** and sign in.
- **Use `127.0.0.1`, not `localhost`:** the website talks to the API at `127.0.0.1`, and the browser only sends the sign-in cookie when both use the same host name. On `localhost` the sign-in will not stick.

**Stop everything:**

```powershell
powershell -ExecutionPolicy Bypass -File qa-evidence\scripts\stop-local.ps1
```

**Accounts:**
- Use your own accounts.
- The local test accounts' passwords are in the git-ignored `qa-evidence/review-accounts.local.json` (the file exists only on this computer). They are `review.admin@example.test` (Admin), plus `review.manager@`, `review.tester@` and `review.viewer@example.test`.

The local PostgreSQL server is a portable copy under `%LOCALAPPDATA%\qa-smart-ai\postgres`, not part of the repository. On another computer, use the quick start below; it needs no database server.

## Quick start (Windows)

**Prerequisites:**
- Python 3.12;
- Node.js 22 or newer (tested with 24);
- Git.

Run all commands from the project folder in PowerShell.

**1. Get the code**

```powershell
git clone https://github.com/nagunagu12/qa-smart-ai.git
cd qa-smart-ai
```

The repository is private, so you need to be invited as a collaborator.

**2. Backend: install once**

```powershell
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
```

`requirements.txt` is the runtime only. `requirements-dev.txt` adds the test tools.

**3. Create the first Admin account (once)**

```powershell
.\backend\.venv\Scripts\python.exe -m backend.app.manage create-user --email you@yourcompany.com --name "Your Name" --role Admin
```

- The password is typed at a hidden prompt. It needs 12–128 characters and must not contain your email name.
- Data is stored in `backend\qa_smart_ai.db`, which is created automatically and git-ignored.

The project uses the same addresses everywhere: the **website on port 5183** and the **API on port 8120**.

**4. Start the API** (terminal 1, project folder)

```powershell
$env:QA_SMART_AI_ALLOWED_ORIGINS = "http://127.0.0.1:5183,http://localhost:5183"
.\backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8120
```

Check it at http://127.0.0.1:8120/health; http://127.0.0.1:8120/health/ready also checks the database.

**5. Start the website** (terminal 2)

```powershell
cd frontend
npm.cmd install
$env:VITE_API_BASE_URL = "http://127.0.0.1:8120"
npm.cmd run dev -- --host 127.0.0.1 --port 5183 --strictPort
```

Open **http://127.0.0.1:5183/** and sign in with the Admin account. The header shows **API connected** when the backend is running.
- **Use `127.0.0.1`, not `localhost`:** the sign-in cookie needs the same host name as the API.
- **`ERR_CONNECTION_REFUSED`** means the website or API isn't running in its terminal.

**6. Add your team**
- **Users page:** add each person with a temporary password, an account role, a first workspace and a workspace role. Each person sets their own password at first sign-in.
- **Workspaces page:** create workspaces for separate teams or projects.

**Stopping and restarting:** press `Ctrl+C` in both terminals. Data stays in the database file, so the next start continues where you left off.

## Configuration

The backend reads environment variables; set them in the API's terminal before starting it, for example:

```powershell
$env:QA_SMART_AI_DATABASE_PATH = "D:\qa-data\qa.db"
```

`.env.example` lists them all with safe defaults.

| Variable | Default | Purpose |
|---|---|---|
| `QA_SMART_AI_DATABASE_PATH` | `backend\qa_smart_ai.db` | SQLite database file |
| `QA_SMART_AI_DATABASE_URL` | empty (use SQLite) | PostgreSQL URL; see [PostgreSQL](#postgresql-optional) |
| `QA_SMART_AI_ALLOWED_ORIGINS` | built-in default `http://localhost:5173,http://127.0.0.1:5173`; **set it to `http://127.0.0.1:5183,http://localhost:5183`** (as in step 4 and the startup scripts) | Website origins allowed to call the API (no wildcards; HTTPS required for non-local hosts) |
| `QA_SMART_AI_SESSION_IDLE_MINUTES` / `_MAX_HOURS` | `120` / `12` | Session expiry |
| `QA_SMART_AI_COOKIE_SECURE` | `false` | Set `true` when served over HTTPS |
| `QA_SMART_AI_API_DOCS` | `true` | Interactive API docs at `/docs` (turn off on public servers) |
| `AI_PROVIDER`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | `mock` | Optional OpenAI-compatible provider; see [AI providers](#ai-providers) |

The frontend's `frontend\.env.example` documents `VITE_API_BASE_URL`. Set it to `http://127.0.0.1:8120`, as in step 5 and the startup scripts; the built-in fallback when it is unset is `http://127.0.0.1:8000`. **Never put passwords or keys in any `.env.example` file or in `VITE_*` variables.**

## Run the tests

```powershell
# Backend (SQLite), from the project folder
.\backend\.venv\Scripts\python.exe -m pytest backend\tests

# Frontend, from the frontend folder (always via npm test on Windows)
npm.cmd test
npm.cmd run build
```

- **Backend on PostgreSQL:** set `QA_SMART_AI_TEST_DATABASE_URL` to a server URL whose user may create databases. Each run uses its own new database and drops it afterwards.
- **Browser tests:** the end-to-end, cross-browser, accessibility, load and production-simulation tooling is in `qa-evidence/scripts/`; see `qa-evidence/README.md`. All of it uses synthetic data.
- **Before every push:** run `.\backend\.venv\Scripts\python.exe deploy\check_config.py`. It confirms that no password, key, database or other sensitive file would be committed.
- **GitHub Actions** (`.github/workflows/ci.yml`) runs the backend tests on SQLite and PostgreSQL 17, the frontend tests and build, and that check on every push.

## Accounts, roles and sign-in

Registration is **admin-controlled**: there is no public sign-up, and no account exists until an Admin creates one (step 3 above, then the **Users** page).

| Level | Role | Can do |
|---|---|---|
| Account | **Admin** | Everything in every workspace (acts as Manager), plus the Users page and creating, renaming and archiving workspaces. |
| Account | **Member** | Only the workspaces they have been added to, with the role given in each. |
| Workspace | **Manager** | All QA work in that workspace, plus its Settings and its members (add, change role, remove). |
| Workspace | **QA Tester** | All QA work: create, edit, archive, execute, track bugs, analyse transcripts, run AI drafts. Settings are read-only. |
| Workspace | **Viewer** | Read-only: view, filter, report and export. Write actions are hidden and rejected by the server. |

**Security:**
- Passwords are hashed with Argon2id. Sessions use an `HttpOnly`, `SameSite=Lax` cookie; only a hash of the session token is stored.
- Every state-changing request needs a per-session CSRF token.
- Sessions end after 2 hours idle or 12 hours in total, and on sign-out, password change, role change, deactivation or password reset.
- Sign-in errors are generic. Five failures per account (or 20 per IP) in 15 minutes lock sign-in temporarily.
- At least one active Admin always remains.

**Command line** (useful when no Admin can sign in):

```powershell
.\backend\.venv\Scripts\python.exe -m backend.app.manage list-users
.\backend\.venv\Scripts\python.exe -m backend.app.manage create-workspace --name "Mobile QA"
.\backend\.venv\Scripts\python.exe -m backend.app.manage add-member --workspace-id 2 --email tester@yourcompany.com --role "QA Tester"
```

## Workspaces

- **Create:** Admins create workspaces on the **Workspaces** page. Names are unique.
- **Members:** Admins and the workspace's Managers add existing accounts by email with a role. Every workspace keeps at least one Manager.
- **Switch:** use the header's **Workspace** selector. The choice is stored with your session and remembered at the next sign-in.
- **Isolation:** test cases, executions, bugs, voice analyses, reports, exports and settings belong to one workspace. A workspace you are not a member of is not listed, and its ID answers "not found".
- **Archive:** an archived workspace keeps its records and can be restored. Workspaces are never deleted; the Default workspace cannot be archived.

## Database, migrations and backups

- **Migrations:** schema changes are numbered migrations (`schema_migrations`), applied automatically at start-up, each in one transaction.
  - Before any migration touches a database that already has data, a backup is written to `<database folder>\backups\`.
- **Full backup and restore:**
  ```powershell
  .\backend\.venv\Scripts\python.exe -m backend.app.manage db-status
  .\backend\.venv\Scripts\python.exe -m backend.app.manage db-backup
  .\backend\.venv\Scripts\python.exe -m backend.app.manage db-restore --backup <backup folder, file or .dump>   # stop the API first
  ```
  - **Contents:** a backup covers all accounts and every workspace, with SHA-256 checksums and row counts.
  - **Restore:** checks the backup, saves the current data first, verifies the row counts, and refuses while the API is running.
- **Storage:** on SQLite, workspaces other than Default keep their data in `<database folder>\workspaces\`, and full backups include those files. Backups are git-ignored; keep copies somewhere safe.

## PostgreSQL (optional)

Use PostgreSQL for teams or many concurrent users. Set the URL before starting the API:

```powershell
$env:QA_SMART_AI_DATABASE_URL = "postgresql://<user>:<password>@<host>:5432/<database>"
```

- **Layout:** accounts are in schema `public`, and each workspace has its own schema. Every connection can see only one workspace's schema. Tables are created automatically.
- **Moving existing SQLite data** (the target database must be empty and the API stopped):
  ```powershell
  .\backend\.venv\Scripts\python.exe -m backend.app.manage db-import-sqlite --source backend\qa_smart_ai.db
  ```
  - The import reads only a copy of the source and writes everything in one transaction.
  - It verifies every table, and passwords keep working.
- **Backups** need the PostgreSQL client tools (`pg_dump` and `pg_restore`, on `PATH` or in `QA_SMART_AI_PG_BIN`).
- **Concurrency:** on Windows, run one API process (`--workers` misbehaves on Windows). One process on PostgreSQL met the 20-concurrent-user target in testing.

## AI providers

Mock AI is the default. It is deterministic, clearly labelled, and never makes network calls.

To use an OpenAI-compatible service, set the key **only in the API's environment**, never in source control, Settings or the frontend:

```powershell
$env:LLM_API_KEY = "<your provider key>"
$env:LLM_BASE_URL = "https://api.openai.com/v1"
$env:LLM_MODEL = "<model name>"
```

Then select **OpenAI-compatible** in Settings and explicitly allow external calls. Submitted text may be sent to the provider and may cost money. **Test Connection** is a separate, explicit request.

## Module details

### AI Test Case Generator
- **Inputs:** a feature name, description or user story, acceptance criteria, testing type, and a count (1–20).
- **Drafts** can be edited, regenerated, copied, exported to CSV (formula-safe) or saved.
- Saved cases start as **Not Executed** with an empty actual result.
- **API:** `POST /api/v1/ai/test-cases/generate`, `POST /api/v1/test-cases/bulk`.

### AI Bug Report Generator
- **Inputs:** project, module, environment, description, steps, expected and actual results; optional evidence, Load ID and Campaign ID.
- **Status:** reports stay **Draft / Not Verified** until reviewed. *Reproducible* needs evidence. Nothing is saved automatically.
- **API:** `POST /api/v1/ai/bug-reports/generate`, `POST /api/v1/bugs`.

### Test Cases
- **List:** paginated (up to 100 per page), with search and module, type, priority and status filters. Export covers every matching record.
- **Editing:** IDs are fixed after creation. Archive and restore keep the execution history.
- **API:** `GET /api/v1/test-cases/manage`, `GET /api/v1/test-cases/export`, `POST /api/v1/test-cases`, `GET`/`PUT /api/v1/test-cases/{id}`, `POST …/{id}/archive` and `…/restore`.

### Test Execution
- **Every outcome** requires an actual result, tester, environment and evidence reference; the server sets the UTC time.
- **Retests** add new history records. The latest result updates the case, and earlier runs stay unchanged.
- **API:** `POST`/`GET /api/v1/test-cases/{id}/executions`, `GET /api/v1/executions/manage`, `GET /api/v1/executions/export`.

### Bug Tracker
- **IDs** are generated by the server.
- **Closing** needs a passing retest with evidence; a failed retest reopens the bug. Links to failed executions are validated, and history is append-only.
- **API:** `GET /api/v1/bugs/summary`, `/manage`, `/export`; `POST /api/v1/bugs/manual`; `GET`/`PUT /api/v1/bugs/{id}`; `POST …/{id}/transition`, `…/retests`, `…/archive`, `…/restore`.

### Voice Agent Analyzer
- **Input** is text transcripts only (no audio).
- **Mock mode** returns a conservative *Needs Review* draft that cites only lines that exist.
- **Review:** records stay **Unverified** until a named tester verifies them.
- **Privacy:** the raw transcript is not stored unless you opt in, and exports never include it.
- **Links:** an analysis can link to a test case without changing its result. A finding can become one bug draft (duplicates are blocked).
- **API:** `POST /api/v1/voice-analyses/analyze`, `POST /api/v1/voice-analyses`, `GET …/manage`, `GET`/`PUT …/{id}`, `POST …/{id}/review`, `GET …/export`.

### Reports
- **Pass rate** = latest Pass ÷ active cases with a completed latest run. **Coverage** = active cases with any run ÷ active cases.
- **Filters:** project, module, dates, statuses, severity, priority, tester and environment. Failed-test cards drill down.
- **CSV exports** list the filters applied and omit evidence and raw transcripts by default. **Print / Save PDF** uses the browser.
- **API:** `GET /api/v1/reports/summary`, `GET /api/v1/reports/export.csv`.

### Settings
- **Per-workspace defaults** for forms and reports, privacy options, and the AI provider with explicit consent for external calls.
- **Transcript storage** needs both the workspace setting and per-analysis consent.
- **Reset** restores the defaults without deleting any records.
- **API:** `GET`/`PUT /api/v1/settings`, `POST /api/v1/settings/reset`, `POST /api/v1/settings/test-connection`.

## Project structure

```
backend/app/        FastAPI application: routes, stores, auth, workspaces, database adapters, manage CLI
backend/tests/      pytest suites (run on SQLite and PostgreSQL)
frontend/src/       React application (features/<module>, lib/)
deploy/             configuration/secret check, smoke test, local Vercel simulator
qa-evidence/        README + scripts/ (browser, API, load and simulation tooling); data stays local
.github/            CI workflow and Dependabot
render.yaml, frontend/vercel.json   prepared hosting configuration (not deployed)
```

## Documentation

- [PRD.md](PRD.md): product requirements and acceptance criteria.
- [architecture.md](architecture.md): design, security, data model, database engines and deployment architecture.
- [test-plan.md](test-plan.md): acceptance, security, privacy and quality checks.
- [final-qa-report.md](final-qa-report.md): test results for every phase, defects and limitations.
- [tasks.md](tasks.md): delivery status by phase.
- [implementation-plan.md](implementation-plan.md): production-readiness plan and decisions.
- [DEPLOYMENT.md](DEPLOYMENT.md): optional online deployment (Render + Vercel), costs, backups and rollback (prepared, not executed).

## Known limitations

- **Not deployed online.** It runs on localhost. Keep the services on `127.0.0.1` unless you follow DEPLOYMENT.md (HTTPS, secure cookies, production mode).
- **No self-service password reset by email, and no MFA or SSO.** Admins reset passwords.
- **One selected workspace per browser session:** all tabs switch together.
- **Workspaces** can be archived but not deleted, and records cannot be moved between workspaces.
- **Evidence** is a text reference (no file uploads). PDF output uses the browser's Print / Save PDF.
- **Real AI providers** have been tested only with mocked connections. No live provider call was made.
- **On Windows, run one API process.** On SQLite the 20-concurrent-user target is not met; use PostgreSQL for teams.
- **Not tested:** real Safari, physical mobile devices and manual screen-reader use.
- **Build warning:** Vite reports a non-blocking large-bundle advisory.
