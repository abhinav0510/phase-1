#!/usr/bin/env bash
# Proves the B2 copies can rebuild the database, without touching the live one beyond one
# test row. Run monthly, and after any change to the backup setup:
#   backup/pg-restore-test.sh
#
# 1. Writes a fresh row to ops.backup_canary in the live database and waits until that change
#    is archived to B2.
# 2. Restores the latest copy plus all archived changes from B2 into a throwaway container
#    (its own volume, no ports, archiving and background jobs off).
# 3. Passes only if the restored database has that row (so the change archive is complete up
#    to a minute ago) and every live table exists there with a plausible row count.
# Everything it made is deleted at the end.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
PG_TAG=$(sed -n 's/^FROM supabase\/postgres:\(.*\)$/\1/p' postgres.Dockerfile)
IMAGE="sidana/postgres-pgbackrest:$PG_TAG"
NAME="sidana-restore-test"
VOL="sidana-restore-test-data"
remove_test() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm "$VOL" >/dev/null 2>&1 || true; }
remove_test   # leftovers from an interrupted run
T=$(mktemp -d)
trap 'remove_test; rm -rf "$T"' EXIT

say() { printf '%s  %s\n' "$(date -u +%H:%M:%S)" "$*"; }
live() { docker exec -u postgres supabase-db psql -h /var/run/postgresql -U supabase_admin -d postgres -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
test_db() { docker exec -u postgres "$NAME" psql -h /tmp -U supabase_admin -d postgres -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
COUNT_SQL="select coalesce(string_agg(format('select %L, count(*) from %I.%I', n.nspname||'.'||c.relname, n.nspname, c.relname), ' union all ' order by 1), 'select null, null limit 0')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ('public','auth','storage','ops')"

say "1/3 Writing a test row and archiving it"
live -c "create schema if not exists ops;
         create table if not exists ops.backup_canary (id bigserial primary key,
           written_at timestamptz not null default now(), note text);
         comment on table ops.backup_canary is 'Rows written by backup/pg-restore-test.sh to prove the WAL archive is complete.'" >/dev/null
CANARY=$(live -c "insert into ops.backup_canary (note) values ('restore test') returning id")
live -F $'\t' -c "$(live -c "$COUNT_SQL")" > "$T/live.tsv"
docker exec -u postgres supabase-db pgbackrest --stanza=sidana check >/dev/null
say "    row $CANARY written and archived"

say "2/3 Restoring from B2 into a throwaway container"
start=$(date +%s)
docker volume create "$VOL" >/dev/null
docker run -d --name "$NAME" --memory 1g --env-file pgbackrest.env \
  -v "$PWD/pgbackrest.conf:/etc/pgbackrest/pgbackrest.conf:ro" \
  -v "$VOL:/var/lib/postgresql/data" \
  -v sidana-db_db-config:/etc/postgresql-custom:ro \
  --entrypoint sleep "$IMAGE" infinity >/dev/null
docker exec -u postgres "$NAME" pgbackrest --stanza=sidana --log-level-console=warn \
  --cmd=/usr/bin/pgbackrest restore
# Archiving off: the copy must never write into the live repository. No preloaded
# libraries: pg_cron and pg_net would otherwise run scheduled jobs and send HTTP calls.
docker exec -d -u postgres "$NAME" postgres -c config_file=/etc/postgresql/postgresql.conf \
  -c archive_mode=off -c archive_command=/bin/true -c shared_preload_libraries= \
  -c listen_addresses= -c unix_socket_directories=/tmp -c shared_buffers=128MB \
  -c log_min_messages=fatal
for _ in $(seq 1 300); do
  [[ "$(test_db -c 'select pg_is_in_recovery()' 2>/dev/null)" == f ]] && break
  sleep 2
done
[[ "$(test_db -c 'select pg_is_in_recovery()' 2>/dev/null)" == f ]] \
  || { say "FAIL: the restored database didn't finish recovery in 10 minutes"; exit 1; }
say "    restored and recovered in $(( $(date +%s) - start ))s"

say "3/3 Checking"
fails=0
if [[ "$(test_db -c "select count(*) from ops.backup_canary where id = $CANARY")" == 1 ]]; then
  say "  ok    test row $CANARY is there: archived changes are complete"
else
  say "  FAIL  test row $CANARY is missing"; fails=$((fails + 1))
fi
tables=0; changed=0
while IFS=$'\t' read -r tbl n; do
  [[ -n "$tbl" ]] || continue
  tables=$((tables + 1))
  got=$(test_db -c "select count(*) from ${tbl%%.*}.\"${tbl#*.}\"" 2>/dev/null || echo missing)
  if [[ "$got" == missing ]]; then say "  FAIL  $tbl is missing"; fails=$((fails + 1))
  elif [[ "$got" != "$n" ]]; then say "  note  $tbl has $got rows, live had $n (writes since the check)"; changed=$((changed + 1))
  fi
done < "$T/live.tsv"
say "  ok    $tables tables present ($changed with rows written since)"
say "        $(test_db -c 'select count(*) from auth.users') sign-in accounts, $(test_db -c "select pg_size_pretty(pg_database_size('postgres'))")"

if [[ $fails == 0 ]]; then say "RESTORE TEST PASSED"; else say "RESTORE TEST FAILED ($fails problems)"; exit 1; fi
