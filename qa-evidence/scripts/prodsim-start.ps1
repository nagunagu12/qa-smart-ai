param([string]$PgDatabase = 'qa_prodsim', [switch]$KeepData)
# Phase 4 production simulation (local, synthetic data):
#   API   : production mode (render.yaml settings) on 127.0.0.1:8130, PostgreSQL over TLS (sslmode=require added
#           automatically), first Admin bootstrapped from environment variables, then 4 review accounts seeded.
#   Front : deploy/local-vercel-sim.mjs serving frontend/dist on https://localhost:5190 with vercel.json applied.
# Secrets (database password, bootstrap password, TLS key) stay under %LOCALAPPDATA%\qa-smart-ai and are never printed.
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$python = Join-Path $root 'backend\.venv\Scripts\python.exe'
$sim = Join-Path $env:LOCALAPPDATA 'qa-smart-ai\prodsim'
$logs = Join-Path $PSScriptRoot '..\logs\prodsim'
New-Item -ItemType Directory -Force $logs | Out-Null
foreach ($port in 8130, 5190) {
  foreach ($l in (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)"
    if ($proc.CommandLine -match 'uvicorn backend\.app\.main:app|local-vercel-sim') { taskkill /PID $proc.ProcessId /T /F | Out-Null }
  }
}
Start-Sleep -Seconds 1
$withPg = Join-Path $PSScriptRoot 'with_pg.py'
if (-not $KeepData) { & $python -I $withPg "drop:$PgDatabase" | Out-Null; & $python -I $withPg "create:$PgDatabase" | Out-Null }
$c = Get-Content (Join-Path $env:LOCALAPPDATA 'qa-smart-ai\postgres\credentials.json') -Raw | ConvertFrom-Json
# Bootstrap Admin password: random, kept with the simulation files (outside the project).
$bootstrapFile = Join-Path $sim 'bootstrap-admin.json'
if (-not (Test-Path $bootstrapFile) -or -not $KeepData) {
  $pw = & $python -I -c "import secrets; print('Boot-' + secrets.token_urlsafe(18))"
  @{ email = 'bootstrap.admin@example.test'; password = $pw } | ConvertTo-Json | Set-Content -Encoding utf8 $bootstrapFile
}
$boot = Get-Content $bootstrapFile -Raw | ConvertFrom-Json
# Exactly the render.yaml environment, with local values for the URL and origin.
$env:QA_SMART_AI_ENV = 'production'
$env:QA_SMART_AI_DATABASE_URL = "postgresql://$($c.user):$([uri]::EscapeDataString($c.password))@$($c.host):$($c.port)/$PgDatabase"
$env:QA_SMART_AI_COOKIE_SECURE = 'true'
$env:QA_SMART_AI_COOKIE_SAMESITE = 'lax'
$env:QA_SMART_AI_API_DOCS = 'false'
$env:QA_SMART_AI_ALLOWED_ORIGINS = 'https://localhost:5190'
$env:QA_SMART_AI_SESSION_IDLE_MINUTES = '120'
$env:QA_SMART_AI_SESSION_MAX_HOURS = '12'
$env:QA_SMART_AI_PG_POOL_MIN = '4'
$env:QA_SMART_AI_PG_POOL_MAX = '10'
$env:AI_PROVIDER = 'mock'
$env:QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL = $boot.email
$env:QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD = $boot.password
Remove-Item Env:LLM_API_KEY, Env:QA_SMART_AI_DATABASE_PATH -ErrorAction SilentlyContinue
$uvArgs = @('-m', 'uvicorn', 'backend.app.main:app', '--host', '127.0.0.1', '--port', '8130', '--proxy-headers', '--forwarded-allow-ips', '127.0.0.1')
$api = Start-Process -FilePath $python -ArgumentList $uvArgs -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput "$logs\api.out.log" -RedirectStandardError "$logs\api.err.log" -PassThru
$h = ''
for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 500; try { $h = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8130/health/ready -TimeoutSec 2).Content; break } catch {} }
Remove-Item Env:QA_SMART_AI_BOOTSTRAP_ADMIN_EMAIL, Env:QA_SMART_AI_BOOTSTRAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
$seed = & $python -I (Join-Path $PSScriptRoot 'seed_accounts.py') (Join-Path $PSScriptRoot '..\databases\prodsim-unused.sqlite3') (Join-Path $PSScriptRoot '..\review-accounts.local.json')
$env:API_ORIGIN = 'http://127.0.0.1:8130'; $env:PORT = '5190'
$env:TLS_CERT = Join-Path $sim 'cert.pem'; $env:TLS_KEY = Join-Path $sim 'key.pem'
$web = Start-Process -FilePath 'C:\Program Files\nodejs\node.exe' -ArgumentList (Join-Path $root 'deploy\local-vercel-sim.mjs') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput "$logs\web.out.log" -RedirectStandardError "$logs\web.err.log" -PassThru
for ($i = 0; $i -lt 40; $i++) { if (Get-NetTCPConnection -State Listen -LocalPort 5190 -ErrorAction SilentlyContinue) { break }; Start-Sleep -Milliseconds 250 }
"prod-sim API PID $($api.Id) ready=$h; front PID $($web.Id) https://localhost:5190; $seed"
