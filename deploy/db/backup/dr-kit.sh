#!/usr/bin/env bash
# The recovery kit: everything besides the data that a rebuild on a new server needs.
#   .env              JWT secret, API keys, passwords (without it every app key changes)
#   pgbackrest.env    the B2 key and the passphrase that unlocks the database copies
#   db-config/        Postgres config volume, incl. pgsodium_root.key (Supabase Vault's key)
#   .supabase-version the pinned upstream release
# It is encrypted to the same age public key(s) as the app's backups, so the server can't
# read old kits and the private key you already keep opens it. Uploaded to
# sidana-backups/db-kit/ only when something changed.
#   backup/dr-kit.sh [--force]
set -euo pipefail
cd "$(dirname "$0")/.."
APP_ENV=${APP_BACKUP_ENV:-/srv/sidana/backup.env}   # age recipient + B2 settings, shared with the app
[[ -r "$APP_ENV" ]] || { echo "Recovery kit: $APP_ENV isn't readable" >&2; exit 1; }
for f in .env pgbackrest.env .supabase-version; do
  [[ -r "$f" ]] || { echo "Recovery kit: $f is missing" >&2; exit 1; }
done
FORCE=0; [[ "${1:-}" == --force ]] && FORCE=1

# Runs as root in the container only to read the config volume (owned by Postgres).
docker run --rm --network bridge --env-file "$APP_ENV" -e FORCE=$FORCE -e OWNER="$(id -u):$(id -g)" \
  -v "$PWD/.env:/kit/sidana-db/.env:ro" \
  -v "$PWD/pgbackrest.env:/kit/sidana-db/pgbackrest.env:ro" \
  -v "$PWD/.supabase-version:/kit/sidana-db/.supabase-version:ro" \
  -v sidana-db_db-config:/kit/db-config:ro \
  -v "$PWD/backups:/state" \
  sidana/db-backup-tools:local sh -euc '
    export HOME=/tmp RCLONE_CONFIG=/tmp/rclone.conf; : > "$RCLONE_CONFIG"; umask 077
    cd /kit
    sum=$(find . -type f | sort | xargs sha256sum | sha256sum | cut -c1-64)
    if [ "$FORCE" != 1 ] && [ "$(cat /state/dr-kit.sha256 2>/dev/null)" = "$sum" ]; then
      echo "Recovery kit unchanged"; exit 0
    fi
    [ -n "${BACKUP_AGE_RECIPIENT:-}" ] || { echo "BACKUP_AGE_RECIPIENT is not set" >&2; exit 1; }
    [ -n "${BACKUP_REMOTE:-}" ] || { echo "BACKUP_REMOTE is not set" >&2; exit 1; }
    args=""; for r in $BACKUP_AGE_RECIPIENT; do args="$args -r $r"; done
    name="db-kit-$(date -u +%Y-%m-%dT%H%MZ).tar.age"
    tar -cf - . | age $args > "/tmp/$name"
    dest="${BACKUP_REMOTE%/}/db-kit/$name"
    rclone copyto --retries 3 "/tmp/$name" "$dest"
    [ "$(rclone lsjson "$dest" | jq ".[0].Size")" = "$(wc -c < "/tmp/$name" | tr -d " ")" ] \
      || { echo "Recovery kit upload could not be verified" >&2; exit 1; }
    echo "$sum" > /state/dr-kit.sha256; chown "$OWNER" /state/dr-kit.sha256
    echo "Recovery kit uploaded: db-kit/$name"'
