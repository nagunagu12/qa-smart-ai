# QA Smart AI — Test Plan

**Status:** Phase 1 authentication and user management complete; results in `final-qa-report.md` §A; awaiting user approval
**Phase:** Defect fixing and final regression after all nine modules; awaiting approval

## 1. Purpose

Verify that each MVP workflow meets the product requirements, workspace data remains private, mock AI does not call an external provider, and the application is usable across supported screen sizes and themes.

## 2. Test scope

### Included

- Frontend forms, navigation, empty/error states, responsive layout, and theme behavior.
- FastAPI request validation, authentication, workspace authorization, domain rules, and errors.
- SQLite persistence, constraints, dashboard/report calculations, and execution history.
- Mock AI output schemas, user review/save behavior, and transcript privacy.
- CSV content correctness and spreadsheet-formula safety.
- Settings validation/persistence, provider-secret protection, external-call consent, transcript-retention consent, and reset safety.
- Documented local setup and automated test commands.

### Excluded from the initial MVP

- Real-provider/model quality, provider availability, prompt-injection defense for a real external model, and AI cost/latency tests.
- Audio recording, speech recognition, browser/device farms, and integrations not in the PRD.
- Production penetration testing, formal compliance certification, and load tests beyond the stated local target.

## 3. Test levels and tools

| Level | Purpose | Proposed approach |
|---|---|---|
| Unit | Verify business rules and parsing/formatting helpers | pytest; Vitest |
| API/integration | Verify endpoints, database behavior, validation, and authorization | FastAPI test client; temporary SQLite database; HTTPX if needed by the chosen setup |
| UI/component | Verify forms, accessible states, theme, and API error presentation | React Testing Library and Vitest |
| End-to-end | Verify high-value user journeys in a real browser | Playwright, if included during implementation |
| Manual | Verify mobile layout, accessibility details, setup clarity, and product acceptance | Keyboard/screen-size checks and human review |

Exact dependency versions and test commands are selected when the application is scaffolded. Use isolated test data; never point tests at a user's real database.

## 4. Test data and environment

- Use a temporary database per test run with foreign-key enforcement enabled.
- Create at least two workspaces and users in authorization tests to check cross-workspace access.
- Use clearly fake emails and deterministic mock AI responses.
- Use transcripts containing unique marker text to detect accidental persistence or logging.
- Test boundary cases: empty input, over-limit input, invalid enums, missing records, duplicate normalized email, and empty exports.
- Do not use real credentials, real customer transcripts, or paid-provider keys in automated tests.

## 5. Acceptance test cases

### Authentication and workspace isolation

| ID | Scenario | Expected result |
|---|---|---|
| AUTH-01 | Register with a valid email/password | Account is created; response never contains a password or hash |
| AUTH-02 | Register an email that already exists, including a case/normalization variant | Request is rejected safely; only one account exists |
| AUTH-03 | Sign in with an incorrect password or unknown email | Generic authentication error; no indication that the email exists |
| AUTH-04 | Request protected workspace data without an authenticated session | Access is denied |
| AUTH-05 | User A requests, changes, or exports User B's workspace records | Access is denied or no foreign records are disclosed; no mutation occurs |
| AUTH-06 | Sign out, then reuse the old session | Session is invalidated and protected access is denied |

### Workspaces and data isolation — Phase 2 checks

Automated in `backend/tests/test_workspaces.py` (pytest) and `qa-evidence/scripts/ui/e2e-workspace.js` (Playwright, all four browsers). Every check uses synthetic data on a fresh isolated database.

