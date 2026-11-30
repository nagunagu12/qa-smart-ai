#!/usr/bin/env bash
# Phase 4: the browser suites against the production simulation (HTTPS front with vercel.json headers,
# production-mode API, Secure cookies, PostgreSQL over TLS). Each suite group starts on a fresh database.
# Usage: BROWSERS="edge chrome firefox webkit" [SUITES="e2e layout extra auth workspace"] bash prodsim-regression.sh
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
Q="$(dirname "$S")"
LOG="$Q/logs/prodsim-regression"; mkdir -p "$LOG"
# Page and Node-side checks both go through the HTTPS front, as on the real site (same origin).
# NODE_TLS_REJECT_UNAUTHORIZED=0: the local self-signed certificate only; never set this elsewhere.
export BASE_URL="https://localhost:5190/" API_URL="https://localhost:5190" IGNORE_HTTPS_ERRORS=1 NODE_TLS_REJECT_UNAUTHORIZED=0
SUITES="${SUITES:-e2e layout extra auth workspace}"
want() { case " $SUITES " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
start() { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$S/prodsim-start.ps1" > "$1" 2>&1 < /dev/null; }
for b in ${BROWSERS:-edge chrome firefox webkit}; do
  cd "$S/ui" || exit 1
  if want e2e || want layout || { want extra && [ "$b" = edge ]; }; then
    start "$LOG/$b-start.log"
    want e2e && BROWSER=$b node e2e.js > "$LOG/$b-e2e.log" 2>&1 < /dev/null
    want layout && BROWSER=$b node ui-layout.js > "$LOG/$b-layout.log" 2>&1 < /dev/null
    if want extra && [ "$b" = edge ]; then BROWSER=$b node e2e-extra.js > "$LOG/$b-extra.log" 2>&1 < /dev/null; fi
  fi
  if want auth; then start "$LOG/$b-auth-start.log"; BROWSER=$b node e2e-auth.js > "$LOG/$b-auth.log" 2>&1 < /dev/null; fi
  if want workspace; then start "$LOG/$b-ws-start.log"; BROWSER=$b node e2e-workspace.js > "$LOG/$b-workspace.log" 2>&1 < /dev/null; fi
  echo "$b done: $(for f in e2e layout extra auth workspace; do [ -f "$LOG/$b-$f.log" ] && echo "$f[$(grep -h '^TOTAL' "$LOG/$b-$f.log")]"; done | tr '\n' ' ')"
done
echo "PRODSIM REGRESSION COMPLETE"
