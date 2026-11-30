#!/usr/bin/env bash
# Interleaved engine comparison: for each user count, SQLite then PostgreSQL, back to back, so both
# see the same background load on this machine. Each run starts the API on a fresh copy of the
# same synthetic seed (PostgreSQL: the seed is imported with manage db-import-sqlite).
# Usage: LABEL=p3cmp ROUNDS=1 bash perf-compare.sh
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
Q="$(dirname "$S")"; ROOT="$(dirname "$Q")"
PY="$ROOT/backend/.venv/Scripts/python.exe"
LABEL="${LABEL:-cmp}"
L="$Q/logs/perf"; mkdir -p "$L" "$Q/results"
for round in $(seq 1 "${ROUNDS:-1}"); do
  for n in ${LEVELS:-1 5 10 20}; do
    for engine in sqlite postgres; do
      tag="$LABEL-r$round-$engine-$n"
      DB="perf-$tag.sqlite3"
      cp "$Q/databases/perf-seed.sqlite3" "$Q/databases/$DB"
      if [ "$engine" = postgres ]; then
        args="-PgDatabase qa_$(echo "$tag" | tr 'A-Z.-' 'a-z__') -ImportSqlite $DB"
      else
        args="-DbName $DB"
      fi
      powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$S/restart-api.ps1" $args -Workers 1 > "$L/$tag-restart.log" 2>&1 < /dev/null
      LOAD_WORKERS=$n "$PY" -I "$S/load_test.py" "$Q/results/perf-$tag.json" > "$L/$tag.log" 2>&1
      p95=$("$PY" -I -c "import json,sys;d=json.load(open(sys.argv[1]))['report'];print(' '.join(f\"{k}={v['p95']}\" for k,v in d['latency_ms'].items()), f\"rps={d['throughput_rps']}\")" "$Q/results/perf-$tag.json")
      echo "round $round users=$n $engine: $(grep -E '^(PASS|FAIL)' "$L/$tag.log" | awk '{print $2"="$1}' | tr '\n' ' ') p95[$p95]"
    done
  done
done
echo "COMPARISON COMPLETE ($LABEL)"
