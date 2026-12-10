#!/usr/bin/env bash
# Applies the numbered SQL files in db/migrations/ to a Postgres database, in order, once each.
#
#   DATABASE_URL=postgres://... db/migrate.sh status     # what is applied, what is pending
#   DATABASE_URL=postgres://... db/migrate.sh plan       # list pending files, change nothing
#   DATABASE_URL=postgres://... db/migrate.sh apply      # apply pending files (asks first)
#
# Rules it enforces:
#   - Files are named NNNN_short_name.sql and applied in number order.
#   - Each file runs in its own transaction: it applies completely or not at all.
#   - A file that was applied and later edited stops everything (checksum mismatch).
#     Fix forward with a new file; never edit an applied one.
#   - Applied files are recorded in ops.schema_migrations, which the API does not expose.
#   - Against anything but localhost it shows the target and needs typed confirmation,
#     unless MIGRATE_CONFIRM=<database host> is set (for scripted runs).
set -euo pipefail

cd "$(dirname "$0")"
DIR=migrations
: "${DATABASE_URL:?set DATABASE_URL (never commit it)}"
CMD=${1:-status}

PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 --no-psqlrc)
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

host=$("${PSQL[@]}" -At -c "select coalesce(host(inet_server_addr()),'local socket') || ' / ' || current_database()")
echo "Target: $host"

"${PSQL[@]}" <<'SQL'
set client_min_messages = warning;
create schema if not exists ops;
revoke all on schema ops from public;
create table if not exists ops.schema_migrations (
  version    text primary key,
  name       text not null,
  sha256     text not null,
  applied_at timestamptz not null default now(),
  applied_by text not null default current_user
);
SQL

shopt -s nullglob
files=("$DIR"/[0-9][0-9][0-9][0-9]_*.sql)
pending=()
bad=0
seen=""
for f in "${files[@]}"; do
  base=$(basename "$f" .sql); ver=${base%%_*}; name=${base#*_}
  case " $seen " in *" $ver "*) echo "ERROR: two files use number $ver"; exit 1;; esac
  seen="$seen $ver"
  rec=$("${PSQL[@]}" -At -c "select sha256 from ops.schema_migrations where version = '$ver'")
  sum=$(sha "$f")
  if [[ -z "$rec" ]]; then
    pending+=("$f")
  elif [[ "$rec" != "$sum" ]]; then
    echo "ERROR: $base was applied, then edited (checksum differs). Restore it and add a new file instead."
    bad=1
  fi
done
[[ $bad -eq 0 ]] || exit 1

case "$CMD" in
  status)
    "${PSQL[@]}" -c "select version, name, applied_at, applied_by from ops.schema_migrations order by version"
    echo "Pending: ${#pending[@]}"; for f in "${pending[@]}"; do echo "  $(basename "$f")"; done ;;
  plan)
    echo "Would apply ${#pending[@]} file(s):"; for f in "${pending[@]}"; do echo "  $(basename "$f")"; done ;;
  apply)
    [[ ${#pending[@]} -gt 0 ]] || { echo "Nothing to apply."; exit 0; }
    echo "Will apply:"; for f in "${pending[@]}"; do echo "  $(basename "$f")"; done
    dbhost=$("${PSQL[@]}" -At -c "select coalesce(host(inet_server_addr()),'local')")
    if [[ "$dbhost" != "local" && "$dbhost" != "127.0.0.1" && "$dbhost" != "::1" && "${MIGRATE_CONFIRM:-}" != "$dbhost" ]]; then
      read -r -p "Type the database host ($dbhost) to continue: " ans
      [[ "$ans" == "$dbhost" ]] || { echo "Cancelled."; exit 1; }
    fi
    for f in "${pending[@]}"; do
      base=$(basename "$f" .sql); ver=${base%%_*}; name=${base#*_}; sum=$(sha "$f")
      echo "Applying $base ..."
      { echo "begin;"; cat "$f"; echo;
        echo "insert into ops.schema_migrations (version, name, sha256) values ('$ver', '$name', '$sum');";
        echo "commit;"; } | "${PSQL[@]}"
    done
    echo "Done." ;;
  *) echo "Usage: db/migrate.sh status|plan|apply"; exit 2 ;;
esac
