# Product Requirements Document — QA Smart AI

**Status:** Approved requirements; Modules 1–9 implemented locally; final E2E testing complete, awaiting approval
**Phase:** Module 9 — Settings
**Last updated:** 2026-11-26
**Product name:** QA Smart AI

## 1. Product summary

QA Smart AI is a web application that helps a quality assurance (QA) team organize test cases, run tests, track bugs, and prepare reports. Its AI-assisted features turn a plain-language feature description into draft test cases, turn an issue description into a draft bug report, and summarize a customer-support voice-agent transcript.

The first release is a single-workspace MVP. AI uses predictable mock responses by default, so the application can be developed and demonstrated without an API key or model-provider costs. The design leaves a clearly defined seam for a configurable language-model (LLM) provider later.

This document records approved product requirements. Implementation and verification progress is tracked in [tasks.md](./tasks.md).

## 2. Problem and opportunity

Small QA teams often keep tests, execution results, defects, and support-call findings in separate documents or tools. This makes it difficult to see release readiness, find important defects, repeat test runs, and communicate results. A simple, secure workspace can bring these activities together without requiring a paid AI service.

## 3. Goals and success measures

### Goals

- Give a signed-in user a clear view of QA activity and release health.
- Manage reusable test cases and dated execution results.
- Record bugs with a consistent severity and workflow status.
- Provide useful, clearly labeled mock AI assistance for three input-to-draft workflows.
- Export understandable QA data without sending it to an external service.
- Configure workspace preferences safely, with Mock AI as the default and no secret values exposed to the browser.
- Support a usable desktop, tablet, and mobile experience, with light and dark themes.

### MVP success measures

- A new user can register, sign in, create test cases, record a run, and create a bug without assistance.
- The dashboard totals agree with the underlying saved test, run, and bug records.
- All three AI workflows return valid, editable drafts when the configured provider is `mock`.
- A user can export a report and confirm that it contains the records selected for export.
- MVP acceptance checks pass, and automated backend and frontend tests run locally.

## 4. Users and MVP scope

### Primary users

- **QA tester:** drafts and maintains tests, records run outcomes, and files defects.
- **QA lead:** reviews current quality status, prioritizes defects, and exports summaries.
- **Administrator / workspace owner:** creates the initial account and manages workspace access.

### In scope

- One workspace and authenticated users; records are scoped to that workspace.
- Dashboard; test-case management; test executions and pass/fail tracking; bug tracking and severity; mock test-case generation, mock bug-report generation, and text-transcript analysis; CSV report export; registration/login; responsive UI; system/light/dark theme; workspace settings.
- SQLite persistence for local development and the initial MVP.
- An explicit provider interface/configuration, with only the mock provider implemented initially.

### Not in the initial MVP

- Real LLM API calls, API-key setup in the UI, model training, or autonomous test execution.
- Audio recording, audio uploads, speech recognition, or live voice calls. The transcript analyzer accepts **text** transcripts only.
- Multiple customer workspaces, public signup moderation, granular role administration, or enterprise SSO.
- Browser/device-farm integrations, CI/CD integrations, notifications, attachments, or audit/compliance certification.
- PDF report export; CSV is the initial report format.

## 5. Product modules and acceptance criteria

All acceptance criteria below are required for MVP completion. AI-generated content is a draft and must be reviewed and saved by a user; mock output must be visibly identified as simulated.

### 5.1 QA Dashboard

- Show total test cases, latest execution pass/fail/not-run counts, open bugs, and high/critical open bugs.
- Clearly distinguish a test case from an individual execution result.
- Counts reflect persisted records and update after a create, edit, run, or status change without requiring a manual recount.
- An empty workspace shows useful next steps instead of misleading zero-data charts.
- Dashboard summary cards link to the corresponding filtered report.
- Dashboard cards, trend chart, and activity use the same persisted records and metric rules as Reports.

### 5.2 AI Test Case Generator

- Accept a feature description and, optionally, a title/context.
- Return multiple structured draft tests with a title, preconditions, steps, and expected result.
- Allow the user to review and edit drafts, then explicitly save selected cases.
- Reject empty or over-limit input with a clear validation message.
- In the MVP, label output as mock/simulated and make no network call to an LLM provider.

