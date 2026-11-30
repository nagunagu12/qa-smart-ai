# Restart only the QA Smart AI frontend on 127.0.0.1:5183 (pointing at the API on 8120).
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$log = Join-Path $PSScriptRoot '..\logs\api'
New-Item -ItemType Directory -Force $log | Out-Null
$l = Get-NetTCPConnection -State Listen -LocalPort 5183 -ErrorAction SilentlyContinue | Select-Object -First 1
if ($l) {
  $vite = Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)"
  $npm = Get-CimInstance Win32_Process -Filter "ProcessId=$($vite.ParentProcessId)"
  $target = if ($npm -and $npm.CommandLine -match 'npm-cli\.js|npm\.cmd') { $npm.ProcessId } else { $vite.ProcessId }
  if ($vite.CommandLine -match 'qa-smart-ai\\frontend') { taskkill /PID $target /T /F | Out-Null }
}
Start-Sleep -Seconds 2
$env:VITE_API_BASE_URL = 'http://127.0.0.1:8120'
$p = Start-Process -FilePath 'C:\Program Files\nodejs\npm.cmd' -ArgumentList 'run','dev','--','--host','127.0.0.1','--port','5183','--strictPort' -WorkingDirectory "$root\frontend" -WindowStyle Hidden -RedirectStandardOutput "$log\web.out.log" -RedirectStandardError "$log\web.err.log" -PassThru
$code = 0
for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 700; try { $code = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:5183/ -TimeoutSec 2).StatusCode; break } catch {} }
"frontend PID $($p.Id) status=$code"
