#!/usr/bin/env bash
# Copies our own files (not Supabase's) into the database folder on the server, including
# db/migrations/ (as migrations/) for cloud-copy.sh:
#   deploy/db/sync.sh [target-dir]        default /home/deploy/sidana-db
# Safe to run on a live install: it never touches the data, .env, pgbackrest.env or cloud-source.env.
# A changed override or pgbackrest.conf takes effect on the next `docker compose up -d`.
set -euo pipefail
TARGET=${1:-/home/deploy/sidana-db}
HERE=$(cd "$(dirname "$0")" && pwd)

[[ -d "$TARGET" ]] || { echo "Stop: $TARGET doesn't exist. Run fetch-upstream.sh first." >&2; exit 1; }
install -m 644 "$HERE/docker-compose.override.yml" "$HERE/pgbackrest.conf" \
  "$HERE/postgres.Dockerfile" "$HERE/pgbackrest.env.example" "$TARGET/"
install -d -m 755 "$TARGET/backup"
install -m 644 "$HERE/backup/tools.Dockerfile" "$TARGET/backup/"
install -m 755 "$HERE"/backup/*.sh "$TARGET/backup/"
install -m 755 "$HERE/cloud-copy.sh" "$TARGET/"
install -d -m 755 "$TARGET/migrations"
rm -f "$TARGET"/migrations/*.sql
if compgen -G "$HERE/../../db/migrations/*.sql" >/dev/null; then
  install -m 644 "$HERE"/../../db/migrations/*.sql "$TARGET/migrations/"
fi
install -d -m 700 "$TARGET/backups"
echo "Synced deploy/db into $TARGET."