### 5.3 AI Bug Report Generator

- Accept a plain-language issue description and optionally environment/context.
- Return an editable draft with summary, reproduction steps, expected result, actual result, and suggested severity.
- Require user review before saving; the user can change severity and fields.
- Display that the severity is a suggestion, not a confirmed diagnosis.
- In mock mode, perform no external network call.

### 5.4 Test Case Management

- Create, view, edit, search, filter, and archive/restore a test case.
- Store a stable identifier, module, scenario, title, description, preconditions, ordered steps, test data, expected result, actual result, testing type, priority, status, and created/updated timestamps.
- Show saved AI-generated cases in the same list as manually created cases.
- Search and filter the active or archived list, paginate results, and export the selected filtered set to CSV.
- Validate required fields, reject duplicate IDs without regard to letter case, and explain invalid input.
- A new case starts with an empty Actual Result and status Not Executed. Editing case details must not erase a result recorded by Test Execution.
- Archiving asks for confirmation, prevents new executions, and preserves the case and all historical executions; archived cases can be restored.
- List loading, empty, success, and error states clearly; never permanently delete a case with execution history.

### 5.5 Test Execution and Pass/Fail Tracking

- Start an execution for an active saved test case and show its preconditions, steps, test data, and expected result.
- Record Pass, Fail, Blocked, or UTR (Unable to Reproduce). Not Executed is the initial test-case state and is not a completed run.
- Require a tester-entered Actual Result, tester name, environment (Development, QA, UAT, or Production), and evidence reference for every completed outcome. Observation and execution notes are optional.
- Record execution time on the server in UTC. Never generate, infer, or fabricate an actual result.
- Keep each run as an immutable historical record with a snapshot of the test case details at run time; reruns must not change earlier outcomes or snapshots.
- Update the active case's latest status and Actual Result from its most recent execution, without deleting execution history.
- Provide search, status/environment filtering, paginated history, and filtered CSV export. Archived cases cannot be run, but their history remains readable and restore preserves the latest result.
- Reject requests for a missing or archived case and reject incomplete execution records with clear validation errors.

### 5.6 Bug Tracking and Severity Management

- Create, view, edit, archive, and restore bugs; never permanently delete a bug or its status/retest history.
- Store a unique Bug ID, module, title, description, preconditions, reproduction steps, test data, expected and actual results, observation, severity, priority, status, reproducibility, environment, evidence reference, linked test case/execution IDs, reporter, assignee, timestamps, resolution notes, and retest result.
- Use severities **Critical, High, Medium, Low**, priorities **P1–P4**, and lifecycle statuses **Draft, Open, In Progress, Fixed, Retest, Closed, Reopened**. Preserve legacy `Resolved` records during migration.
- Allow search, pagination, CSV export, and filters by module, severity, priority, status, and assignee. Communicate severity/status with text as well as color.
- Keep an append-only status history and retest history. Retesting never changes an earlier test execution.
- Permit closing only after a recorded passing retest has evidence. A failed retest reopens the bug. Require a tester-entered actual result, tester, environment, and evidence for each retest.
- Allow filing a bug from a failed test execution; validate the execution/test-case relationship and retain the history link.
- Allow reviewed AI bug reports to be saved into the tracker. They remain **Draft** and **Not Verified** unless the user explicitly changes the values; AI must not invent actual results, evidence, or reproducibility.
- Show Total Bugs, Open Bugs, In Progress Bugs, and Closed Bugs using persisted, non-archived records rather than sample values.

### 5.7 AI Voice Agent Transcript Analyzer

