# QA Smart AI — Implementation Plan: Production Readiness

**Status:** Decisions D1–D7 answered (see §2). **Phase 1 (authentication and user management) is implemented locally and awaiting review**; Phases 2–5 are not started. Each phase needs your approval before work starts.
**Date:** 2026-11-27
**Inputs:** PRD.md (FR-01, FR-12, FR-14, non-functional security, §8 open decisions), architecture.md (§6 security design, §7 AI provider, §9 deployment assumptions), final-qa-report.md (current limitations and performance evidence).

## 1. Where the project stands

- All nine modules work for a single local user; 476 end-to-end checks and 146 backend / 43 frontend tests are in place.
- **Not implemented:** login, sessions, workspace ownership, HTTPS, a multi-user database, and real-AI use. The app is safe only on loopback with non-confidential data.
- Performance evidence (qa-evidence/results/perf-*.json): 1, 5 and 10 concurrent users meet the latency target; 20 users do not in the default single-process SQLite setup.

## 2. Decisions needed from you before implementation

**Your answers (2026-11-27):** D1 admin-controlled registration · D2 roles Admin, QA Tester, Viewer · D3 one shared team workspace initially · D4/D7 Vercel frontend and Render backend (recommended: Vercel rewrite `/api/*` → Render so cookies stay first-party) · D5 PostgreSQL in production · D6 OpenAI, with Mock AI the default until live use is approved · plus HTTPS, secure credential storage, RBAC, and at least 20 concurrent users.


These come from the PRD's open-decision table and change the design, so they should be settled first.

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Who can create accounts? | Open self-registration · invitation by an admin · approval queue | Invitation-only for any shared deployment; self-registration only for local use |
| D2 | Roles | Single "member" role (PRD MVP) · add QA Lead/Admin | Start with member + one admin flag for invitations and settings; no granular roles |
| D3 | Workspaces | Single workspace (PRD MVP) · multiple workspaces per install | Build the data model with a `workspace_id` everywhere, but ship with one workspace |
| D4 | Hosting topology | Frontend and API on the same origin · separate origins | Same origin (API behind the same host), so secure cookies with `SameSite=Lax` and simple CSRF work |
| D5 | Database | Stay on SQLite (single small team) · move to PostgreSQL | PostgreSQL for any shared deployment; SQLite stays the local/dev default |
| D6 | AI provider | Which OpenAI-compatible provider, model, region, data-processing terms, monthly budget | Decide before enabling; keep Mock AI default; real calls opt-in per workspace (already built) |
| D7 | Hosting target and owner | Cloud VM, PaaS, on-premises; who operates backups and updates | Needed before Phase 4 |

## 3. Phased plan