| ID | Scenario | Expected result |
|---|---|---|
| WS-MIG-01 | Start the new code on a Phase 1 database with records and users | Backup written first; Default workspace created; every QA record unchanged (fingerprint); roles mapped Admin → Admin, QA Tester/Viewer → Member + same role in Default; old sessions ended |
| WS-MIG-02 | Run migrations again; restore a backup; restore a corrupt file | No change and no new backup; restore brings back the earlier schema and records with a safety copy; corrupt backup refused |
| WS-ISO-01 | Workspace B lists, gets, updates, archives, transitions, executes, exports and reports on workspace A's records by ID, search and filter, in all nine modules | Lists and reports exclude them; direct IDs answer 404; nothing in A changes |
| WS-ISO-02 | Same test-case ID and different settings in two workspaces | Both allowed and independent |
| WS-ISO-03 | Writes in a new workspace | Stored in its own file; the main database's QA tables are unchanged |
| WS-SEC-01 | A Member selects, lists or reads members of a workspace they do not belong to | Not listed; every such request answers 404 (no enumeration) |
| WS-SEC-02 | Account with no workspace calls a QA endpoint | 403, no data; UI shows "No workspace access yet" |
| WS-SEC-03 | Select a workspace without the CSRF token | 403; selection unchanged |
| WS-SEC-04 | A route reaches the store layer without being bound to a workspace | Request fails (fail closed); Default data is never returned |
| WS-ROLE-01 | One Member is QA Tester in A and Viewer in B | Can write in A; in B the UI hides writes and the server returns 403 |
| WS-ROLE-02 | Manager manages members, tries to create a workspace, open Users or manage another workspace | Members of own workspace editable; create → 403; Users hidden and 403; other workspace 404 |
| WS-ROLE-03 | QA Tester or Viewer manages members; last Manager demoted or removed | 403; last-Manager change refused with 409 |
| WS-ROLE-04 | Member is removed while signed in | Next request no longer reaches that workspace; session falls back to another accessible one |
| WS-UI-01 | Switch workspace from the header | Test Cases, Dashboard, Reports and CSV show only the selected workspace's data |
| WS-UI-02 | Archive a workspace | Hidden from the switcher, cannot be selected (409), records kept; Admin can restore it; Default cannot be archived |
| WS-UI-03 | Workspaces page and switcher accessibility | No serious or critical axe-core WCAG 2.1 A/AA violations |

### Database engines, backup and concurrency — Phase 3 checks

Backend tests run twice: once on SQLite, and once with `QA_SMART_AI_TEST_DATABASE_URL` pointing at the local PostgreSQL test server, where each run uses its own new database, emptied before every test. Browser suites, API checks and load tests run with `ENGINE=postgres` (`qa-evidence/scripts/engine.sh`). Each suite then gets a fresh PostgreSQL database and 4 API workers.

| ID | Scenario | Expected result |
|---|---|---|
| DB-01 | Full backend suite on PostgreSQL | Same results as SQLite; only tests that inspect SQLite files directly are skipped, and they have PostgreSQL equivalents |
| DB-02 | SQL dialect translation (placeholders, case-insensitive search and filters, JSON fields, null-safe comparison, literal `%`) | Exact expected PostgreSQL text |
| DB-03 | Workspace connection queries account tables or another workspace's tables | Database reports them as nonexistent |
| DB-04 | Import a SQLite installation (two workspaces, every module, settings) into PostgreSQL | Every table verified; every module's export, the summaries and settings are identical through the API; passwords work; source files byte-identical |
| DB-05 | Import into a PostgreSQL database that already has data | Refused; target unchanged |
| DB-06 | Full backup → add records and a workspace → restore (both engines) | Data identical to backup time; later workspace gone; safety backup written; row counts match the manifest |
| DB-07 | Restore a tampered backup (both engines) | Refused; data unchanged |
| DB-08 | Restore while the API port is open | Refused |
| DB-09 | 20 threads write 100 test cases and 100 executions concurrently (PostgreSQL) | No errors, nothing lost or duplicated |
| DB-10 | Project database copy imported into an isolated PostgreSQL database | Records verified; original file's SHA-256 unchanged |
| LOAD-01..03 | 1, 5, 10 and 20 concurrent users on PostgreSQL with 4 API workers | 0 errors, no lost writes, p95 < 1,000 ms for every request type |

### Production deployment — Phase 4 checks

Automated in `backend/tests/test_production.py` (both engines), `deploy/check_config.py` (CI), `deploy/smoke_test.py` (against a live or simulated site), and the browser suites run against the local production simulation (`qa-evidence/scripts/prodsim-regression.sh`: the HTTPS front with the real `vercel.json`, the production-mode API and PostgreSQL over TLS).

