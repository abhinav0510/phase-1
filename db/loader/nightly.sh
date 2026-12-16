#!/usr/bin/env bash
# Nightly refresh: copies the Pilot sheet into the v1 tables of one database, every night.
#
#   ./nightly.sh <database>      phase1_nightly (practice copy) or postgres (live)
#
# Cron (user deploy), 23:30 IST, after senders, agents and WF1 and before the 03:00 backup:
#   0 18 * * * /home/deploy/sidana-db/loader/nightly.sh postgres
#
# What a night does, stopping at the first problem:
#   1. Only one run at a time; the night is skipped if the target database has app_config
#      nightly_refresh other than true (the off switch).
#   2. Reads the sheet, read-only, through our n8n sheet export (../sheet-export.env) or else a
#      service account key (../sheet-reader.json). Skips the night, touching nothing, if CONFIG GLOBAL_PAUSE is
#      set, a tab is missing, or PIPELINE has fewer rows than the last good night (a cut-short read).
#   3. Live only: a backup first (pg-backup.sh diff). No backup, no load.
#   4. run.sh: all or nothing. A failed check undoes the whole load.
#   5. Records the night in automation_runs (workflow "nightly-refresh"), emails NIGHTLY_ALERT_TO if
#      anything went wrong, and keeps 14 days of sheet copies.
#
# Log: logs/nightly-<date>.log next to this file (owner-only; holds no contact details).
set -euo pipefail

db=${1:?usage: nightly.sh <database>}
here=$(cd "$(dirname "$0")" && pwd)
base=$(cd "$here/.." && pwd)
umask 077
mkdir -p "$here/logs" "$here/snapshots"
log=$here/logs/nightly-$(date -u +%Y%m%d).log
exec >>"$log" 2>&1 </dev/null
echo
echo "== $(date -u +%FT%TZ) nightly refresh into $db"

exec 9>"$here/.nightly.lock"
flock -n 9 || { echo "Another refresh is still running; skipped."; exit 0; }