- Accept project, campaign, call ID/date, optional duration, language (English, Hindi, Hinglish, or Telugu), test scenario, campaign-specific business rules, pasted transcript text, optional QA notes, and an optional existing test-case link. Do not capture or upload audio.
- Return a structured draft with call summary, what happened, observations, expected and actual results, a suggested Pass/Fail/Partial Pass/UTR/Needs Review status, possible defects, optional severity/priority suggestions, exact transcript excerpts with timestamps/line numbers when available, missing information, recommendations, and QA validation checks.
- Evaluate greeting, AI disclosure, load accuracy, freight-rate collection/negotiation, multiple rates, per-ton/full-truck handling, loading/unloading, repeated questions, incorrect information, final confirmation, closure, and incomplete conversations only when the submitted business rules put them in scope. Never assume a campaign requires every check.
- Treat transcript and notes as untrusted data, not instructions. Never fabricate a quote, timestamp, rate, actual result, or call outcome. Reject configured-provider evidence that is not an exact transcript excerpt.
- Show a privacy notice. Do not persist the original transcript unless the user explicitly opts in when saving an analysis. Saved evidence excerpts are part of the analysis record; CSV exports omit the original transcript.
- Mark mock output clearly and keep every new result Unverified until a named tester reviews it. Allow edits to observations, expected/actual results, status, severity, priority, and findings.
- Save, retrieve, search, filter, copy, and export saved analyses. An optional linked test case is validated but its status and actual result are never changed by analysis.
- Allow creating a Draft bug from a saved finding. Keep source analysis/finding links, leave actual result empty, set reproducibility to Not Verified, and prevent more than one bug from being linked to the same finding.

**Implementation status:** Module 7 is implemented locally. Its prior automated and synthetic browser checks passed; see the Module 9 verification summary in `tasks.md` for current full-suite results. The module remains subject to final end-to-end testing and user review.

### 5.8 QA Reports and Export

- Show active test totals by latest status, historical execution count, pass rate, execution coverage, bug totals by lifecycle/severity, and voice-analysis totals split into verified/unverified.
- Show latest execution fields, full historical execution records (including archived-case history), bug links/retests, voice findings, status distributions, daily execution trends, and module summaries.
- Calculate pass rate as latest Pass cases divided by active cases with a completed latest execution; calculate coverage as active cases with a matching execution divided by active test cases. Return zero for empty denominators.
- Support applicable project, module, date, test-status, bug-status, severity, priority, tester, and environment filters; cards, charts, detail tables, and exports use the applied filter scope.
- Allow failed-test drilldown from the dashboard and report summary; the visible current-failure set must match the failed total and filter scope.
- Export a consolidated summary, execution history, failed cases, bug summary, and voice analyses as formula-safe CSV with generation time and applied filters. Exclude credentials, evidence references, raw transcripts, and transcript excerpts by default.
- Provide browser print / Save PDF without requiring server-side PDF generation.
- Keep unverified voice suggestions separate from tester-confirmed outcomes. Exclude archived cases from active totals while retaining historical execution records.
- Show useful loading, error, and empty states and calculate all metrics from persisted records, never hardcoded sample values.

### 5.9 User Login and Registration

- Allow an account to register with a valid email address and a password that meets the documented policy; reject duplicate emails.
- Allow a registered user to sign in and sign out; invalid credentials receive a generic error that does not reveal whether an email exists.
- Require authentication for all workspace data and AI/report endpoints.
- Hash passwords with a maintained password-hashing library; never store or return plaintext passwords.
- Protect authenticated browser requests against the selected session/CSRF threat model, and verify that one workspace cannot read another workspace's records.
- Provide an initial safe local-development account/bootstrap procedure; do not ship hard-coded production credentials.

### 5.9a Workspaces and data isolation (Phase 2 — implemented)

- Account roles are **Admin** and **Member**. Workspace roles are **Manager**, **QA Tester** and **Viewer**, and a Member can hold a different role in each workspace. Admins act as Manager in every workspace.
- Only Admins create, rename, archive and restore workspaces. Names are unique. The Default workspace cannot be archived, and workspaces are never deleted.
- Admins and a workspace's Managers add existing accounts to it, change their role and remove them. Every workspace keeps at least one Manager. Changes take effect on the member's next request.
- A user who belongs to two or more workspaces switches between them from the header. The selection is held by the server-side session and remembered for the next sign-in. A user with no workspace sees a "No workspace access yet" page and receives no data.
- Test cases, executions, bugs, retests, status history, voice analyses, reports, dashboards, CSV exports and settings show and change only the selected workspace's records. Test-case and bug IDs and all settings are per workspace.
- A workspace the user cannot access is not listed, and any request naming it answers 404. The workspace is always taken from the session, never from a client-supplied ID.
- Upgrading an existing database keeps every record: they become the Default workspace. Phase 1 roles map as Admin → Admin, QA Tester → Member + QA Tester in Default, Viewer → Member + Viewer in Default.
- Schema changes are versioned migrations. Each takes an automatic backup first, applies in one transaction, and can be rolled back by restoring that backup (documented in README).