| ID | Scenario | Expected result |
|---|---|---|
| PROD-01 | Start the API in production mode with each unsafe setting (SQLite; no or weak `sslmode`; insecure cookies; SameSite=None; docs on; no or HTTP origins; wildcard origin; real AI without key; half or weak bootstrap settings) | Refuses to start; the problem is named without secret values |
| PROD-02 | Production database URL without `sslmode` | `sslmode=require` added; stricter modes kept; the API's connections show TLS in `pg_stat_ssl` |
| PROD-03 | Response headers | `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy` always; `no-store` on API data; HSTS and deny-all CSP in production |
| PROD-04 | Session cookie in production | `Secure; HttpOnly; SameSite=Lax; Path=/` |
| PROD-05 | `/health/ready` | 200 when the database is reachable and migrated; 503 without host or credential details otherwise |
| PROD-06 | First-Admin bootstrap | Created once, with a forced password change, only when no account exists; weak password refused |
| PROD-07 | Logs | Startup summary shows the database without its password; no secrets |
| PROD-08 | Configuration and secret check | `render.yaml` ↔ `vercel.json` consistent; no secret values; ignore rules cover databases, backups, keys and env files; no credentials in files Git would publish; planted fake keys are caught |
| PROD-09 | Git history already pushed | No credentials, local secrets, database or env files |
| PROD-10 | Smoke test (simulation now, live site after deployment) | CSP, HSTS, caching, readiness through the proxy, 401 without a session, foreign origin refused, generic errors, docs off, cookie flags, CSRF and sign-out; HTTP→HTTPS on the live site |
| PROD-11 | Every browser suite against the production simulation (4 browsers) | Same results as development, with no CSP violations or console errors |

### Dashboard

| ID | Scenario | Expected result |
|---|---|---|
| DASH-01 | Open an empty workspace | Empty state is clear; counts show zero without fabricated activity |
| DASH-02 | Add cases with no runs, then with pass/fail/blocked runs | Counts follow the latest-run-per-active-case rule; unrun cases are reported separately |
| DASH-03 | Add bugs with every severity/status | Open counts include Open and In Progress only; severity counts agree with the selected definition |
| DASH-04 | Read the dashboard as a different workspace user | Only that workspace's counts are shown |

### Test cases and execution history

| ID | Scenario | Expected result |
|---|---|---|
| CASE-01 | Create a case with all required fields | Case appears with a stable identifier and saved values |
| CASE-02 | Submit a missing title or invalid field | Clear validation error; invalid record is not saved |
| CASE-03 | Search, edit, and archive a case | Results and details match the change; archived case is not treated as active |
| RUN-01 | Record passed, failed, and blocked runs for a case | Every run is saved with tester/time/note and displayed in history |
| RUN-02 | Record a second run with a different result | First result remains unchanged; latest-result summary updates deterministically |
| RUN-03 | Run a missing/archived case | Clear not-found or invalid-state error; no orphan execution is created |
| RUN-04 | Archive a case with execution history | Historical execution remains readable with its test snapshot |

### Bug tracking

| ID | Scenario | Expected result |
|---|---|---|
| BUG-01 | Create a bug with each allowed severity | Values are accepted and shown with a non-color text label |
| BUG-02 | Submit an invalid severity or status | Server rejects the value; invalid data is not persisted |
| BUG-03 | Filter by severity and status | Every returned row matches both active filters |
| BUG-04 | Resolve, close, and reopen a bug | Status changes are saved; open dashboard totals update per the PRD rule |
| BUG-05 | Access a bug from another workspace | No foreign record is returned or modified |

### AI Bug Report Generator — sprint checks

| ID | Scenario | Expected result |
|---|---|---|
| BGR-01 | Submit valid project/module, environment, issue details, and optional evidence/IDs | A schema-valid, clearly labeled mock report is generated |
| BGR-02 | Submit blank required values, an invalid environment, extra fields, or over-limit content | API returns validation errors; no report is saved |
| BGR-03 | Generate with or without evidence | New report stays Draft and Not Verified; generation alone does not persist it |
| BGR-04 | Review and edit report fields, severity, priority, and status | Allowed values are editable and the saved record contains the reviewed values |
| BGR-05 | Mark a report Reproducible without evidence | UI blocks the save and API validation rejects it |
| BGR-06 | Add evidence and explicitly select Reproducible | Save succeeds with the user-selected reproducibility and evidence |
| BGR-07 | Copy, regenerate, and export a report | Clipboard reflects current edits; regenerate requests a new draft; CSV includes every report field |
| BGR-08 | Export a title beginning with a spreadsheet formula character | CSV quotes the cell and neutralizes the formula prefix |
| BGR-09 | Use an unsupported provider or a mocked configured-provider response | Unsupported configuration fails clearly; configured provider output is validated and the key is not exposed |
| BGR-10 | Save a reviewed report and list saved reports | SQLite returns the same edited fields and IDs |

