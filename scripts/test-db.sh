#!/usr/bin/env bash
# Runs migrations + seed + SQL tests in a throwaway local Postgres cluster.
# Needs Postgres 15+ server binaries. Runs as root in CI containers by delegating to `postgres`.
set -euo pipefail
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"; PORT="${PGPORT:-54329}"
chmod 755 "$WORK"
run_as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$WORK"
trap 'run_as_pg "$PGBIN/pg_ctl -D $WORK/data stop -m immediate >/dev/null 2>&1 || true"; rm -rf "$WORK"' EXIT
run_as_pg "$PGBIN/initdb -D $WORK/data -A trust -E UTF8 >/dev/null"
run_as_pg "$PGBIN/pg_ctl -D $WORK/data -o '-p $PORT -k $WORK -c listen_addresses=' -l $WORK/log -w start >/dev/null"
PSQL="$PGBIN/psql -h $WORK -p $PORT -U postgres -v ON_ERROR_STOP=1 -q -X"
run_as_pg "$PSQL -d postgres -c 'create database app'"
for f in "$ROOT"/supabase/tests/00_auth_stub.sql "$ROOT"/supabase/migrations/*.sql "$ROOT"/supabase/seed.sql; do
  run_as_pg "$PSQL -d app -f $f"
done
for f in "$ROOT"/supabase/tests/[1-9]*.sql; do
  echo "== $(basename "$f")"; run_as_pg "$PSQL -d app -f $f"
done
echo "DB TESTS PASSED"