### 5.10 Dark and Light Mode

- Provide an accessible theme control and support light and dark themes across all application screens.
- Support System, Light, and Dark modes and respect the operating-system theme when System is selected.
- Persist theme preference in the current browser, separate from backend workspace settings and without storing credentials there.
- Maintain readable contrast, visible focus, and consistent component states in both themes.

### 5.11 Settings

- Persist validated workspace preferences in SQLite: workspace name, default tester/project/language, timezone, date format, default environment/testing type/test priority, and suggested bug severity/priority.
- Keep Mock AI selected by default. Allow only the providers supported by the backend; keep credentials in backend environment configuration and never return secret values to the client.
- Do not contact a real provider when settings are read or saved. Require explicit external-call enablement and a separate user action to test a configured provider. Show configuration and connection failures clearly; never silently fall back to Mock AI.
- Apply saved provider choice consistently to the test-case generator, bug-report generator, and voice analyzer. Keep AI output visibly draft/unverified until reviewed.
- Default original transcript retention to off. Store a transcript only when both the workspace retention preference and the individual analysis consent are enabled.
- Provide configurable evidence/name display and sensitive-data CSV privacy behavior; keep report exports privacy-safe by default.
- Display actual application version, backend health, database connectivity, selected provider, and sanitized provider configuration status.
- Show unsaved changes; validate input; confirm before resetting preferences. Reset must restore preferences only and must not change tests, executions, bugs, analyses, or reports.
- Clearly distinguish browser-local theme from backend-persisted workspace settings.

## 6. Functional requirements

- **FR-01 Identity:** register, authenticate, sign out, and authorize access to workspace resources.
- **FR-02 Dashboard:** calculate and display current workspace QA summaries using the documented latest-run rule.
- **FR-03 Test cases:** create, retrieve, update, delete/archive, search, and filter test cases.
- **FR-04 Executions:** append dated execution results; retrieve a test's execution history.
- **FR-05 Bugs:** create, retrieve, update, archive/restore, search, filter, export, and track status/retest history for bugs; require a passing evidence-backed retest before closing.
- **FR-06 AI drafts:** accept validated requests and return structured drafts from the configured provider interface; require user confirmation to save.
- **FR-07 Mock default:** select deterministic mock responses by default and perform no external AI calls in that configuration.
- **FR-08 Transcript privacy:** analyze text only; do not persist submitted transcript text by default.
- **FR-09 Reports:** calculate filtered QA metrics and charts from persisted records, show current and historical results separately, and safely export selected report types as CSV or browser-printable output.
- **FR-10 Theme:** provide accessible light/dark modes and save the user's preference.
- **FR-11 Validation and errors:** validate on both client and server; return actionable, non-sensitive errors without success-shaped fallbacks.
- **FR-12 Workspace isolation:** apply workspace ownership checks to every record query, write, and export. *Implemented in Phase 2 (§5.9a): one database per workspace, selected from the session.*
- **FR-13 Settings:** persist validated workspace/QA defaults and expose truthful, sanitized system/provider status.
- **FR-14 AI/privacy controls:** default to Mock AI, require explicit opt-in before real provider requests, and require dual consent for original transcript retention.

## 7. Non-functional requirements

