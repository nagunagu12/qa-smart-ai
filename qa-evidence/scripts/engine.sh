#!/usr/bin/env bash
# Sourced by the runners. ENGINE=postgres runs every suite on its own fresh PostgreSQL database
# (local test server) with API_WORKERS API processes; otherwise SQLite as before. Default 1: on Windows,
# uvicorn workers sharing one listening socket miss accept wake-ups (requests stall until another
# connection arrives; diagnosed in Phase 3). Linux production can use several workers.
ENGINE="${ENGINE:-sqlite}"
# restart-api.ps1 arguments for a run whose SQLite file would be "$1".
db_args() {
  if [ "$ENGINE" = postgres ]; then
    local name="${1%.sqlite3}"
    name="qa_$(echo "$name" | tr 'A-Z.-' 'a-z__' | sed 's/^qa_//')"
    echo "-PgDatabase $name -Workers ${API_WORKERS:-1}"
  else
    echo "-DbName $1 -Workers ${API_WORKERS:-1}"
  fi
}