q() {
  docker exec -i -u postgres supabase-db psql -h /var/run/postgresql -U supabase_admin -X -q -At \
    -v ON_ERROR_STOP=1 -d "$db" "$@"
}
envval() { grep -m1 "^$1=" "$base/.env" 2>/dev/null | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
started=$(date -u +%FT%TZ)
snap=""

record() { # ok(true|false|null) error-text extra-json
  local ok=$1 err=$2 extra=${3:-'{}'}
  q -v ok="$ok" -v err="$err" -v snap="$snap" -v started="$started" -v extra="$extra" <<'SQL' || true
insert into public.automation_runs (workflow, started_at, finished_at, ok, counts, error)
values ('nightly-refresh', :'started', now(), nullif(:'ok', 'null')::boolean,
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

skip() { echo "Skipped: $1"; record null "skipped: $1"; exit 0; }
fail() { echo "FAILED: $1"; record false "$1"; alert "Nightly database refresh failed ($db)" "$1"; exit 1; }
trap 'fail "stopped at line $LINENO"' ERR

# ---------- 1. the off switch ----------
on=$(q -c "select coalesce((select value::text from public.app_config where key = 'nightly_refresh'), 'false')")
[[ $on == true ]] || skip "app_config nightly_refresh is not true in $db"

# ---------- 2. read the sheet ----------
if [[ -n ${NIGHTLY_SNAPSHOT:-} ]]; then   # testing only: reuse a snapshot already on the server
  snap=$NIGHTLY_SNAPSHOT
  file=$here/snapshots/$snap.ndjson
  [[ -f $file && -f $file.meta.json ]] || fail "no snapshot $snap"
else
  snap=$(date -u +%Y%m%dT%H%M%SZ)
  file=$here/snapshots/$snap.ndjson
  export_env=${SHEET_EXPORT_ENV:-$base/sheet-export.env}
  if [[ -r $export_env ]]; then
    # Through our n8n sheet export (the Google organization blocks service account keys).
    SHEET_EXPORT_URL=$(grep -m1 '^SHEET_EXPORT_URL=' "$export_env" | cut -d= -f2-) || true
    SHEET_EXPORT_KEY=$(grep -m1 '^SHEET_EXPORT_KEY=' "$export_env" | cut -d= -f2-) || true
    [[ -n $SHEET_EXPORT_URL && -n $SHEET_EXPORT_KEY ]] || fail "$export_env needs SHEET_EXPORT_URL and SHEET_EXPORT_KEY"
    export SHEET_EXPORT_URL SHEET_EXPORT_KEY
    docker run --rm -u "$(id -u):$(id -g)" -e SHEET_EXPORT_URL -e SHEET_EXPORT_KEY -v "$here:/w" -w /w \
      node:22-alpine node fetch-sheet.mjs --n8n "snapshots/$snap.ndjson" \
      || fail "could not read the Pilot sheet through n8n"
  else
    key=${SHEET_KEY:-$base/sheet-reader.json}
    [[ -r $key ]] || fail "no way to read the sheet: neither $export_env nor $key"
    docker run --rm -u "$(id -u):$(id -g)" -v "$here:/w" -v "$key:/key.json:ro" -w /w \
      node:22-alpine node fetch-sheet.mjs /key.json "snapshots/$snap.ndjson" \
      || fail "could not read the Pilot sheet"
  fi
fi

checks=$(python3 - "$file" "$file.meta.json" "$here/snapshots" <<'PY'
import glob, json, os, sys
snap, meta_path, folder = sys.argv[1:4]
meta = json.load(open(meta_path))
rows = {t: v["rows"] for t, v in meta["tabs"].items()}
pause = ""
for line in open(snap):
    j = json.loads(line)
    if j["tab"] == "CONFIG" and j["cells"].get("setting") == "GLOBAL_PAUSE":
        pause = j["cells"].get("value", "").strip()
        break
prev = None
for m in sorted(glob.glob(os.path.join(folder, "2*.ndjson.meta.json")), reverse=True):
    if os.path.abspath(m) == os.path.abspath(meta_path) or not os.path.exists(m[: -len(".meta.json")] + ".ok"):
        continue
    prev = json.load(open(m))["tabs"].get("PIPELINE", {}).get("rows")
    break
print(json.dumps({"rows": rows, "pause": pause, "prev_pipeline": prev}))
PY
)
echo "Sheet read: $checks"
pause=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["pause"])' "$checks")
[[ -z $pause ]] || skip "the sheet's GLOBAL_PAUSE is set ($pause)"
python3 - "$checks" <<'PY' || fail "PIPELINE has fewer rows than the last good night: the read looks cut short"
import json, sys
c = json.loads(sys.argv[1])
now, prev = c["rows"].get("PIPELINE", 0), c["prev_pipeline"]
sys.exit(0 if prev is None or now >= prev else 1)
PY

# ---------- 3. backup before touching live ----------
if [[ $db == postgres ]]; then
  "$base/backup/pg-backup.sh" diff || fail "the backup before the load failed; nothing loaded"
fi

# ---------- 4. load, all or nothing ----------
out=$(LOADER_LIVE=nightly bash "$here/run.sh" "$db" "$snap" 2>&1) || true
echo "$out"
counts=$(q -v snap="$snap" <<'SQL'
select coalesce(jsonb_object_agg(outcome, n), '{}') from (
  select outcome, count(*) n from migration.row_outcomes where snapshot_id = :'snap' group by 1) x;
SQL
)
if grep -q '^RUN OK$' <<<"$out"; then
  touch "$file.ok"
  record true "" "$counts"
  echo "RUN OK"
else
  failed=$(sed -n '/== Checks failed/,$p' <<<"$out" | head -40)
  fail "load checks failed, the load was undone and $db is unchanged.
${failed:-$(tail -20 <<<"$out")}"
fi

# ---------- 5. keep 14 days ----------
q -c "delete from staging.snapshots where taken_at < now() - interval '14 days'
        and id not in (select snapshot_id from migration.runs where ok order by id desc limit 1)" || true
find "$here/snapshots" -maxdepth 1 -name '2*.ndjson*' -mtime +14 -delete || true
find "$here/logs" -maxdepth 1 -name 'nightly-*.log' -mtime +60 -delete || true
trap - ERR
echo "== $(date -u +%FT%TZ) done"
