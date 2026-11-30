param([switch]$KeepDatabase)
# Stops the local QA Smart AI website (5183) and API (8120), then the local PostgreSQL server.
# Data is not affected. Use -KeepDatabase to leave PostgreSQL running.
foreach ($port in 5183, 8120) {
  foreach ($l in (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)"
    if ($proc.CommandLine -match 'qa-smart-ai|uvicorn backend\.app\.main:app|vite') {
      $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)"
      $target = if ($parent -and $parent.CommandLine -match 'uvicorn backend\.app\.main:app|npm') { $parent.ProcessId } else { $proc.ProcessId }
      taskkill /PID $target /T /F | Out-Null
      "Stopped port $port"
    }
  }
}
if (-not $KeepDatabase) {
  $pgRoot = Join-Path $env:LOCALAPPDATA 'qa-smart-ai\postgres'
  & (Join-Path $pgRoot 'pgsql\bin\pg_ctl.exe') -D (Join-Path $pgRoot 'data') -m fast stop | Out-Null
  'Stopped PostgreSQL'
}