### AI drafts and transcript privacy

| ID | Scenario | Expected result |
|---|---|---|
| AI-01 | Generate test cases using the mock provider | Output conforms to the draft schema, is visibly marked mock, and causes no external request |
| AI-02 | Generate a bug report using the mock provider | Required draft fields and suggested severity are present; user can edit before saving |
| AI-03 | Analyze a text transcript using the mock provider | Conservative call summary, observations, campaign-scoped checks, and evidence are returned and visibly marked mock |
| AI-04 | Submit blank or over-limit AI input | Helpful validation appears; provider is not called |
| AI-05 | Analyze transcript text containing instruction-like content | Input is treated as untrusted content; it cannot change authorization, trigger tools, or cause code/HTML execution |
| AI-06 | Analyze without selecting save, then inspect database/log output | Raw transcript marker is not persisted or emitted in application logs |
| AI-07 | Change fields in a generated draft and explicitly save | The user-approved edited values—not an unreviewed alternate—are saved |
| AI-08 | Configure an unsupported provider value | Configuration/request fails clearly; application does not silently pretend a real provider or mock succeeded |

### AI Test Case Generator — sprint checks

| ID | Scenario | Expected result |
|---|---|---|
| GEN-01 | Submit a valid feature name, description, criteria, type, and case count in mock mode | Requested number of valid drafts is returned, visibly marked as mock, with unique IDs |
| GEN-02 | Submit blank/whitespace values, unsupported type, extra fields, or counts outside 1–20 | API returns a validation error and does not report success |
| GEN-03 | Review generated fields | All eleven requested fields are present; Actual Result is empty and Status is Not Executed |
| GEN-04 | Edit draft text and priority, then save | Edited values are saved and returned from SQLite; IDs and duplicate handling are deterministic |
| GEN-05 | Attempt to save a non-empty Actual Result or a different execution Status | API rejects the request; an untested result cannot be recorded by the generator |
| GEN-06 | Copy, regenerate, and export a draft | Clipboard contains reviewed fields; regenerate issues a new request; CSV includes every required column |
| GEN-07 | Export a field beginning with `=`, `+`, `-`, or `@` | CSV quotes the cell and neutralizes the spreadsheet formula prefix |
| GEN-08 | Configure an OpenAI-compatible provider with a mocked HTTP response | Request uses the configured model and server-side authorization; no live provider call occurs in tests; output is validated |
| GEN-09 | Configure a missing key, unknown provider, insecure remote HTTP URL, provider failure, or malformed response | Clear API error is returned; the server does not silently switch to mock output or expose the key |
| GEN-10 | Open local frontend and preflight a JSON POST to the generator | Only configured local origins are allowed and required JSON headers/method are accepted |

### Test Cases Management — Module 4 checks

| ID | Scenario | Expected result |
|---|---|---|
| CASE-M-01 | Open the Test Cases page with saved AI-generated cases | Every explicitly saved case appears with its description, testing type, priority, status, and timestamps |
| CASE-M-02 | Create a case with missing required values or an invalid enum | The API rejects it; the UI presents the error and no invalid record is stored |
| CASE-M-03 | Create IDs that differ only by letter case | The second create is rejected as a duplicate |
| CASE-M-04 | Create or edit case details | Editable fields persist in SQLite; an unexecuted case remains blank/Not Executed and editing never resets an existing latest result |
| CASE-M-05 | Attempt to set Actual Result or an execution outcome through case create/edit | API validation rejects the supplied execution values |
| CASE-M-06 | Search and combine module, testing-type, priority, and status filters | Only matching cases appear; literal search characters are treated as text |
| CASE-M-07 | Navigate between pages and export with active filters | Page results are bounded; CSV includes every matching row, not only the current page |
| CASE-M-08 | View a case, cancel archive, confirm archive, restore, and request a missing ID | Details are complete; cancel has no effect; archive retains the case; restore makes it active again; missing IDs return a clear 404 |
| CASE-M-09 | Start with the previous SQLite schema and records | Schema upgrades in place and preserves IDs, existing fields, and created timestamps |
| CASE-M-10 | Refresh the page or restart the backend after saving | Saved cases remain available from SQLite |
| CASE-M-11 | Use the management page at mobile width and in both themes | Actions and key fields remain accessible without changing the existing dashboard theme behavior |
| CASE-M-12 | Archive and restore a case | Confirmation is required; no permanent deletion occurs and active/archived filters show the correct records |

