#!/usr/bin/env bash
# Builds the two local images used by the database and its backups:
#   sidana/postgres-pgbackrest   the db service (postgres.Dockerfile)
#   sidana/db-backup-tools       age + rclone, for the recovery kit (tools.Dockerfile)
# Plain `docker build`, with a time limit: `docker compose build` can hang on this server.
set -euo pipefail
cd "$(dirname "$0")/.."

PG_TAG=$(sed -n 's/^FROM supabase\/postgres:\(.*\)$/\1/p' postgres.Dockerfile)
[[ -n "$PG_TAG" ]] || { echo "Can't read the Postgres version from postgres.Dockerfile" >&2; exit 1; }
want=$(grep -o 'supabase/postgres:[^"[:space:]]*' docker-compose.yml | head -n 1)
[[ "$want" == "supabase/postgres:$PG_TAG" ]] \
  || { echo "Stop: upstream uses $want but postgres.Dockerfile builds on $PG_TAG" >&2; exit 1; }

timeout 900 docker build -q -f postgres.Dockerfile -t "sidana/postgres-pgbackrest:$PG_TAG" . >/dev/null
timeout 600 docker build -q -f backup/tools.Dockerfile -t sidana/db-backup-tools:local backup >/dev/null
docker run --rm --entrypoint pgbackrest "sidana/postgres-pgbackrest:$PG_TAG" version
echo "Images ready."
