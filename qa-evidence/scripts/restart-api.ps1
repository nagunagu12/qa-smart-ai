param([string]$DbName = 'qa-e2e.sqlite3', [int]$Workers = 1, [switch]$NoSeed,
      [string]$PgDatabase = '', [string]$ImportSqlite = '', [string]$Http = '', [string]$Loop = '')
# Restart only the QA Smart AI API on 127.0.0.1:8120 against an isolated synthetic database.
# SQLite (default): a file in qa-evidence/databases. Never points at backend/qa_smart_ai.db.
# PostgreSQL (-PgDatabase qa_<name>): a database on the local test server (127.0.0.1:55432), recreated
#   empty unless -NoSeed; -ImportSqlite <file in qa-evidence/databases> loads a synthetic SQLite seed into it.
#   The connection URL is built here from %LOCALAPPDATA%\qa-smart-ai\postgres\credentials.json and never printed.
# Safety first (before anything is stopped): review databases hold data people use and are never
# dropped/recreated by this script.
if ($PgDatabase -match '^qa_review' -and -not $NoSeed) { throw "Refusing to recreate $PgDatabase (it holds review data). Use -NoSeed, or start-local.ps1." }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$databases = Join-Path $PSScriptRoot '..\databases'
$logs = Join-Path $PSScriptRoot '..\logs\api'
$python = Join-Path $root 'backend\.venv\Scripts\python.exe'
New-Item -ItemType Directory -Force $databases, $logs | Out-Null
$listener = Get-NetTCPConnection -State Listen -LocalPort 8120 -ErrorAction SilentlyContinue
foreach ($l in $listener) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)"
  if ($proc.CommandLine -match 'uvicorn backend\.app\.main:app' -or $proc.CommandLine -match 'multiprocessing') {
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)"
    $target = if ($parent -and $parent.CommandLine -match 'uvicorn backend\.app\.main:app') { $parent.ProcessId } else { $proc.ProcessId }
    taskkill /PID $target /T /F | Out-Null
  }
}
Start-Sleep -Seconds 2
$env:QA_SMART_AI_DATABASE_PATH = (Join-Path (Resolve-Path $databases).Path $DbName)
$env:QA_SMART_AI_ALLOWED_ORIGINS = 'http://127.0.0.1:5183,http://localhost:5183'
$env:AI_PROVIDER = 'mock'
Remove-Item Env:LLM_API_KEY -ErrorAction SilentlyContinue
Remove-Item Env:QA_SMART_AI_DATABASE_URL -ErrorAction SilentlyContinue
$runName = [System.IO.Path]::GetFileNameWithoutExtension($DbName)
$import = ''
if ($PgDatabase) {
  if ($PgDatabase -notmatch '^qa_[a-z0-9_]{1,50}$') { throw 'PgDatabase must look like qa_<letters/digits/_>' }
  $withPg = Join-Path $PSScriptRoot 'with_pg.py'
  if (-not $NoSeed) {
    & $python -I $withPg "drop:$PgDatabase" | Out-Null
    & $python -I $withPg "create:$PgDatabase" | Out-Null
  }
  $c = Get-Content (Join-Path $env:LOCALAPPDATA 'qa-smart-ai\postgres\credentials.json') -Raw | ConvertFrom-Json
  $env:QA_SMART_AI_DATABASE_URL = "postgresql://$($c.user):$([uri]::EscapeDataString($c.password))@$($c.host):$($c.port)/$PgDatabase"
  $env:QA_SMART_AI_PG_BIN = Join-Path $env:LOCALAPPDATA 'qa-smart-ai\postgres\pgsql\bin'
  $env:QA_SMART_AI_BACKUP_DIR = Join-Path (Resolve-Path $databases).Path 'pg-backups'
  $runName = $PgDatabase
  if ($ImportSqlite -and -not $NoSeed) {
    $source = Join-Path (Resolve-Path $databases).Path $ImportSqlite
    Push-Location $root
    $import = (& $python -m backend.app.manage db-import-sqlite --source $source --check-ports 8120 2>&1 | Select-Object -First 1) -join ' '
    Pop-Location
  }
}
$arguments = @('-m', 'uvicorn', 'backend.app.main:app', '--host', '127.0.0.1', '--port', '8120')
if ($Http) { $arguments += @('--http', $Http) }
if ($Loop) { $arguments += @('--loop', $Loop) }
if ($Workers -gt 1) { $arguments += @('--workers', "$Workers") }
# One log pair per database/run so a later restart never overwrites earlier evidence.
$p = Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput "$logs\api.out.$runName.log" -RedirectStandardError "$logs\api.err.$runName.log" -PassThru
$h = ''
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 500
  try { $h = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8120/health -TimeoutSec 2).Content; break } catch {}
}
$seed = ''
if (-not $NoSeed) {
  # Synthetic Admin / Manager / QA Tester / Viewer accounts; passwords go only to the git-ignored JSON file.
  $seedScript = Join-Path $PSScriptRoot 'seed_accounts.py'
  $accounts = Join-Path $PSScriptRoot '..\review-accounts.local.json'
  $seed = & $python -I $seedScript $env:QA_SMART_AI_DATABASE_PATH $accounts
}
$where = if ($PgDatabase) { "postgresql:$PgDatabase workers=$Workers" } else { "db=$env:QA_SMART_AI_DATABASE_PATH" }
"API PID $($p.Id) $where health=$h $import $seed"
