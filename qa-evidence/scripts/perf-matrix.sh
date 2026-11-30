#!/usr/bin/env bash
# Load test at 1, 5, 10 and 20 concurrent users. Each level starts the API on a fresh copy of the
# same synthetic seed database (databases/perf-seed.sqlite3) so results are comparable.
# Usage: LABEL=baseline bash perf-matrix.sh
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
Q="$(dirname "$S")"; ROOT="$(dirname "$Q")"
PY="$ROOT/backend/.venv/Scripts/python.exe"
LABEL="${LABEL:-run}"
source "$S/engine.sh"
L="$Q/logs/perf"; mkdir -p "$L" "$Q/results"
for n in ${LEVELS:-1 5 10 20}; do
  DB="perf-$LABEL-$n.sqlite3"
  cp "$Q/databases/perf-seed.sqlite3" "$Q/databases/$DB"
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$S/restart-api.ps1" $(db_args "$DB") $([ "$ENGINE" = postgres ] && echo "-ImportSqlite $DB") > "$L/$LABEL-$n-restart.log" 2>&1 < /dev/null
  LOAD_WORKERS=$n "$PY" -I "$S/load_test.py" "$Q/results/perf-$LABEL-$n.json" > "$L/$LABEL-$n.log" 2>&1
  echo "$LABEL users=$n: $(grep -E '^(PASS|FAIL)' "$L/$LABEL-$n.log" | awk '{print $2"="$1}' | tr '\n' ' ')"
done
echo "PERF MATRIX COMPLETE ($LABEL)"
