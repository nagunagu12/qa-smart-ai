# QA Smart AI — Deployment Guide (Vercel + Render + Render PostgreSQL)

This guide takes the project from the local repository to a public HTTPS website. Every step that creates a paid service, publishes code, or makes the site public is marked **[needs approval]**.

**Readiness status (2026-11-30): ready to deploy after approval.** Nothing has been executed against real services yet. Verified locally on a production simulation (final-qa-report.md §P4):
- **Browser suites:** 562/562 browser checks on Edge, Chrome, Firefox and WebKit, against the real `vercel.json` over HTTPS, the API in production mode, and PostgreSQL over TLS.
- **Smoke test:** 8/8 executed checks (the HTTP→HTTPS redirect can only be checked on the real hosts).
- **Load:** the 1/5/10/20-user criteria pass.
- **Backend tests:** 244 on SQLite and 232 on PostgreSQL, 0 failed.
- **Secrets:** the configuration and secret check is clean, and the pushed Git history is clean.

Still to do on the real hosts: §4–§7 below, then the smoke test against the live URL.

## 1. Architecture

```
Browser ──HTTPS──▶ Vercel (static React app, security headers)
                     │  /api/*, /health, /health/ready  (rewrite = proxy; same origin for the browser)
                     ▼
                   Render web service: FastAPI (uvicorn, 2 workers), production mode
                     │  private network, TLS (sslmode=require)
                     ▼
                   Render PostgreSQL 17 (no internet access: ipAllowList: [])
```

- **One origin for the browser.** Vercel serves the app *and* proxies `/api` to Render, so the session cookie is first-party (`Secure; HttpOnly; SameSite=Lax`) and no cross-site cookie or CORS setting is needed.
- **Production mode** (`QA_SMART_AI_ENV=production`). The API refuses to start unless every one of these holds:
  - the database is PostgreSQL over TLS;
  - cookies are `Secure`;
  - the API docs are off;
  - the allowed origins are HTTPS only;
  - no real AI provider is set without its key.
  A misconfigured deploy fails its health check and never receives traffic.
- **Secrets live only in the Render dashboard**: the database URL (injected by Render), the bootstrap Admin and any future AI key. Nothing secret is in Git, `render.yaml` or `vercel.json`.

## 2. Before you start

| Item | Notes |
|---|---|
| GitHub repository | `https://github.com/nagunagu12/qa-smart-ai` (already `origin`). **Private** since 2026-11-30 (verified: it answers 404 when not signed in). |
| Render account | Sign up and connect GitHub. Plans in §3. |
| Vercel account | Sign up and connect GitHub. Plans in §3 (company use needs **Pro**). |
| Region | **Singapore** for the API and the database (`render.yaml`; closest Render region to India). They must be in the same region. |
| Local checks | `deploy/check_config.py` and the test suites (§9) before every push. |

## 3. Plans, estimated monthly cost and limitations **[needs approval: paid plans]**

Prices are list prices in USD from the providers' pricing pages as of **2026-11-30**, before taxes (e.g. GST) and usage overages. **Confirm on [render.com/pricing](https://render.com/pricing) and [vercel.com/pricing](https://vercel.com/pricing) before approving.**

| Component | Free option | Paid option (recommended) |
|---|---|---|
| Render workspace | **Hobby** $0 | **Pro** $25/month flat (unlimited team members; longer recovery window) |
| API (Render web service) | **Free** $0 | **Starter** $7/month: always on, 0.5 CPU, 512 MB |
| Database (Render PostgreSQL) | **Free** $0: 1 GB, one per workspace | **basic-256mb** ≈ $6/month + storage $0.30/GB-month: daily backups and point-in-time recovery |
| Website (Vercel) | **Hobby** $0: personal, non-commercial use only | **Pro** $20 per developer seat per month (includes $20 usage credit; viewer seats free) |

