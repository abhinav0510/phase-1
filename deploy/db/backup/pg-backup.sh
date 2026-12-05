#!/usr/bin/env bash
# The nightly database backup for the self-hosted Supabase (cron, 03:00 IST).
#   backup/pg-backup.sh [full|diff]
# Sunday nights take a full copy, other nights copy what changed since the last full one.
# Changes in between are archived continuously by Postgres itself (archive_command), so a
# restore can go to any moment of the last 14 days. After the copy it checks that archiving
# works, refreshes the recovery kit and writes backups/pg-status.json.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
umask 077
mkdir -p backups
exec 9> backups/.pg-backup.lock
flock -n 9 || { echo "A database backup is already running." >&2; exit 1; }
exec > >(tee -a backups/pg-backup.log) 2>&1

TYPE=${1:-}
if [[ -z "$TYPE" ]]; then
  # 21:30 UTC Saturday is 03:00 IST Sunday.
  if [[ $(date -u +%u) == 6 ]]; then TYPE="full"; else TYPE="diff"; fi
fi
[[ "$TYPE" == full || "$TYPE" == diff ]] || { echo "Usage: pg-backup.sh [full|diff]" >&2; exit 2; }

HB=$(sed -n 's/^PG_BACKUP_HEARTBEAT_URL=//p' pgbackrest.env 2>/dev/null | tail -n 1)
ping_hb() { [[ -n "$HB" ]] && curl -fsS -m 15 --retry 3 -o /dev/null --data-raw "$2" "${HB%/}$1" || true; }
pgbr() { docker exec -u postgres supabase-db pgbackrest --stanza=sidana "$@"; }

echo "=== $(date -u '+%Y-%m-%d %H:%M:%S UTC') $TYPE backup"
ping_hb /start ""
problems=()
pgbr --type="$TYPE" backup || problems+=("backup failed")
pgbr check || problems+=("archive check failed")
./backup/dr-kit.sh || problems+=("recovery kit failed")

info=$(pgbr info --output=json 2>/dev/null || echo '[]')
ok=$([[ ${#problems[@]} == 0 ]] && echo true || echo false)
printf '%s' "$info" | docker run --rm -i sidana/db-backup-tools:local jq \
  --argjson ok "$ok" --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg type "$TYPE" \
  --arg problems "$(IFS='|'; echo "${problems[*]:-}")" \
  '.[0] as $s | {ok: $ok, at: $at, type: $type,
     problems: ($problems | if . == "" then [] else split("|") end),
     status: $s.status.message,
     backups: [$s.backup[]? | {label, type, stopped: (.timestamp.stop | todate),
                               db_bytes: .info.size, repo_bytes: .info.repository.delta}],
     wal: {from: $s.archive[0].min, to: $s.archive[0].max}}' \
  > backups/pg-status.json.tmp && mv backups/pg-status.json.tmp backups/pg-status.json

if [[ "$ok" == true ]]; then
  echo "Database backup OK"
  ping_hb "" "OK $TYPE"
else
  echo "Database backup FAILED: ${problems[*]}"
  ping_hb /fail "FAILED: ${problems[*]}"
  exit 1
fi