### Test Execution — Module 5 checks

| ID | Scenario | Expected result |
|---|---|---|
| RUN-01 | Record Pass, Fail, Blocked, and UTR with actual result, tester, environment, and evidence | Each tester-entered outcome is accepted, timestamped in UTC, and shown in history |
| RUN-02 | Omit/blank actual result, tester, environment, or evidence; submit Not Executed as an outcome | API rejects the request; latest case result stays unchanged and no history row is added |
| RUN-03 | Record Pass → Fail → Pass for the same case | All runs and their snapshots remain immutable; the case shows only the latest status/result |
| RUN-04 | Edit test-case details after a run | The case edits persist; the execution's saved title/steps/data snapshot stays unchanged |
| RUN-05 | Start an execution | The selected case's preconditions, steps, test data, and expected result are shown before recording |
| RUN-06 | Search/filter history by case, tester, status, and environment; paginate and export | Results match all selected filters; export contains all matching history, not only the current page |
| RUN-07 | Archive a case with history, attempt another run, then restore it | New run is rejected while archived; prior history stays readable; restore preserves the latest result |
| RUN-08 | Refresh the frontend or restart the backend after multiple runs | Every execution and latest case outcome remains available from SQLite |
| RUN-09 | Include spreadsheet formula prefixes in execution text and export | CSV cells are escaped safely; no credential or uploaded evidence file is included |

### Bug Tracker — Module 6 checks

| ID | Scenario | Expected result |
|---|---|---|
| BUG-M6-01 | Open the tracker with persisted bugs | Summary cards match non-archived SQLite records; no hardcoded counts are shown |
| BUG-M6-02 | Create, view, edit, archive, and restore a synthetic bug | A unique server-generated ID is assigned; edits persist; archived history is retained and restore returns it to the active list |
| BUG-M6-03 | Search, filter by module/severity/priority/status/assignee, paginate, and export | Results match active filters; CSV contains all matching rows and is safely escaped |
| BUG-M6-04 | Transition through Draft/Open/In Progress/Fixed/Retest | Only allowed transitions succeed and every change appends a timestamped history event |
| BUG-M6-05 | Attempt to close without a passing retest or with a retest lacking evidence | API rejects the close; the bug remains in its existing workflow state |
| BUG-M6-06 | Record a passing retest with evidence, then close | Retest is append-only; explicit close succeeds only after the passing evidence is recorded |
| BUG-M6-07 | Record a failed retest | The retest is preserved and the bug automatically reopens; previous runs/history are unchanged |
| BUG-M6-08 | File a bug from a failed execution | Test case/execution links and tester-entered actual result/evidence are prefilled and saved; mismatched, missing, or non-failed execution links are rejected |
| BUG-M6-09 | Save an AI-generated bug report | It appears in the tracker as Draft/Not Verified unless the user explicitly reviewed different allowed values; AI does not invent actual result, evidence, or reproducibility |
| BUG-M6-10 | Upgrade a legacy bug database containing saved records and `Resolved` status | Existing IDs and values remain; legacy status remains readable; new history/link tables are available |
| BUG-M6-11 | Refresh the page or restart the backend after changes | Bug, history, retests, archive state, and execution links persist |
| BUG-M6-12 | Use the tracker at mobile width and in light/dark mode | Core data/actions remain usable and the existing design/theme is preserved |

### Voice Agent Analyzer — Module 7 checks