**Free-plan limitations, which matter for real use:**
- **Database:** **expires 30 days after creation** (14 days' grace to upgrade, then **deleted with all data**) and has **no backups**.
- **API:** sleeps after 15 minutes idle, so the first request takes about a minute.
- **Vercel Hobby:** limited to personal, non-commercial use. A project built by a paid employee counts as commercial in Vercel's terms, so **company use requires Pro**. Hobby projects can be paused or removed when they exceed the free limits.

**Estimated monthly totals:**

| Option | Contents | Estimate | Use it for |
|---|---|---|---|
| A. Free trial | Render Hobby + free API + free database + Vercel Hobby | **$0** | A short personal demo with synthetic data only. Everything is lost after 30 days, nothing is backed up, and it is not licensed for company use. |
| **B. Small team (recommended)** | Render Hobby + Starter API + basic-256mb database + Vercel Pro (1 seat) | **≈ $34/month** ($7 + $6 + ~$1 storage + $20) | Your manager and team using real QA data. Backups and recovery (3-day point-in-time window on Hobby workspaces). |
| C. Team administration on Render | Option B with a Render **Pro** workspace | **≈ $59/month** | Several people managing Render; 7-day recovery window. |
| D. Lower-cost alternative (not built or tested) | Option B, hosting the website as a Render static site instead of Vercel | ≈ $14/month | Possible later: it needs the `/api` rewrite and the security headers re-done in `render.yaml` and the same tests repeated. |

**In rupees** (planning rate ₹95 = $1; recent quoted rates are ₹94–96): A ≈ ₹0, B ≈ ₹3,200/month, C ≈ ₹5,600/month. Card payments in USD may add your bank's foreign-exchange markup and GST on it, roughly 3–5% more.

**20 concurrent users:** met locally with one process on PostgreSQL (final-qa-report.md §P3, §P4.3) on a 12-core laptop. On Render's Starter instance (0.5 CPU) it has **not been measured yet**: run the load test after deployment, and if the report summary exceeds 1 s, move the API to **Standard** (1 CPU, 2 GB). The free instance (0.1 CPU, sleeps when idle) is not expected to meet it.

### 3.1 Lower-cost alternatives (researched 2026-11-30; not built or tested)

| Alternative | Monthly (₹95 = $1) | Main trade-off | Work before deploying |
|---|---|---|---|
| **R. Render only** (website as a free Render static site + Starter API + basic-256mb database) | ≈ **$13.30 ≈ ₹1,270** + bandwidth over 5 GB at ≈ $0.15/GB | Same data safety and capacity as B. The Hobby workspace includes only 5 GB of bandwidth a month, and its company-use terms must be confirmed. | Add a static site with `/api` rewrites and security headers to `render.yaml`, adapt `check_config.py` and the simulation, and repeat the production-simulation tests |
| **N. Render API + Neon free PostgreSQL** (website as a Render static site) | ≈ **$7 ≈ ₹665** | Neon free: 1 GB; the database sleeps after 5 minutes idle; **it is suspended until next month if 100 compute-hours are used up**; only a 6-hour restore window and no daily backups; commercial use confirmed only by third parties | As R, plus: create a Neon project in Singapore, set the database URL as a secret, remove the Render database from `render.yaml`, and load-test against Neon |
| **V. Self-managed server** (DigitalOcean Singapore, 2 GB, with weekly backups) | ≈ **$14.40 ≈ ₹1,370** | You run everything: OS updates, firewall, certificates, database, backups, monitoring. A single server. | New Docker, Compose, Caddy and backup setup, plus full testing |
| Free everything (Render static + free API + Neon free) | ₹0 | The API sleeps (about 1-minute first load) on 0.1 CPU, so 20 users is not met | As N |
| Not suitable | — | Supabase free pauses after 1 week idle and has no backups. Koyeb free has no Singapore region and 0.1 CPU. Netlify free pauses *all* sites when its 300 monthly credits run out. Hetzner Singapore costs more ($18+). | — |

`render.yaml` is written for **option B** (`plan: starter` and `plan: basic-256mb`, region `singapore`). For option A, change both `plan` values to `free` in the Render Dashboard before applying, accepting the limits above. Billing starts when the Blueprint is applied.

## 4. Publish the code to GitHub (private) **[needs approval: push]**

**Make the repository private first**, as the repository owner:
- GitHub → `nagunagu12/qa-smart-ai` → **Settings** → **General** → *Danger Zone* → **Change repository visibility** → **Make private** → confirm.
- Check: open `https://github.com/nagunagu12/qa-smart-ai` in a private browser window. It must show *404 / not found* when you are not signed in.

**Then commit and push from the project folder (PowerShell):**

```powershell
cd C:\Users\<you>\Downloads\qa-smart-ai
git switch -c release/phases-1-4                     # work on a branch, not main
git add -A
git status                                            # review the list (see "What is committed" below)
.\backend\.venv\Scripts\python.exe deploy\check_config.py   # must end with: OK ... nothing sensitive would be published
git commit -m "Phases 1-4: authentication, workspaces, PostgreSQL, deployment readiness"
git push -u origin release/phases-1-4
```

**Then on GitHub:**
1. Open a **pull request** from `release/phases-1-4` to `main`.
2. GitHub Actions runs `.github/workflows/ci.yml`:
   - the configuration and secret check;
   - backend tests on SQLite and on PostgreSQL 17;
   - frontend tests, build and `npm audit`.
3. Merge only when all checks are green.
4. **Private repositories:** GitHub Free includes 2,000 Actions minutes a month. One CI run uses roughly 10–15 minutes.

**What is committed and what isn't:**

| Committed | Never committed (git-ignored, checked by `deploy/check_config.py`) |
|---|---|
| Application code | `backend/qa_smart_ai.db` and every `*.sqlite3` / `*.db` |
| Tests | `qa-evidence/` data: `databases/`, `logs/`, `screenshots/`, `downloads/`, `results/` |
| Documentation | `qa-evidence/review-accounts.local.json` (review-account passwords) |
| `render.yaml`, `frontend/vercel.json`, `frontend/.env.production` (public, no secrets) | `.env` files with real values, `*.dump` backups, keys and certificates |
| CI and Dependabot | Local PostgreSQL credentials (stored outside the project) |
| `deploy/` tools | `node_modules/`, `.venv/`, build output |
| The maintained test tooling in `qa-evidence/scripts/` (synthetic data only) | One-off investigation scripts from earlier phases |

**Recommended repository settings:**
- **Branch protection on `main`:** require pull requests and the CI checks.
- **Code security:** enable Dependabot alerts, *Secret scanning* and *Push protection* where your GitHub plan offers them for private repositories. `.github/dependabot.yml` already proposes weekly updates.

## 5. Create the database and API on Render **[needs approval: paid]**

1. In Render go to **New → Blueprint**. When asked, allow Render's GitHub app to access the **private** `qa-smart-ai` repository. Pick the repository and branch `main`; Render reads `render.yaml`, with region Singapore and the plans from §3.
2. Fill in the values Render asks for (`sync: false`). Nothing here is ever committed.

| Variable | Value |
|---|---|
| `QA_SMART_AI_ALLOWED_ORIGINS` | Your Vercel URL, e.g. `https://qa-smart-ai.vercel.app` (add a custom domain later, comma-separated, HTTPS only). If you don't know it yet, enter the expected `https://<project>.vercel.app` and correct it after §6. |
| `QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL` | The first Admin's email (yours). |
| `QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD` | A temporary password: 12+ characters, not containing the email name. You must change it at first sign-in. Use a password manager; don't send it in chat or email. |

3. **Apply.** Render creates the private PostgreSQL database and builds the API.
   - **Build:** `pip install -r backend/requirements.txt` (runtime only).
   - **Start:** uvicorn with `--proxy-headers` and 2 workers.
   - **Health:** the deploy goes live only when `/health/ready` reports the database reachable and migrated. Tables are created automatically on first start.
4. Check the service URL Render shows, e.g. `https://qa-smart-ai-api.onrender.com`. If Render added a suffix because the name was taken, update the three rewrite destinations in `frontend/vercel.json` and re-run `deploy/check_config.py`.
5. **Logs** (Render → service → Logs) should show:
   ```
   INFO qa_smart_ai: QA Smart AI API 0.1.0 starting in production mode; database postgresql at postgresql://qa_smart_ai@…#public
   WARNING qa_smart_ai: Bootstrap Admin you@… created; it must change its password at first sign-in. Remove the QA_SMART_AI_BOOTSTRAP_ADMIN_* variables now.
   ```
   No password or token is ever logged.

## 6. Create the website on Vercel **[needs approval: public]**

1. In Vercel, under a **Pro** team for company use (§3), go to **Add New → Project**. Authorize Vercel's GitHub app for the **private** repository, import it, and set **Root Directory = `frontend`**.
   - Vercel reads `frontend/vercel.json`: Vite, `npm ci`, `npm run build`, output `dist`.
   - It also applies the `/api` and `/health` rewrites to Render and the security headers (CSP, HSTS, nosniff, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
2. **No environment variables are needed.** `frontend/.env.production` sets `VITE_API_BASE_URL=` (empty), so the app calls `/api` on its own origin. Never put secrets in `VITE_*` variables: they are embedded in the public bundle.
3. **Deploy.** Vercel prints the production URL, for example `https://qa-smart-ai.vercel.app`, and serves it over HTTPS with automatic certificates.
4. If the URL differs from what you entered for `QA_SMART_AI_ALLOWED_ORIGINS`, update it in Render; Render redeploys automatically.

## 7. First sign-in and verification

1. Open the Vercel URL and sign in with the bootstrap Admin. The app forces a new password at first sign-in.
2. In Render, **delete** `QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL` and `QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD`. They are ignored once an account exists, but should not linger.
3. Create a synthetic test account, for example `smoke.tester@<your-domain>` as Member / QA Tester in a test workspace. Run the smoke test from your computer; it checks the following.

   ```powershell
   $env:SMOKE_EMAIL = "smoke.tester@<your-domain>"; $env:SMOKE_PASSWORD = "<its password>"
   .\backend\.venv\Scripts\python.exe deploy\smoke_test.py --site https://<project>.vercel.app --api https://<service>.onrender.com
   ```

   | Check | What it verifies |
   |---|---|
   | SMOKE-01 | HTTPS with CSP, HSTS, nosniff and no framing |
   | SMOKE-02 | Asset caching |
   | SMOKE-03 | API and database ready through the site |
   | SMOKE-04 | Data needs a session |
   | SMOKE-05 | Foreign origins refused |
   | SMOKE-06 | Generic sign-in errors |
   | SMOKE-07 | API docs off |
   | SMOKE-08 | HTTP → HTTPS |
   | SMOKE-09 | Cookie flags, CSRF and sign-out |

   All must pass.
4. Optional: run the browser suites against the live site with synthetic data only.
   ```powershell
   $env:BASE_URL = "https://<project>.vercel.app/"; $env:API_URL = "https://<project>.vercel.app"
   node qa-evidence\scripts\ui\e2e-auth.js
   ```
   The suites need the local `qa-evidence` tooling and synthetic review accounts created in the live site. Do not run the load test against production without planning it.

## 8. Moving existing local data (optional) **[needs approval]**

The production database is private (`ipAllowList: []`). To import an existing local SQLite installation:

1. Temporarily allow your own IP in Render → database → **Access Control**.
2. Run locally, using the database's **External URL** (it requires TLS):
   ```powershell
   .\backend\.venv\Scripts\python.exe -m backend.app.manage db-backup          # local backup first (SQLite settings)
   $env:QA_SMART_AI_DATABASE_URL = "<External Database URL>?sslmode=require"
   .\backend\.venv\Scripts\python.exe -m backend.app.manage db-import-sqlite --source backend\qa_smart_ai.db --check-ports 0
   ```
   - The import refuses a database that already has user data. **If you plan to import, leave the two bootstrap variables empty in §5**: your imported Admin accounts keep their passwords.
   - It verifies every table, and the source is only read.
3. Remove your IP from the allow list again.

## 9. Before every deployment (checklist)

1. `.\backend\.venv\Scripts\python.exe deploy\check_config.py` → OK.
2. Backend tests on SQLite, and on PostgreSQL with `QA_SMART_AI_TEST_DATABASE_URL` set → 0 failures.
3. `npm test` and `npm run build` in `frontend` → pass.
4. **Schema changes:** a new migration is needed, so make a manual backup first (§10) and keep the change backward-compatible (expand → deploy → contract), so a code rollback still works with the newer schema.
5. Merge to `main`. Render deploys after CI passes; Vercel deploys the same commit.

## 10. Backups and restore

| Layer | What happens | How to restore |
|---|---|---|
| Render PostgreSQL (paid) | Automatic daily backups and point-in-time recovery: 3 days on Hobby workspaces, 7 days on Pro and above (Render's current terms). | Render → database → **Recovery**: restore to a point in time into a *new* database, verify it, then point `QA_SMART_AI_DATABASE_URL` at it. |
| Application backup (`manage db-backup`) | Full `pg_dump` archive of all accounts and every workspace, plus a manifest of checksums and row counts. | `manage db-restore --backup <file.dump>` verifies the archive, saves the current data first, restores, checks row counts, and refuses while the API runs. |

**To take an application backup from your computer:**
1. Temporarily allow your IP (as in §8).
2. Set `QA_SMART_AI_DATABASE_URL` to the External URL and `QA_SMART_AI_PG_BIN` to your PostgreSQL 17 client tools.
3. Run `manage db-backup`.
4. Store the `.dump` file encrypted. It contains all data, including password hashes. Never commit it; `*.dump` is git-ignored.

Test a restore into a separate database at least once a quarter.

## 11. Rollback

| What broke | Action |
|---|---|
| Frontend | Vercel → Deployments → previous deployment → **Promote** (instant rollback). |
| API code | Render → service → Events/Deploys → previous deploy → **Rollback**. It reuses the old build; free web services keep only the two most recent deploys. A dashboard rollback turns auto-deploy off until you turn it back on. |
| Database schema or data | A code rollback does **not** revert the database. Use point-in-time recovery (§10) or `db-restore`, and keep migrations backward-compatible so this is rarely needed. |
| Bad configuration | Production mode makes a misconfigured deploy fail its health check, so Render keeps the previous version live. Fix the variable and redeploy. |

## 12. Operations

- **Health:**
  - `GET /health` is liveness.
  - `GET /health/ready` is readiness: database reachable and migrated, used by Render's health check. It answers `503` without details when not ready.
  - Add an external uptime monitor on `https://<project>.vercel.app/health/ready` if you want alerts.
- **Logs:**
  - Render collects stdout: uvicorn access logs, plus `qa_smart_ai` messages (startup summary, bootstrap notice, readiness failures). Set `QA_SMART_AI_LOG_LEVEL` to change verbosity.
  - Passwords, tokens, CSRF values and database passwords are never logged.
  - Sign-in, user and workspace changes are recorded in the `auth_events` table.
- **Scaling:**
  - `WEB_CONCURRENCY` sets the number of API processes; each keeps up to `QA_SMART_AI_PG_POOL_MAX` connections.
  - Keep (processes × pool) below the database's connection limit.
  - The 20-user target was met locally with one process (final-qa-report.md §P3); production runs two.
- **Secrets rotation:** in Render, rotate the database credentials from the database page; the service picks up the new `connectionString` on redeploy. Rotate `LLM_API_KEY` (when used) in the service's environment.
- **Real AI provider:** stays off (`AI_PROVIDER=mock`) until approved. Then set `AI_PROVIDER`, `LLM_MODEL` and the secret `LLM_API_KEY` in Render, never in the repository.

## 13. Local production simulation (how this configuration was tested)

`qa-evidence/scripts/prodsim-start.ps1` starts:
- **the API in production mode** on `127.0.0.1:8130`, with exactly the `render.yaml` environment, PostgreSQL over TLS (the local test server has TLS on), and the bootstrap Admin from environment variables;
- **`deploy/local-vercel-sim.mjs`** on `https://localhost:5190`, which serves `frontend/dist` with **the real `vercel.json`** (headers and rewrites, the Render host replaced by the local API).

`qa-evidence/scripts/prodsim-regression.sh` runs every browser suite against it, and `deploy/smoke_test.py --site https://localhost:5190 --api http://127.0.0.1:8130 --insecure` runs the smoke test.

Differences from the real hosts:
- self-signed certificate;
- no CDN;
- no HTTP→HTTPS redirect;
- one API process (Windows).

## 14. Sharing the links with your manager and team

### 14.1 GitHub repository link (private)

**Link:** `https://github.com/nagunagu12/qa-smart-ai`. It only opens for people you add.

1. Each person needs a GitHub account; ask for their GitHub username.
2. GitHub → repository → **Settings** → **Collaborators** (or *Collaborators and teams*) → **Add people** → enter the username. Choose **Read** for reviewers and your manager, **Write** for developers.
3. They accept the e-mail invitation, after which the link opens for them.
4. **For company ownership later:** transfer the repository to your company's GitHub organization (Settings → General → Transfer) and manage access with organization teams. Collaborator links keep working through GitHub's redirect.

### 14.2 Live website link

**Link:** the Vercel production URL from §6, for example `https://qa-smart-ai.vercel.app`, or a custom domain if you add one.
1. The app requires sign-in and there is no public sign-up, so the link alone gives nobody access.
2. **Create app accounts.** Sign in as Admin → **Users** → *Add a user* for each person. Choose the account role (Admin only for administrators, Member for everyone else), the first workspace, and the workspace role:
   - **Manager:** runs the workspace and its members.
   - **QA Tester:** creates and executes tests and bugs.
   - **Viewer:** read, report and export.

   The page shows a temporary password once.
3. **Share safely:**
   - send the website link and the user's email by email or chat;
   - give the temporary password separately, by phone or a password manager, never in the same message;
   - everyone must set their own password at first sign-in.
4. **Workspaces:** create one per team or project (Workspaces page) and add members with per-workspace roles. Members only see their own workspaces.

### 14.3 Hosting dashboards (only for people who operate the deployment)

- **Render:**
  - **Hobby workspace:** a personal workspace; share access by giving operators their own Render account on a **Pro** workspace (option C).
  - **Pro workspace:** Workspace → *Members* → invite (unlimited members).
- **Vercel Pro:** Team → *Members* → invite.
  - **Viewer** seats are free (read-only).
  - **Developer** seats cost $20 per month each.
- Nobody needs dashboard access just to use the website.

### 14.4 Message template for your team

> QA Smart AI is live at **<Vercel URL>**. I have created your account (**<email>**) with the role **<Manager/QA Tester/Viewer>** in the **<workspace>** workspace. I will send your temporary password separately; you will be asked to choose your own at first sign-in. The source code is in the private GitHub repository **https://github.com/nagunagu12/qa-smart-ai**. Accept the GitHub invitation to view it.
