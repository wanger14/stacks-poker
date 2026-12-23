#!/usr/bin/env bash
# Applies the migrations to a throwaway local Postgres and runs every *_test.sql
# file in its own fresh database. Needs Postgres 15+ binaries (initdb, pg_ctl, psql).
# Usage: supabase/tests/run-local.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DATA="$(mktemp -d)"
PORT="${PG_PORT:-54329}"
trap '"$BIN/pg_ctl" -D "$DATA" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DATA"' EXIT
"$BIN/initdb" -D "$DATA" -U postgres >/dev/null 2>&1
"$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA" -l "$DATA/log" start >/dev/null
PSQL=(psql -h "$DATA" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -o /dev/null)
shopt -s nullglob
tests=("$HERE"/*_test.sql)
[ ${#tests[@]} -gt 0 ] || { echo "No *_test.sql files found in $HERE (can this user read it?)" >&2; exit 1; }
for t in "${tests[@]}"; do
  db="t_$(basename "$t" .sql)"
  "${PSQL[@]}" -c "create database $db"
  "${PSQL[@]}" -d "$db" -f "$HERE/auth_stub.sql"
  for f in "$HERE"/../migrations/*.sql; do "${PSQL[@]}" -d "$db" -f "$f"; done
  "${PSQL[@]}" -d "$db" -f "$t"
  echo "✓ $(basename "$t")"
done
echo "ALL DATABASE TESTS PASSED"