| ID | Scenario | Expected result |
|---|---|---|
| VOICE-01 | Submit valid synthetic call metadata, campaign rules, supported language, and transcript | A clearly labeled mock draft is returned as Unverified; no external request is made |
| VOICE-02 | Submit a missing required field, unsupported language, extra property, invalid duration, or oversized transcript | The API rejects the request with validation errors and does not create an analysis |
| VOICE-03 | Use rules that require only selected voice checks, explicitly mark another check optional, and omit a third | Only the required checks are In Scope; optional/out-of-scope checks are Not Required/Not Applicable; unspecified checks are not assumed required |
| VOICE-04 | Include timestamped and untimestamped synthetic transcript lines | Evidence quotes match exact input text; timestamps are shown only when present and line numbers correspond to input |
| VOICE-05 | Analyze transcript text containing instruction-like content | It is handled as untrusted text and cannot change the user-supplied campaign rules |
| VOICE-06 | Save without opting in to raw transcript retention, then retrieve and export | The original transcript is absent from stored record/export; saved evidence excerpts remain available |
| VOICE-07 | Explicitly opt in to transcript retention | The saved record identifies retention and returns the transcript only from the authorized local analysis record |
| VOICE-08 | Edit observations, expected/actual results, suggested status, severity, priority, or finding fields | Edits persist after saving; changing a verified analysis resets it to Unverified |
| VOICE-09 | Mark an analysis verified without saving or without a reviewer name | Verification is unavailable; a saved analysis can be verified only by a named tester |
| VOICE-10 | Link a valid saved test case to an analysis | Link is shown and persisted; the case's execution status and actual result remain unchanged |
| VOICE-11 | Create a bug draft from a saved finding | Draft has source analysis/finding IDs, blank actual result, Draft status, and Not Verified reproducibility |
| VOICE-12 | Create a second bug from the same analysis finding, including a concurrent request | Duplicate creation is rejected; the original bug and its source link remain intact |
| VOICE-13 | Search/filter by project, campaign, call ID, and suggested status; paginate and export | Results match filters; CSV is formula-safe and excludes the original transcript |
| VOICE-14 | Refresh and restart the API using an isolated test database | Saved analyses, review state, and linked bug IDs persist; project database records remain untouched |
| VOICE-15 | Open the analyzer in mobile width and light/dark mode | Labels, results, table, and primary actions remain usable without changing the existing dashboard design |

### Reports, exports, themes, and UI

| ID | Scenario | Expected result |
|---|---|---|
| REPORT-01 | Load an empty isolated database | All metrics are zero, charts/tables show useful empty states, no division by zero occurs |
| REPORT-02 | Seed active cases with latest Pass, Fail, Blocked, UTR, Other, and Not Executed outcomes | Status cards, distribution chart, module summary, and case table match the latest execution per active case |
| REPORT-03 | Record Pass→Fail→Pass for one case | Current status counts use the latest Pass; historical execution count and trend retain all three runs |
| REPORT-04 | Archive a case with execution history | Active totals exclude the case; historical execution report retains its prior runs and marks it archived |
| REPORT-05 | Click the dashboard Failed tests card | Reports applies `test_status=Fail`; the current failed-case list matches its failed count and the same filter scope |
| REPORT-06 | Apply module, date, status, severity, priority, tester, and environment filters | Applicable metrics, charts, tables, generated-filter metadata, and CSV link use the same selected filters |
| REPORT-07 | Compare bug metrics/charts and retest details with saved bug records | Severity/status distributions and linked retest records match persisted bugs |
| REPORT-08 | Compare verified and unverified voice analyses | Unverified AI suggestions have no tester-confirmed result; verified records show the tester-confirmed status |
| REPORT-09 | Export consolidated, execution, failed-case, bug, and voice reports | CSV includes generation time and applied filters, and records match the selected report/filter scope |
| REPORT-10 | Export sensitive synthetic evidence markers and transcript content | Evidence references, raw transcripts, and transcript excerpts are excluded by default |
| REPORT-11 | Export text beginning with `=`, `+`, `-`, or `@` | Cells are escaped safely for spreadsheet use |
| REPORT-12 | Use Print / Save PDF | Browser print view hides navigation and filter controls while retaining report content |
| REPORT-13 | Click dashboard summary cards | Correct Reports view opens with the corresponding status filter |
| REPORT-14 | Export populated and empty report selections | Valid CSV has readable headers and correct rows, or a clear empty report |
| UI-01 | First visit with light and dark operating-system preference | Initial theme follows system preference |
| UI-02 | Change theme and reload | Selected preference remains; auth secrets are not stored in local storage |
| UI-03 | Navigate core flows using keyboard only | Controls have labels, visible focus, and sensible order; actions remain usable |
| UI-04 | Use core screens at 360px and desktop width | No essential data/action is inaccessible due to horizontal overflow |
| UI-05 | Trigger loading, empty, validation, server-error, and permission-denied states | Each state is understandable and does not present failure as success |

## 6. Non-functional verification

