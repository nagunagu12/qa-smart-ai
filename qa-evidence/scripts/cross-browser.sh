#!/usr/bin/env bash
# Runs the functional E2E, layout/dark-mode, authentication and workspace suites on each browser engine,
# each against its own fresh, isolated synthetic database. Output goes to log files only.
# Usage: BROWSERS="edge chrome firefox webkit" bash cross-browser.sh
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # qa-evidence/scripts
Q="$(dirname "$S")"                                   # qa-evidence
source "$S/engine.sh"
LOG="$Q/logs/cross-browser"; [ "$ENGINE" = postgres ] && LOG="$Q/logs/cross-browser-postgres"; mkdir -p "$LOG"
restart() { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$S/restart-api.ps1" $(db_args "$1") > "$2" 2>&1 < /dev/null; }
for b in ${BROWSERS:-edge chrome firefox webkit}; do
  restart "qa-xb-$b-$(date +%H%M%S).sqlite3" "$LOG/$b-restart.log"
  cd "$S/ui" || exit 1
  BROWSER=$b node e2e.js > "$LOG/$b-e2e.log" 2>&1 < /dev/null
  BROWSER=$b node ui-layout.js > "$LOG/$b-layout.log" 2>&1 < /dev/null
  restart "qa-xb-auth-$b-$(date +%H%M%S).sqlite3" "$LOG/$b-auth-restart.log"
  BROWSER=$b node e2e-auth.js > "$LOG/$b-auth.log" 2>&1 < /dev/null
  restart "qa-xb-ws-$b-$(date +%H%M%S).sqlite3" "$LOG/$b-ws-restart.log"
  BROWSER=$b node e2e-workspace.js > "$LOG/$b-workspace.log" 2>&1 < /dev/null
  echo "$b done: $(grep -h '^TOTAL' "$LOG/$b-e2e.log" "$LOG/$b-layout.log" "$LOG/$b-auth.log" "$LOG/$b-workspace.log" | tr '\n' ' ')"
done
echo "ALL BROWSERS COMPLETE"