### Phase 1 — Authentication (FR-01) — **implemented locally, awaiting review**
**Goal:** every API endpoint except `/health`, login and registration requires a signed-in user.
- Add `users` (email unique and normalised, password hash, created_at, is_admin, is_active) and `sessions` (random token stored hashed, user_id, expires_at, last_seen) tables.
- Hash passwords with a maintained library (Argon2id via `argon2-cffi`, or bcrypt). Enforce a documented password policy. Return generic login errors.
- Endpoints already specified in architecture.md: `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.
- Session cookie: `HttpOnly`, `Secure` (when on HTTPS), `SameSite=Lax`, short idle timeout plus an absolute lifetime. **No tokens in localStorage** (architecture §6).
- CSRF protection for state-changing requests (double-submit token or `SameSite` plus Origin check, chosen with D4).
- Rate-limit login and registration (for example 5 attempts per minute per IP and account).
- Frontend: login/registration pages, an auth context, redirect to login on 401, and sign-out in the header.
- **Tests:** unit tests for hashing and policy; API tests that every protected route returns 401 when signed out; brute-force limiter; E2E sign-up, sign-in and sign-out.
- **Estimate:** 4–6 working days.

### Phase 2 — Workspace isolation (FR-12) — **implemented locally, awaiting review**
*As built:* one database file per workspace (the Default workspace stays in the main file) instead of a `workspace_id` column on every table, so a forgotten filter cannot leak records; two-level roles (Admin/Member plus Manager/QA Tester/Viewer per workspace); only Admins create workspaces; versioned migrations with automatic backup and a restore command. See architecture.md §6 and final-qa-report.md §P2. The steps below are the original plan, kept for comparison.

**Goal:** no query, write, count or export can see another workspace's records.
- Add `workspaces` and `workspace_members`; add `workspace_id` to test_cases, test_executions, bug_reports, bug_retests, bug_status_history, bug_execution_links, voice_analyses and workspace_settings.
- Change `workspace_settings` from a single row (`settings_id = 1`) to one row per workspace.
- Derive the workspace from the session, **never** from a client-supplied ID (architecture §6). Put the filter in the store layer so every route inherits it.
- Make IDs unique per workspace (for example test-case IDs), as the duplicate-ID rules require.
- **Existing data migration:** create one "Default workspace", assign all current records and the first admin user to it, in one transaction, after an automatic backup copy of the database file. Your project database is never modified without that backup and your go-ahead.
- **Tests:** a cross-workspace suite in which a second user tries to read, update, archive, export and report on the first user's records by ID, search and filters; every attempt must fail (404, never data). Re-run all 476 E2E checks signed in.
- **Estimate:** 5–8 working days. This is the largest change because it touches every store.

### Phase 3 — Database migration and operations (D5) — **implemented locally (Option B, PostgreSQL), awaiting review**

**As built:**
- PostgreSQL is selected with `QA_SMART_AI_DATABASE_URL`; SQLite remains the local default.
- A dialect adapter (`pg.py`) lets the existing store code run unchanged on both engines.
- Each workspace is a PostgreSQL schema, and every connection is limited to one schema.
- Migrations are versioned and share version numbers across engines. Alembic was not adopted, which avoided a second migration system.
- `manage db-backup` and `db-restore` produce and restore full, verified backups on both engines.
- `manage db-import-sqlite` performs a verified one-time move of existing data.
- The API runs with several Uvicorn workers and a connection pool.
- Details: architecture.md §12. Results: final-qa-report.md §P3.

The original plan below is kept for comparison.

**Goal:** a schema that can be versioned and a database that supports several users.
- Introduce versioned migrations (Alembic) and replace the current "create/alter on connect" startup code with explicit migrations, keeping a one-time importer for existing SQLite files.
- Option A, stay on SQLite for a small single-team install: enable WAL mode (already available as an opt-in, `QA_SMART_AI_SQLITE_JOURNAL_MODE=WAL`), add scheduled backups using SQLite's online backup API, and keep one API process. Measured: WAL + 4 workers reached 66 requests/s at 20 users, with only the summary p95 (1,056 ms) over target.
- Option B, PostgreSQL (recommended for shared use): port the queries (they are plain SQL, plus `json_extract` → `->>` and window functions, which PostgreSQL supports), use a connection pool, and run several API workers. This removes SQLite's single-writer limit.
- Reports at scale: if teams grow, add an indexed summary table or cached aggregates invalidated on write, so the summary no longer recomputes from every row (the remaining cause of the 20-user latency miss).
- **Tests:** migration up/down on copies of real-shaped data; row counts and checksums before and after; full regression on the target database; load matrix at 1/5/10/20/50 users.
- **Estimate:** Option A 2–3 days; Option B 6–9 days.

### Phase 4 — HTTPS and deployment — **prepared and tested locally, awaiting approval to create services and deploy**

**As built:**
- `render.yaml`: private PostgreSQL 17 on a paid plan with backups, the API with a readiness health check, and deploy-after-CI.
- `frontend/vercel.json`: the `/api` proxy and a strict CSP with HSTS and the other headers.
- Production mode in the API: refuses unsafe settings, TLS to the database, first-Admin bootstrap, logging.
- GitHub CI and Dependabot, plus `deploy/check_config.py` (configuration and secret check) and `deploy/smoke_test.py`.
- Verified end to end on a local production simulation. See DEPLOYMENT.md and final-qa-report.md §P4.

The original plan below is kept for comparison.

**Goal:** a secure, repeatable deployment (requires D4 and D7).
- Serve the built frontend and the API from one origin behind a reverse proxy (Caddy or nginx) with automatic TLS certificates; redirect HTTP to HTTPS; HSTS; secure headers (CSP, X-Content-Type-Options, frame-ancestors).
- Run the API with a production process manager (uvicorn/gunicorn workers on Linux), never the Vite dev server.
- Secrets (session signing key, database URL, `LLM_API_KEY`) come from the host's secret manager or protected environment files, never from the repository; rotate on staff changes.
- Restrict CORS to the production origin; keep request-size limits; structured logs without passwords, cookies, keys or transcripts.
- Backups: daily database backup with tested restore; documented retention.
- **Tests:** TLS and header scan; security review checklist (architecture §6); a smoke E2E run against the deployed URL using synthetic data; a restore drill.
- **Estimate:** 3–5 days, plus hosting setup time that depends on D7.

### Phase 5 — Real AI integration (D6, FR-14)
**Goal:** use a real provider safely and within budget. The provider interface, consent gating and connection test already exist.
- Confirm the provider, model, region and data-processing terms. Configure `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` on the server only (never in the UI).
- Add per-workspace usage limits (requests per day and a monthly spend cap), with clear errors when reached and no silent Mock fallback.
- Add a redaction step before sending text (emails, phone numbers, account numbers) and keep the current rule that transcripts are untrusted data.
- Log provider latency and errors; set timeouts and retries with backoff; keep drafts labelled unverified until a tester reviews them.
- **Tests:** contract tests against recorded provider responses; prompt-injection and schema-violation cases (already covered for Mock); a small, budget-capped live test with synthetic data **only after your written approval**.
- **Estimate:** 3–4 days after D6 is decided.

## 4. Suggested order and checkpoints

1. Settle D1–D7 (one short review).
2. Phase 1 → your review → Phase 2 → your review. Together these make the app safe for more than one person.
3. Phase 3 (Option A or B per D5) → Phase 4 → a pre-launch security review.
4. Phase 5 can run in parallel with Phase 4 once D6 is decided.

Each phase ends with the full regression (unit, API, E2E on Edge/Chrome/Firefox/WebKit, accessibility, load matrix), evidence stored in `qa-evidence/`, and a stop for your approval. No commit, push or deployment happens without your explicit go-ahead.

## 5. Risks

| Risk | Mitigation |
|---|---|
| A missed workspace filter leaks data between workspaces | Filters enforced in the store layer; a dedicated cross-workspace test suite; code review checklist |
| Data loss while migrating existing records | Automatic backup before any migration; dry run on a copy; row-count and checksum verification |
| Session or CSRF mistakes | Same-origin hosting; well-reviewed libraries; security tests for 401/403 and CSRF rejection |
| Real-AI cost or data exposure | Explicit opt-in (built), spend caps, redaction, provider terms reviewed before enabling |
| SQLite limits under team use | WAL plus backups for small teams; PostgreSQL for shared deployments |