- **Performance:** seed up to 10,000 test cases and 10,000 bugs; measure representative dashboard and common list API requests locally. Target p95 under one second as specified in the PRD, excluding startup/network delay. Record machine and dataset details.
- **Accessibility:** check keyboard-only flows, visible focus, semantic labels/headings, status announcements where needed, contrast, and non-color cues. Automated accessibility tooling supports, but does not replace, human checks.
- **Security:** check protected endpoints, cross-workspace IDs/filters/exports, generic login errors, input bounds, safe SQL usage, session invalidation, restrictive CORS configuration, safe CSV escaping, and sensitive-data logging.
- **Privacy:** confirm mock mode makes no external request and transcript text is not retained by default.
- **Reliability:** check foreign-key constraints, transaction rollback on failed writes, and preservation of execution history.

## 7. Exit criteria

- All PRD acceptance criteria have passing automated tests or a recorded manual verification.
- No open critical/high-severity defect affects authentication, workspace isolation, data loss, transcript privacy, or report correctness.
- Frontend tests, backend tests, lint, formatting, and type checks pass using documented project commands.
- Documented clean setup succeeds on a supported developer environment.
- Any known limitation or deferred issue is recorded in the README/release notes and reviewed with the user.

## 8. Defect handling

Record each defect with a concise title, reproducible steps, expected/actual behavior, environment, severity, and relevant sanitized logs. Do not place passwords, session values, real transcripts, or API keys in screenshots or defect reports.

## 9. Settings verification — Module 9

| Area | Verification |
|---|---|
| Workspace defaults | Save valid settings; reject invalid enum, empty required fields, and unsupported timezone; confirm persistence after reread. |
| Reset | Reset preferences through the API and UI confirmation flow; confirm saved test cases, executions, bugs, analyses, and report data are unchanged. |
| AI privacy | Confirm Mock is the default and makes no network call; ensure provider selection/save alone makes no call; exercise Test Connection only with mocked HTTP in automated tests. |
| Secret handling | Configure test-only backend environment values and assert API/status responses do not contain the credential; do not log or return the key. |
| Transcript retention | Verify default-off; require both workspace retention preference and per-analysis consent before the original transcript is persisted. |
| Theme | Exercise System/Light/Dark selection and browser-local persistence separately from backend workspace settings. |
| Defaults and reports | Verify saved QA defaults are consumed by applicable forms; confirm privacy options affect reports/CSV as configured. |
| System status | Confirm application version, backend health, database connectivity, selected provider, and sanitized provider configuration are actual values. |

Manual/browser end-to-end verification is intentionally pending user approval of Module 9. Use a separate database with synthetic records; do not test against confidential project data.

## 10. Automated regression verification

- Module 9 complete backend regression suite: **126 passed**; frontend suite: **42 passed**.
- Final E2E phase: backend **128 passed**, frontend **43 passed**; browser E2E 76/76, layout/dark mode 29/29, API checks 24/25, restart persistence passed.
- Authentication phase: backend **181 passed** (35 security tests: all 50 operations protected, cookie flags, CSRF, rate limits, expiry, forced password change, role × endpoint matrix, last-Admin guard, hashed storage, audit hygiene, session cache). Frontend **52 passed**. Browser suite `qa-evidence/scripts/ui/e2e-auth.js` (17 cases) passed on Edge, Chrome, Firefox and WebKit; all existing browser suites now run signed in. Load with auth: 1/5/10 pass, 20 fails LOAD-03.
- Performance phase: load matrix at 1/5/10/20 users on a fixed synthetic seed (`qa-evidence/scripts/perf-matrix.sh`), criteria unchanged (0 errors, no lost writes, p95 < 1,000 ms per request type): 1/5/10 pass, 20 fails LOAD-03. Post-change regression E2E 76/76, extended 26/26, API 25/25, persistence 2/2; backend **146 passed**, frontend **43 passed**. Evidence in `qa-evidence/`.
- Defect-fixing and final regression phase: backend **138 passed**, frontend **43 passed**. 476 end-to-end checks across Edge, Chrome, Firefox and WebKit (functional, responsive/dark mode, extended, API, load, persistence): 475 passed, 1 failed (LOAD-03 latency target under 20 concurrent clients), 0 blocked. Automated accessibility uses axe-core (WCAG 2.1 A/AA). Load testing uses 20 concurrent clients with mixed reads and writes. Not-executed areas and full results are in `final-qa-report.md`.
- TypeScript check and Vite production build: **passed**. A non-blocking large-bundle advisory remains.
- `npm audit`: **0 vulnerabilities**. Backend `pip check`: no broken requirements. A Python package CVE scan was not run.
- Local review checks: frontend, `/health`, and `/api/v1/settings` returned HTTP 200; the API reported Mock AI and database connectivity. The response contained no credential; CORS preflight allowed only the explicit review origin. A new session-local SQLite database was used.
- Mock AI Test Connection returned success with an explicit “No external connection was made” result.
- No live external AI-provider request or browser end-to-end test was performed for Module 9; the provider connection test uses mocked HTTP in automated tests.
- Existing pytest model-collection and upstream Starlette/AnyIO deprecation warnings remain.
- Resumed-session live API round-trip against the isolated review API (synthetic data): 19/19 checks passed for persistence, validation, AI gating, reset safety, and secret exclusion.
- Windows note: run Vitest from a path with an uppercase drive letter (`C:\...`). Starting it from a lowercase `c:\...` working directory makes every test file fail with `Cannot read properties of undefined (reading 'config')`, a known Vite/Vitest Windows path-casing problem unrelated to application code.
- Final end-to-end testing was performed after user approval (see `final-qa-report.md`).
- Manual-review website: `http://127.0.0.1:5183/`; API health: `http://127.0.0.1:8120/health`.

