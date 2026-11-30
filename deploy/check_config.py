"""Pre-commit / CI check of the deployment configuration and of what Git would publish.

    python deploy/check_config.py

Fails (exit 1) when:
- render.yaml and frontend/vercel.json disagree (API host, health check), or weaken production security;
- a secret value is written into either file (secrets must be `sync: false` / dashboard-only);
- .gitignore does not cover databases, backups, environment files or keys;
- a file Git would commit (tracked or new, not ignored) contains a credential pattern, is a database
  or key file, or is unusually large. Locally it also searches for the actual local test secrets
  (local PostgreSQL password, review-account passwords) when those files exist.
Prints only file names and rule names, never the matched secret.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
problems: list[str] = []
notes: list[str] = []


def fail(message: str) -> None:
    problems.append(message)


# ---- render.yaml --------------------------------------------------------------------------------
render = (ROOT / "render.yaml").read_text(encoding="utf8")


def env_block(key: str) -> str | None:
    match = re.search(rf"- key: {re.escape(key)}\n((?:\s{{8,}}.*\n)+)", render)
    return match.group(1) if match else None


def env_value(key: str) -> str | None:
    block = env_block(key)
    match = re.search(r"value:\s*\"?([^\"\n#]*)", block or "")  # stop at a trailing comment
    return match.group(1).strip() if match else None


service = re.search(r"type: web\n\s+name: ([\w-]+)", render)
service_name = service.group(1) if service else None
if not service_name:
    fail("render.yaml: no web service found")
expected = {"QA_SMART_AI_ENV": "production", "QA_SMART_AI_COOKIE_SECURE": "true",
            "QA_SMART_AI_COOKIE_SAMESITE": "lax", "QA_SMART_AI_API_DOCS": "false", "AI_PROVIDER": "mock"}
for key, value in expected.items():
    if env_value(key) != value:
        fail(f"render.yaml: {key} must be {value!r}")
if "fromDatabase" not in (env_block("QA_SMART_AI_DATABASE_URL") or ""):
    fail("render.yaml: QA_SMART_AI_DATABASE_URL must come from the database (fromDatabase), never a literal")
for key in ("QA_SMART_AI_ALLOWED_ORIGINS", "QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL", "QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD"):
    if "sync: false" not in (env_block(key) or ""):
        fail(f"render.yaml: {key} must be `sync: false` (entered in the Render Dashboard)")
for key in re.findall(r"- key: (\w+)", render):
    if re.search(r"PASSWORD|SECRET|TOKEN|API_KEY|_KEY$", key) and env_value(key):
        fail(f"render.yaml: {key} has a literal value; secrets must be `sync: false`")
if "ipAllowList: []" not in render:
    fail("render.yaml: the database must set ipAllowList: [] (private network only)")
if "autoDeployTrigger: checksPass" not in render:
    fail("render.yaml: autoDeployTrigger should be checksPass (deploy only after CI passes)")
health = re.search(r"healthCheckPath: (\S+)", render)
if not health or health.group(1) != "/health/ready":
    fail("render.yaml: healthCheckPath must be /health/ready")
regions = set(re.findall(r"region: (\w+)", render))
if len(regions) != 1:
    fail(f"render.yaml: the API and database must share one region (found {sorted(regions)})")
db_plan = re.search(r"databases:\n(?:.*\n)*?\s+plan: (\S+)", render)
if db_plan and db_plan.group(1) == "free":
    notes.append("render.yaml: database plan 'free' has no backups and expires after 30 days")
if "--proxy-headers" not in render:
    fail("render.yaml: start command needs --proxy-headers (real client IP for rate limiting)")
main_py = (ROOT / "backend" / "app" / "main.py").read_text(encoding="utf8")
if '@app.get("/health/ready"' not in main_py:
    fail("backend: /health/ready route missing")

# ---- vercel.json and the production build setting --------------------------------------------
vercel = json.loads((ROOT / "frontend" / "vercel.json").read_text(encoding="utf8"))
api_host = f"https://{service_name}.onrender.com"
rewrites = {r["source"]: r["destination"] for r in vercel.get("rewrites", [])}
for source in ("/api/:path*", "/health", "/health/ready"):
    destination = rewrites.get(source, "")
    if not destination.startswith(api_host + "/"):
        fail(f"vercel.json: rewrite {source} must go to {api_host} (render.yaml service name)")
headers = {h["key"].lower(): h["value"] for rule in vercel.get("headers", []) if rule["source"] == "/(.*)" for h in rule["headers"]}
csp = headers.get("content-security-policy", "")
if "default-src 'self'" not in csp or "'unsafe-inline'" in csp or "'unsafe-eval'" in csp or "frame-ancestors 'none'" not in csp:
    fail("vercel.json: Content-Security-Policy must be strict (self only, no inline/eval, no framing)")
for header in ("strict-transport-security", "x-content-type-options", "x-frame-options", "referrer-policy"):
    if header not in headers:
        fail(f"vercel.json: missing {header}")
env_production = (ROOT / "frontend" / ".env.production").read_text(encoding="utf8")
if not re.search(r"^VITE_API_BASE_URL=\s*$", env_production, re.M):
    fail("frontend/.env.production: VITE_API_BASE_URL must be empty (same-origin /api)")
if re.search(r"^VITE_\w*(SECRET|PASSWORD|TOKEN|KEY)\w*=", env_production, re.M | re.I):
    fail("frontend/.env.production: VITE_* values are public; never put secrets there")

# ---- .gitignore -----------------------------------------------------------------------------------
def ignored(path: str) -> bool:
    return subprocess.run(["git", "check-ignore", "-q", path], cwd=ROOT).returncode == 0


for sample in (".env", "backend/.env.production", "backend/qa_smart_ai.db", "x.sqlite3", "backend/backups/a.dump",
               "a.dump", "server.key", "cert.pem", "qa-evidence/review-accounts.local.json", "credentials.json"):
    if not ignored(sample):
        fail(f".gitignore does not cover {sample}")
if ignored("frontend/.env.production") or ignored("render.yaml") or ignored("frontend/vercel.json"):
    fail(".gitignore hides a required deployment file")

# ---- what Git would publish -------------------------------------------------------------------
listing = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout.split("\n")
files = [f for f in listing if f and (ROOT / f).is_file()]
patterns = {
    "private key": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "AWS access key": re.compile(r"AKIA[0-9A-Z]{16}"),
    "GitHub token": re.compile(r"\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}"),
    "OpenAI-style key": re.compile(r"\bsk-[A-Za-z0-9_-]{24,}"),
    "Slack token": re.compile(r"xox[abpr]-[A-Za-z0-9-]{10,}"),
    "database URL with password": re.compile(r"postgres(?:ql)?://[^:\s/@]+:(?!<|\$|\*|password\b)[^@\s]{6,}@(?!localhost:5432/postgres)"),
}
local_secrets: list[str] = []
local_root = Path(os.environ.get("LOCALAPPDATA", "~")).expanduser() / "qa-smart-ai"
for candidate in (local_root / "postgres" / "credentials.json", ROOT / "qa-evidence" / "review-accounts.local.json",
                  local_root / "prodsim" / "bootstrap-admin.json"):
    if candidate.is_file():
        data = json.loads(candidate.read_text(encoding="utf-8-sig"))
        values = [data.get("password")] + [v.get("password") for v in data.values() if isinstance(v, dict)]
        local_secrets += [v for v in values if isinstance(v, str) and len(v) >= 8]
if local_secrets:
    notes.append(f"searched for {len(local_secrets)} local test secret value(s) as well")
for name in files:
    path = ROOT / name
    lower = name.lower()
    if lower.endswith((".db", ".sqlite", ".sqlite3", ".dump", ".pem", ".key", ".p12", ".pfx")) or re.search(r"(^|/)\.env($|\.)(?!example$|production$)", lower):
        fail(f"would publish a sensitive file type: {name}")
        continue
    if path.stat().st_size > 5 * 1024 * 1024:
        fail(f"would publish a large file (>5 MB): {name}")
        continue
    try:
        text = path.read_text(encoding="utf8", errors="ignore")
    except OSError:
        continue
    # A line may opt out with an explicit "# not-a-secret" marker (synthetic values in tests), so every
    # exception stays visible in review.
    scanned = "\n".join(line for line in text.splitlines() if "# not-a-secret" not in line)
    for rule, pattern in patterns.items():
        if pattern.search(scanned):
            fail(f"{name}: contains a {rule}")
    if any(secret in text for secret in local_secrets):
        fail(f"{name}: contains a local test secret")

print(f"Checked render.yaml, frontend/vercel.json, frontend/.env.production, .gitignore and {len(files)} files Git would publish.")
for note in notes:
    print(f"note: {note}")
if problems:
    print(f"{len(problems)} problem(s):")
    for problem in problems:
        print(f"  - {problem}")
    sys.exit(1)
print("OK: deployment configuration consistent; nothing sensitive would be published.")
