param([string]$Database = 'qa_review_phase3', [switch]$Restart)
# Starts the local QA Smart AI environment without touching any data:
#   1. the local PostgreSQL test server (127.0.0.1:55432) if it is not running,
#   2. the API on http://127.0.0.1:8120 against the existing review database (never recreated, never reseeded),
#   3. the website on http://127.0.0.1:5183 .
# Services that are already running are left as they are (use -Restart to restart the API and website).
# Usage (from the project folder):  powershell -ExecutionPolicy Bypass -File qa-evidence\scripts\start-local.ps1
$ErrorActionPreference = 'Stop'
$pgRoot = Join-Path $env:LOCALAPPDATA 'qa-smart-ai\postgres'
$pgCtl = Join-Path $pgRoot 'pgsql\bin\pg_ctl.exe'
$pgData = Join-Path $pgRoot 'data'
function Test-Port([int]$port) { [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) }

# 1. PostgreSQL
if (-not (Test-Path $pgCtl)) { throw "Local PostgreSQL not found under $pgRoot (see README: PostgreSQL)." }
if (Test-Port 55432) {
  "PostgreSQL : already running on 127.0.0.1:55432"
} else {
  # Through cmd with output to a file: PostgreSQL inherits pg_ctl's output handles, so a PowerShell
  # pipe here would never close and the script would wait forever.
  $out = Join-Path $pgRoot 'pgctl.out'
  cmd /c "`"$pgCtl`" -D `"$pgData`" -l `"$(Join-Path $pgRoot 'startup.log')`" -w start > `"$out`" 2>&1"
  for ($i = 0; $i -lt 30 -and -not (Test-Port 55432); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Test-Port 55432)) { throw 'PostgreSQL did not start; see startup.log in the PostgreSQL folder.' }
  "PostgreSQL : started on 127.0.0.1:55432"
}
# After an unclean shutdown (power loss, killed process) PostgreSQL first recovers and syncs its files;
# that can take a few minutes. Wait until it accepts connections before starting the API.
$isReady = Join-Path $pgRoot 'pgsql\bin\pg_isready.exe'
for ($i = 0; $i -lt 180; $i++) {
  & $isReady -h 127.0.0.1 -p 55432 -q
  if ($LASTEXITCODE -eq 0) { break }
  if ($i % 6 -eq 0) { "PostgreSQL : recovering, waiting for it to accept connections..." }
  Start-Sleep -Seconds 5
}
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL is not accepting connections after 15 minutes; see the log folder in the PostgreSQL data directory.' }
"PostgreSQL : accepting connections"

# 2. API (existing data kept: -NoSeed never drops, recreates or reseeds the database)
if ((Test-Port 8120) -and -not $Restart) {
  "API        : already running on http://127.0.0.1:8120"
} else {
  $api = & (Join-Path $PSScriptRoot 'restart-api.ps1') -PgDatabase $Database -NoSeed
  "API        : started ($Database)"
}

# 3. Website
if ((Test-Port 5183) -and -not $Restart) {
  "Website    : already running on http://127.0.0.1:5183"
} else {
  $web = & (Join-Path $PSScriptRoot 'restart-web.ps1')
  "Website    : started"
}

# Checks
$ready = 'not ready'
for ($i = 0; $i -lt 30; $i++) {
  try { $ready = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8120/health/ready -TimeoutSec 10).Content; break } catch { Start-Sleep -Seconds 2 }
}
$site = try { (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:5183/ -TimeoutSec 10).StatusCode } catch { 'not reachable' }
"API ready  : $ready"
"Website    : HTTP $site"
''
'Open  http://127.0.0.1:5183/   (use 127.0.0.1, not "localhost": the sign-in cookie needs the same host as the API)'
