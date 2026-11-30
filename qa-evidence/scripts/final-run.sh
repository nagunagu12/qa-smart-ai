#!/usr/bin/env bash
# Final Edge verification on one fresh isolated synthetic database. All output to log files.
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # qa-evidence/scripts
Q="$(dirname "$S")"                                   # qa-evidence
ROOT="$(dirname "$Q")"                                # project root
source "$S/engine.sh"
L="$Q/logs/final-run"; [ "$ENGINE" = postgres ] && L="$Q/logs/final-run-postgres"
mkdir -p "$L" "$Q/results"; rm -f "$L"/*
PY="$ROOT/backend/.venv/Scripts/python.exe"
DB="qa-final-$(date +%H%M%S).sqlite3"
ps() { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$@" < /dev/null; }

ps "$S/restart-api.ps1" $(db_args "$DB") > "$L/1-restart.log" 2>&1
cd "$S/ui" || exit 1
BROWSER=edge node e2e.js > "$L/2-e2e.log" 2>&1 < /dev/null;              echo "e2e:   $(grep '^TOTAL' "$L/2-e2e.log")"
BROWSER=edge node e2e-extra.js > "$L/3-extra.log" 2>&1 < /dev/null;      echo "extra: $(grep '^TOTAL' "$L/3-extra.log")"
"$PY" -I "$S/api_checks.py" "$Q/results/final-$ENGINE-api.json" > "$L/4-api.log" 2>&1;    echo "api:   $(grep '^TOTAL' "$L/4-api.log")"
"$PY" -I "$S/load_test.py" "$Q/results/final-$ENGINE-load.json" > "$L/5-load.log" 2>&1;   echo "load:  $(grep -E '^(PASS|FAIL)' "$L/5-load.log" | tr '\n' ' ')"

# Restart persistence: snapshot, restart API on the same DB and the frontend, snapshot again
"$PY" -I "$S/snapshot.py" "$Q/results/final-$ENGINE-snap-before.json" > "$L/6-persist.log" 2>&1
ps "$S/restart-api.ps1" $(db_args "$DB") -NoSeed >> "$L/6-persist.log" 2>&1  # same accounts and passwords must still work
ps "$S/restart-web.ps1" >> "$L/6-persist.log" 2>&1
"$PY" -I "$S/snapshot.py" "$Q/results/final-$ENGINE-snap-after.json" >> "$L/6-persist.log" 2>&1
if cmp -s "$Q/results/final-$ENGINE-snap-before.json" "$Q/results/final-$ENGINE-snap-after.json"; then echo "PERSIST: IDENTICAL" | tee -a "$L/6-persist.log"; else echo "PERSIST: DIFFERENT" | tee -a "$L/6-persist.log"; fi
cd "$S/ui" && node -e "
const {open,go,API}=require('./lib');(async()=>{const {browser,page,errors}=await open();
const s=(await (await fetch(API+'/api/v1/reports/summary')).json()).summary;await go(page,'Dashboard');
const d=(await page.locator('main').innerText()).replace(/\s+/g,' ');
const ok=d.includes('Total test cases '+s.total_test_cases)&&d.includes('Failed tests '+s.failed_tests)&&d.includes('Open bugs '+s.open_bugs);
console.log('PERSIST-UI: '+(ok&&errors.length===0?'PASS':'FAIL')+' '+JSON.stringify({total:s.total_test_cases,failed:s.failed_tests,openBugs:s.open_bugs,errors}));await browser.close()})()" >> "$L/6-persist.log" 2>&1 < /dev/null
grep 'PERSIST-UI' "$L/6-persist.log"
echo "FINAL RUN COMPLETE db=$DB"
