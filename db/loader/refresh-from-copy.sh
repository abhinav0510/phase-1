#!/usr/bin/env bash
# Refresh the CRM tables from the database copy of the sheet (FINAL-SHIFT-DESIGN.md §4).
#
# After the shift the copy (schema sheet) is the master. Every 15 minutes this takes a snapshot of it
# and runs the same loader as the nightly refresh, so deals, emails and events follow what WF1 and WF2
# wrote. The SYNC-* workflows, repointed at the copy, keep doing their own tables.
#
#   refresh-from-copy.sh <database>
#
# Off unless app_config copy_refresh = true. Shares the nightly refresh's lock, so the two never run
# at the same time. Records every run in automation_runs (workflow 'copy-refresh'); emails
# NIGHTLY_ALERT_TO when a run fails. Cron (after the shift): */15 * * * * .../refresh-from-copy.sh postgres
set -euo pipefail
db=${1:?usage: refresh-from-copy.sh <database>}
here=$(cd "$(dirname "$0")" && pwd)
base=$(cd "$here/.." && pwd)
umask 077
mkdir -p "$here/logs"
log=$here/logs/copy-refresh-$(date -u +%Y%m%d).log
exec >>"$log" 2>&1 </dev/null
echo
echo "== $(date -u +%FT%TZ) refresh from the sheet copy into $db"

exec 9>"$here/.nightly.lock"
if command -v flock >/dev/null; then
  flock -n 9 || { echo "Another refresh is still running; skipped."; exit 0; }
elif [[ -z ${REFRESH_PSQL_URL:-} ]]; then
  echo "flock is missing"; exit 1
fi

q() {
  if [[ -n ${REFRESH_PSQL_URL:-} ]]; then   # testing only: a local database instead of the server's container
    psql "$REFRESH_PSQL_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; return
  fi
  docker exec -i -u postgres supabase-db psql -h /var/run/postgresql -U supabase_admin -X -q -At \
    -v ON_ERROR_STOP=1 -d "$db" "$@"
}
envval() { { grep -m1 "^$1=" "$base/.env" 2>/dev/null || true; } | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

started=$(date -u +%FT%TZ)
snap=""
record() { # ok(true|false|null) error-text extra-json
  local ok=$1 err=$2 extra=${3:-'{}'}
  q -v ok="$ok" -v err="$err" -v snap="$snap" -v started="$started" -v extra="$extra" <<'SQL' || true
insert into public.automation_runs (workflow, started_at, finished_at, ok, counts, error)
values ('copy-refresh', :'started', now(), nullif(:'ok', 'null')::boolean,
        jsonb_build_object('snapshot', nullif(:'snap', '')) || :'extra'::jsonb, nullif(:'err', ''));
SQL
}
alert() { # subject text
  local to; to=${NIGHTLY_ALERT_TO:-$(envval NIGHTLY_ALERT_TO)}
  [[ -n $to ]] || { echo "No NIGHTLY_ALERT_TO set; no email sent."; return 0; }
  local host port user pass from
  host=$(envval SMTP_HOST); port=$(envval SMTP_PORT); user=$(envval SMTP_USER)
  pass=$(envval SMTP_PASS); from=$(envval SMTP_ADMIN_EMAIL)
  printf 'From: Sidana database <%s>\r\nTo: %s\r\nSubject: %s\r\n\r\n%s\r\n\r\nLog on the server: %s\r\n' \
    "$from" "$to" "$1" "$2" "$log" |
    curl -sS --max-time 60 --ssl-reqd --url "smtp://$host:$port" --user "$user:$pass" \
      --mail-from "$from" --mail-rcpt "$to" --upload-file - \
    && echo "Alert emailed." || echo "Alert email failed."
}
skip() { echo "Skipped: $1"; exit 0; }   # not recorded: this runs 96 times a day
fail() { echo "FAILED: $1"; record false "$1"; alert "CRM refresh from the sheet copy failed ($db)" "$1"; exit 1; }
trap 'fail "stopped at line $LINENO"' ERR

on=$(q -c "select coalesce((select value::text from public.app_config where key = 'copy_refresh'), 'false')")
[[ $on == true ]] || skip "app_config copy_refresh is not true in $db"
rows=$(q -c "select count(*) from sheet.rows where tab = 'PIPELINE'")
[[ $rows -gt 0 ]] || skip "the sheet copy has no PIPELINE rows yet"

# Nothing written to the copy since the last good refresh: nothing to do.
fresh=$(q -c "select not exists (select 1 from public.automation_runs where workflow = 'copy-refresh' and ok)
                  or exists (select 1 from sheet.changes where at > (select max(started_at) - interval '2 minutes' from public.automation_runs where workflow = 'copy-refresh' and ok))
                  or exists (select 1 from sheet.tabs where updated_at > (select max(started_at) from public.automation_runs where workflow = 'copy-refresh' and ok))")
[[ $fresh == t ]] || skip "no change since the last refresh"

# A PIPELINE that shrank since the last refresh means something deleted rows: stop and ask a person.
prev=$(q -c "select (tabs -> 'PIPELINE' ->> 'rows') from staging.snapshots where id like 'db-%' order by id desc limit 1")
if [[ -n $prev && $rows -lt $prev ]]; then
  fail "PIPELINE in the sheet copy has $rows rows, $prev at the last refresh; nothing loaded"
fi

q < "$here/transform.sql"
snap=$(q -c "select public.sheet_take_snapshot()")
echo "Snapshot $snap ($rows PIPELINE rows)"

result=$(q -v snap="$snap" <<'SQL'
begin;
insert into migration.runs (snapshot_id) values (:'snap');
select step || ': ' || detail from migration.run_load(:'snap');
update migration.runs set finished_at = now(),
       ok = (select bool_and(passed) from migration.checks where snapshot_id = :'snap')
 where id = (select max(id) from migration.runs where snapshot_id = :'snap');
commit;
select 'RESULT ' || case when ok then 'ok' else 'failed checks' end
  from migration.runs where snapshot_id = :'snap' order by id desc limit 1;
SQL
)
echo "$result"
review=$(q -c "select count(*) from migration.issues where snapshot_id = '$snap' and severity = 'quarantine'")
pruned=$(q -c "select public.sheet_prune_snapshots(8)")
echo "Rows for review: $review. Old copy snapshots removed: $pruned."

if grep -q '^RESULT ok$' <<<"$result"; then
  record true "" "{\"pipeline_rows\": $rows, \"review\": $review}"
else
  fail "the loader's checks failed on snapshot $snap; see the log"
fi