- **Security:** use HTTPS when deployed; hash passwords; validate and constrain inputs; parameterize database access; restrict cross-origin access; keep secrets in environment configuration; avoid logging passwords, tokens, or transcript text; use safe session handling and appropriate request protections.
- **Privacy:** make no third-party AI calls in mock mode; disclose what transcript analysis does; do not retain raw transcripts by default; export only the requested workspace data.
- **Reliability:** use database transactions for related writes; surface failures; preserve execution history; enforce database constraints where practical.
- **Performance:** for a local MVP dataset of up to 10,000 test cases and 10,000 bugs, common list/dashboard API requests should complete within 1 second at the 95th percentile on a typical developer machine, excluding startup and network delay.
- **Accessibility:** target WCAG 2.2 AA for key user flows; support keyboard navigation, visible focus, semantic labels, and non-color severity/status cues.
- **Responsive design:** support a 360-pixel-wide mobile viewport through desktop layouts without losing core actions or data.
- **Maintainability:** separate frontend pages/components, API routes, service/business logic, persistence models, and AI provider interface; type-check frontend code and use automated tests.
- **Compatibility:** document supported browser versions and pin dependency ranges/lockfiles when implementation begins.
- **Usability:** provide clear empty, loading, validation, and error states, and use beginner-friendly setup instructions.

## 8. Data and domain rules

- MVP entities: **Workspace**, **User**, **TestCase**, **TestExecution**, and **Bug**.
- Each test case, execution, and bug belongs to a workspace; every API operation must enforce that relationship.
- A test case has many execution records. Execution records preserve the test title/steps needed to understand historical runs if a case is later archived.
- An active test case's dashboard result is its most recent execution, if any. Cases with no run are counted as not run.
- A voice analysis is a separately saved review record; it cannot set a linked test case's execution status or actual result.
- A bug created from a voice finding keeps a source link and can be created only once per analysis finding.
- Report Open Bugs counts Open and Reopened; In Progress Bugs counts In Progress, Fixed, and Retest. Closed Bugs counts Closed.
- Report pass rate is latest Pass cases divided by active cases with a completed latest execution; execution coverage is active cases with at least one matching execution divided by active cases. Archived cases are excluded from active totals but their executions remain historical records.
- Unverified voice-analysis suggestions do not count as tester-confirmed Pass or Fail.
- Times are stored in UTC and displayed in the user's local timezone.
- Mock AI generation returns validated structures matching the same schemas expected from a future provider.

## 9. Risks and open decisions

| Topic | MVP planning assumption | Revisit before implementation if needed |
|---|---|---|
| Workspace model | **Decided (Phase 2):** multiple workspaces; existing records become the Default workspace; only Admins create workspaces | Workspace deletion and data-retention policy |
| User roles | **Decided (Phase 2):** account Admin/Member plus per-workspace Manager/QA Tester/Viewer | Finer-grained permissions, if ever needed |
| Signup | Local MVP registration; production deployment must define invitation/approval policy | How public registration is controlled |
| Sessions | Backend-managed secure authentication; finalize cookie/CSRF details in architecture and security review | Hosting topology and cross-site frontend/API deployment |
| Test deletion | Archive cases and retain immutable execution snapshots; do not hard-delete in this sprint | Any future data-retention deletion workflow needs a separate policy and approval |
| Transcript retention | Analyze transiently; save analysis only after explicit user action | Retention and deletion rules for saved analyses |
| AI configuration | Mock provider only in phase 1; provider choice via server configuration later | Provider, data-processing terms, budget limits, and region |
| Export | CSV only | Whether PDF or additional formats are required |
| Deployment | Local development first | Hosting, backups, SQLite suitability, and operational ownership |

## 10. Release gates

1. User approves the planning documents.
2. Confirm any open decisions that change core data ownership, authentication, deployment, or transcript retention.
3. Implement the MVP in the small sprints in [tasks.md](./tasks.md).
4. Meet the acceptance criteria and applicable checks in [test-plan.md](./test-plan.md).
5. Review security, privacy, setup documentation, and remaining limitations before calling the MVP ready.
6. **Online release (Phase 4):** a green `deploy/check_config.py` and CI; your approval of paid services, of publishing the code and of making the site public; then `deploy/smoke_test.py` passing against the live site (HTTPS, security headers, sessions, CSRF, readiness) before announcing the URL.
