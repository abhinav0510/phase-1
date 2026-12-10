#!/usr/bin/env bash
# The sheet loader, run on the database server from ~/sidana-db/loader.
#
#   ./run.sh <database>                 take a fresh snapshot of the Pilot sheet and load it
#   ./run.sh <database> <snapshot-id>   re-load an earlier snapshot (re-runnable, same result)
#   ./run.sh <database> --xlsx <file>   load a downloaded copy of the sheet (File > Download > .xlsx)
#
# Reads the sheet with the read-only service account in ~/sidana-db/sheet-reader.json, keeps the
# snapshot file here (owner-only; it holds contact details, never copy it off the server), lands it
# in staging, applies transform.sql and prints what happened to every row plus the checks.
# Refuses the live database until Phase 2 go-live is approved.
set -euo pipefail

db=${1:?usage: run.sh <database> [snapshot-id]}
if [[ $db == postgres ]]; then
  echo "Refusing the live database: the loader runs on the practice copy until Phase 2 go-live." >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
key=${SHEET_KEY:-$here/../sheet-reader.json}
umask 077
mkdir -p "$here/snapshots"

if [[ ${2:-} == --xlsx ]]; then
  src=${3:?usage: run.sh <database> --xlsx <file>}
  snap=xlsx-$(date -u +%Y%m%dT%H%M%SZ)
  file=$here/snapshots/$snap.ndjson
  echo "Reading the downloaded sheet $src ..."
  python3 "$here/xlsx-to-ndjson.py" "$src" "$file"
else
  snap=${2:-$(date -u +%Y%m%dT%H%M%SZ)}
  file=$here/snapshots/$snap.ndjson
fi
if [[ ! -f $file ]]; then
  [[ -r $key ]] || { echo "No sheet key at $key" >&2; exit 2; }
  echo "Reading the Pilot sheet (read-only) ..."
  docker run --rm -u "$(id -u):$(id -g)" -v "$here:/w" -v "$key:/key.json:ro" -w /w \
    node:22-alpine node fetch-sheet.mjs /key.json "snapshots/$snap.ndjson"
fi

c=supabase-db
docker exec -u postgres "$c" sh -c 'mkdir -p /tmp/loader && chmod 700 /tmp/loader'
docker cp "$file" "$c:/tmp/loader/snap.ndjson"
docker cp "$here/transform.sql" "$c:/tmp/loader/transform.sql"
docker exec -u root "$c" chown -R postgres /tmp/loader
trap 'docker exec -u postgres "$c" rm -rf /tmp/loader' EXIT

psql=(docker exec -i -u postgres "$c" psql -h /var/run/postgresql -U supabase_admin -X -q
      -v ON_ERROR_STOP=1 -d "$db" -v snap="$snap" -v meta="$(cat "$file.meta.json")")

"${psql[@]}" <<'SQL'
begin;
create temp table land (line text);
\copy land from '/tmp/loader/snap.ndjson' with (format csv, quote e'\x01', delimiter e'\x02')
insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs)
select :'snap', m ->> 'sheet_id', (m ->> 'taken_at')::timestamptz, m ->> 'sha256', m -> 'tabs'
  from (select :'meta'::jsonb m) x
on conflict (id) do nothing;
insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
select :'snap', j ->> 'tab', (j ->> 'sheet_row')::int, j -> 'cells', j -> 'raw', md5((j -> 'cells')::text)
  from (select line::jsonb j from land) x
on conflict do nothing;
commit;

\i /tmp/loader/transform.sql

\pset format aligned
\pset footer off
\echo
\echo '== Load'
begin;
insert into migration.runs (snapshot_id) values (:'snap');
select step, detail from migration.run_load(:'snap');
update migration.runs set finished_at = now(),
       ok = (select bool_and(passed) from migration.checks where snapshot_id = :'snap')
 where id = (select max(id) from migration.runs where snapshot_id = :'snap');
commit;

\echo '== Every sheet row'
select tab, count(*) as rows,
       count(*) filter (where outcome = 'loaded')      as loaded,
       count(*) filter (where outcome = 'merged')      as merged,
       count(*) filter (where outcome = 'quarantined') as review,
       count(*) filter (where outcome = 'excluded')    as excluded
  from migration.row_outcomes where snapshot_id = :'snap' group by tab order by tab;

\echo '== Review list'
select tab, severity, rule, count(*) as rows
  from migration.issues where snapshot_id = :'snap'
 group by 1, 2, 3 order by severity desc, rows desc;

select case when ok then 'RUN OK' else 'RUN HAS FAILED CHECKS' end as result
  from migration.runs where snapshot_id = :'snap' order by id desc limit 1 \gset
\echo :result
SQL