- Module 8 full backend regression tests: **113 passed**. Existing pytest collection and Starlette/AnyIO deprecation warnings remain.
- Module 8 full frontend regression tests: **36 passed**.
- TypeScript check and Vite production build: **passed**; Vite emits a non-blocking large-chunk advisory.
- Frontend security audit (`npm audit`): **0 vulnerabilities**. Backend `pip check`: no broken requirements; `pip-audit` is unavailable, so no Python package CVE scan was run.
- Local reports API health returned HTTP 200; the reports API returned synthetic-data metrics with expected current statuses, four historical runs, two bugs, and one verified plus one unverified voice analysis.
- Synthetic browser verification confirmed dashboard metrics/activity, failed-case filtering, report tables/charts, verified/unverified separation, CSV links and privacy, and browser print visibility. CSV export returned HTTP 200; evidence/transcript markers were absent.
- Review website: `http://127.0.0.1:5182/`; API health: `http://127.0.0.1:8119/health`. Both use a temporary isolated database with synthetic data. The project database SHA-256 is unchanged from its recorded baseline.
- Manual review was pending at Module 8 completion; Module 9 is now implemented locally.
- Module 6 full backend regression tests: **91 passed**.
- Module 6 full frontend regression tests: **26 passed**.
- Module 6 TypeScript/production build: **passed**; Vite emits a non-blocking large-chunk advisory.
- Module 6 frontend security audit (`npm audit --audit-level=moderate`): **0 vulnerabilities**.
- Synthetic browser checks verified failed-execution-to-bug prefill/save and AI mock-report save-to-tracker with Draft/Not Verified defaults. Lifecycle, history, retest, archive/restore, persistence, filter, summary, and export behavior also has automated/backend coverage; lifecycle and archive/restore browser checks were completed on the isolated review database.
- Review website (at the time of Module 6): `http://127.0.0.1:5176/`; API health: `http://127.0.0.1:8003/health`. Both used an isolated session database, not the project's default database. **The current local addresses are the website http://127.0.0.1:5183/ and the API http://127.0.0.1:8120** (README, *Open the existing local environment*).
- Backend regression tests after Module 4: **63 passed**.
- Frontend regression tests after Module 4: **17 passed**.
- TypeScript check and Vite production build: **passed**. Vite reports a non-blocking large-bundle advisory.
- Frontend `npm audit`: **0 vulnerabilities**.
- AI Test Case Generator and AI Bug Report Generator regression coverage passes after the management integration.
- Management API/UI automated coverage includes CRUD, validation, duplicate IDs, legacy migration, AI-saved records, filter/pagination behavior, complete filtered exports, and delete confirmation.
- Live local checks: health endpoint and local CORS preflight passed; a synthetic browser case was created, found after refresh, edited, viewed, filtered, and deleted. A separate backend restart check confirmed SQLite persistence; all synthetic records were removed.
- Generated test cases keep Actual Result empty and status Not Executed. Generated bug reports start as Draft and Not Verified; reproducible status requires evidence.
- The backend test run reports one upstream Starlette/AnyIO deprecation warning.
- The user should now manually review the running app and approve before any commit, push, deployment, or next module.
