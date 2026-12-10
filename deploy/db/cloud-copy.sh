#!/usr/bin/env bash
# Copies the cloud Supabase project (database and files) into this self-hosted one.
# Used for the rehearsals and, once, on cut-over day. Runs on the server from the
# database folder:
#   ./cloud-copy.sh schema    dump the cloud's public schema to backups/cloud-copy/schema.sql
#                             (how db/migrations/0001_baseline.sql was made)
#   ./cloud-copy.sh copy      wipe the copy here, then copy everything again
#   ./cloud-copy.sh compare   row counts per table and files per bucket, cloud vs here
#
# What "copy" does, in this order, stopping at the first problem:
#   1. Refuses if this database is live (ops.cutover exists) or the cloud's public schema
#      no longer matches migrations/0001_baseline.sql (a migration ran there since).
#   2. Dumps the cloud's data (public, auth, storage) before touching anything here.
#   3. Wipes the copy here: files, everything in public, all auth and storage rows.
#      Supabase's own tables (auth/storage migrations) and the ops schema are kept.
#   4. Applies 0001 the same way db/migrate.sh does, then loads the data in one transaction.
#      Passwords are copied as hashes, so everyone keeps their password.
#   5. Copies every file through the storage API and checks each size.
#   6. Compares row counts and files with the cloud.
#
# Needs cloud-source.env (PGHOST, PGUSER, PGPASSWORD... of the cloud database, mode 600) and
# the app's env file for the cloud's URL and service key. Neither is printed or committed.
# shellcheck disable=SC2016  # the single-quoted scripts run inside the tools container
set -euo pipefail
cd "$(dirname "$0")"
umask 077
CMD=${1:-}
SRC_ENV=cloud-source.env
APP_ENV=${APP_ENV:-/srv/sidana/app.env}
PG_TAG=$(sed -n 's/^FROM supabase\/postgres:\(.*\)$/\1/p' postgres.Dockerfile)
PGIMG="sidana/postgres-pgbackrest:$PG_TAG"
TOOLS=sidana/db-backup-tools:local
NET=sidana-db_default
BASE=migrations/0001_baseline.sql
W=backups/cloud-copy
mkdir -p "$W"

say() { printf '%s  %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { say "STOP: $*"; exit 1; }
if ! grep -q '^PGPASSWORD=.' "$SRC_ENV" 2>/dev/null; then
  die "$SRC_ENV has no PGPASSWORD. See deploy/db/README.md, 'Copying the cloud project'."
fi

# The cloud database is reached over IPv6, which only the host network has.
cloud() { docker run --rm -i --network host --env-file "$SRC_ENV" --entrypoint "$1" "$PGIMG" "${@:2}"; }
cloud_sql() { cloud psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
here() { docker exec -i -u postgres supabase-db psql -h /var/run/postgresql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
here_sql() { here -A -t "$@"; }
# pg_dump adds a random \restrict key and its own version to every dump; drop them so two
# dumps of the same schema are byte-identical. public always exists in a new database.
normalize() {
  sed -E '/^\\(un)?restrict /d; /^-- Dumped (from|by) /d; s/^CREATE SCHEMA public;$/CREATE SCHEMA IF NOT EXISTS public;/'
}
dump_schema() { cloud pg_dump --schema-only --schema=public | normalize; }

COUNT_SQL="select coalesce(string_agg(format('select %L, count(*) from %I.%I', n.nspname||'.'||c.relname, n.nspname, c.relname), ' union all ' order by 1), 'select null, null limit 0')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ('public','auth','storage')
    and (n.nspname, c.relname) not in (('auth','schema_migrations'), ('storage','migrations'))"
FILES_SQL="select bucket_id, count(*), coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects group by 1 order by 1"

compare() {
  cloud_sql -F $'\t' -c "$(cloud_sql -c "$COUNT_SQL")" | sort > "$W/cloud-counts.tsv"
  here_sql -F $'\t' -c "$(here_sql -c "$COUNT_SQL")" | sort > "$W/here-counts.tsv"
  cloud_sql -F $'\t' -c "$FILES_SQL" > "$W/cloud-files.tsv"
  here_sql -F $'\t' -c "$FILES_SQL" > "$W/here-files.tsv"
  local bad
  # Tables only here and empty come from the newer Supabase release here; they don't count.
  bad=$(awk -F'\t' 'NR==FNR { c[$1]=$2; next } { h[$1]=$2 }
    END { for (t in c) if (!(t in h)) print "  missing here   " t " (cloud " c[t] ")";
                       else if (c[t] != h[t]) print "  differs        " t ": cloud " c[t] ", here " h[t];
          for (t in h) if (!(t in c) && h[t] != 0) print "  only here      " t " (" h[t] " rows)" }' \
    "$W/cloud-counts.tsv" "$W/here-counts.tsv" | sort)
  local tables rows
  tables=$(wc -l < "$W/cloud-counts.tsv" | tr -d ' ')
  rows=$(awk -F'\t' '{ s += $2 } END { print s + 0 }' "$W/cloud-counts.tsv")
  if [[ -z "$bad" ]]; then say "  ok    $tables tables, $rows rows: every count matches"
  else say "  rows that differ (the cloud keeps changing while n8n runs; at cut-over it is paused):"; echo "$bad"
  fi
  if diff -q "$W/cloud-files.tsv" "$W/here-files.tsv" >/dev/null; then
    say "  ok    files match: $(awk -F'\t' '{ printf "%s%s %s files", (NR>1?", ":""), $1, $2 }' "$W/cloud-files.tsv")"
  else
    say "  FILES DIFFER"; diff "$W/cloud-files.tsv" "$W/here-files.tsv" || true; return 1
  fi
  [[ -z "$bad" ]]
}

# Runs the file copier with both service keys in a temporary env file, never on a command line.
files_tool() {
  local envf="$W/files.env"
  # The cloud's address comes from the app's env file. Once the app points at the new server, that
  # file no longer names the cloud and every download fails (HTTP 400): use the copy made before
  # the switch instead, APP_ENV=/srv/sidana/app.env.bak-cutover.
  grep -q '^NEXT_PUBLIC_SUPABASE_URL=.*\.supabase\.co' "$APP_ENV" 2>/dev/null ||
    die "$APP_ENV doesn't hold the cloud's address. Run with APP_ENV=/srv/sidana/app.env.bak-cutover"
  trap 'rm -f "$W/files.env"' RETURN
  {
    sed -n 's/^NEXT_PUBLIC_SUPABASE_URL=/CLOUD_URL=/p; s/^SUPABASE_SERVICE_ROLE_KEY=/CLOUD_KEY=/p' "$APP_ENV"
    sed -n 's/^SERVICE_ROLE_KEY=/LOCAL_KEY=/p' .env
    echo "LOCAL_URL=http://supabase-envoy:8000"
  } | tr -d '"' > "$envf"
  docker run --rm -i --network "$NET" --env-file "$envf" -v "$PWD/$W:/w" "$TOOLS" sh -euc "$1"
}

case "$CMD" in
schema)
  dump_schema > "$W/schema.sql"
  say "Cloud schema written to $W/schema.sql ($(wc -l < "$W/schema.sql" | tr -d ' ') lines)"
  ;;

compare)
  compare
  ;;

copy)
  exec > >(tee -a "$W/copy.log") 2>&1
  start=$(date +%s)
  say "=== Copy from the cloud project"
  [[ "$(here_sql -c "select to_regclass('ops.cutover') is not null")" == f ]] \
    || die "this database is live (ops.cutover exists). Copying would erase it."
  [[ -r "$BASE" ]] || die "$BASE is missing. Run deploy/db/sync.sh."

  # The cloud's own clock just before the dump: `late` lists what changed there after it.
  cloud_sql -c "select now()" > "$W/copy-started-at"

  say "1/6 Checking the cloud schema against $BASE"
  dump_schema > "$W/schema.sql"
  if ! diff -q <(grep -v '^-- baseline:' "$BASE") "$W/schema.sql" >/dev/null; then
    diff <(grep -v '^-- baseline:' "$BASE") "$W/schema.sql" > "$W/schema.diff" || true
    die "the cloud schema changed since 0001 ($W/schema.diff). Add the change as a new migration first."
  fi
  say "    matches"

  say "2/6 Dumping the cloud data"
  cloud pg_dump --data-only --disable-triggers --schema=public --schema=auth --schema=storage \
    --exclude-table=auth.schema_migrations --exclude-table=storage.migrations \
    --exclude-table=storage.objects | normalize > "$W/data.sql"
  cloud_sql -F $'\t' -c "select bucket_id, name, coalesce(metadata->>'mimetype', 'application/octet-stream'),
      coalesce(metadata->>'size', '-1'), created_at, updated_at from storage.objects order by 1, 2" > "$W/objects.tsv"
  say "    $(du -h "$W/data.sql" | cut -f1) of data, $(wc -l < "$W/objects.tsv" | tr -d ' ') files listed"

  say "3/6 Wiping the copy here"
  here_sql -F $'\t' -c "select bucket_id, name from storage.objects" > "$W/old-objects.tsv"
  if [[ -s "$W/old-objects.tsv" ]]; then
    files_tool 'while IFS="$(printf "\t")" read -r b n; do
        p=$(printf %s "$n" | jq -sRr @uri | sed "s/%2F/\//g")
        curl -fsS -o /dev/null -X DELETE -H "Authorization: Bearer $LOCAL_KEY" -H "apikey: $LOCAL_KEY" "$LOCAL_URL/storage/v1/object/$b/$p"
      done < /w/old-objects.tsv'
  fi
  here <<'SQL'
set client_min_messages = warning;
do $$
declare r record; tabs text;
begin
  -- Everything in public that isn't part of an extension.
  for r in select c.relkind, format('public.%I', c.relname) as n from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f','S')
             and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
           order by c.relkind = 'S' loop
    execute format('drop %s if exists %s cascade',
      case r.relkind when 'v' then 'view' when 'm' then 'materialized view'
                     when 'f' then 'foreign table' when 'S' then 'sequence' else 'table' end, r.n);
  end loop;
  for r in select format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as n
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('drop routine if exists %s cascade', r.n);
  end loop;
  for r in select t.typtype, format('public.%I', t.typname) as n from pg_type t
           where t.typnamespace = 'public'::regnamespace and t.typtype in ('e','d','r','m','c')
             and (t.typtype <> 'c' or exists (select 1 from pg_class c where c.oid = t.typrelid and c.relkind = 'c'))
             and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e') loop
    execute format('drop %s if exists %s cascade', case r.typtype when 'd' then 'domain' else 'type' end, r.n);
  end loop;
  -- All sign-in and file rows; the services' own migration tables stay.
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into tabs from pg_tables
   where schemaname in ('auth','storage') and tablename not in ('schema_migrations','migrations');
  execute 'truncate ' || tabs || ' cascade';
  if to_regclass('ops.schema_migrations') is not null then
    delete from ops.schema_migrations where version = '0001';
  end if;
end $$;
SQL
  say "    done"

  say "4/6 Applying 0001 and loading the data"
  sum=$(sha256sum "$BASE" | cut -d' ' -f1)
  { cat <<'SQL'
set client_min_messages = warning;
create schema if not exists ops;
revoke all on schema ops from public;
create table if not exists ops.schema_migrations (
  version text primary key, name text not null, sha256 text not null,
  applied_at timestamptz not null default now(), applied_by text not null default current_user);
SQL
    echo "begin;"; cat "$BASE"; echo
    echo "insert into ops.schema_migrations (version, name, sha256) values ('0001', 'baseline', '$sum');"
    echo "commit;"
  } | here >/dev/null
  here -1 -f - < "$W/data.sql" >/dev/null
  say "    $(here_sql -c 'select count(*) from auth.users') sign-in accounts loaded"

  say "5/6 Copying files"
  files_tool 'fails=0; n=0
    while IFS="$(printf "\t")" read -r b name mime size c u; do
      p=$(printf %s "$name" | jq -sRr @uri | sed "s/%2F/\//g")
      if ! curl -fsS -o /tmp/f -H "Authorization: Bearer $CLOUD_KEY" -H "apikey: $CLOUD_KEY" "${CLOUD_URL%/}/storage/v1/object/$b/$p"; then
        echo "  download failed: $b/$name"; fails=$((fails + 1)); continue; fi
      got=$(wc -c < /tmp/f | tr -d " ")
      if [ "$size" != "-1" ] && [ "$got" != "$size" ]; then
        echo "  size differs: $b/$name ($got, expected $size)"; fails=$((fails + 1)); continue; fi
      if ! curl -fsS -o /dev/null -X POST -H "Authorization: Bearer $LOCAL_KEY" -H "apikey: $LOCAL_KEY" \
           -H "x-upsert: true" -H "content-type: $mime" --data-binary @/tmp/f "$LOCAL_URL/storage/v1/object/$b/$p"; then
        echo "  upload failed: $b/$name"; fails=$((fails + 1)); continue; fi
      n=$((n + 1))
    done < /w/objects.tsv
    echo "  $n files copied, $fails failed"; [ "$fails" = 0 ]'
  # Keep the cloud's upload dates instead of today's.
  { echo "create temp table t (b text, n text, m text, s text, c timestamptz, u timestamptz);"
    echo "copy t from stdin;"; cat "$W/objects.tsv"; echo '\.'
    echo "update storage.objects o set created_at = t.c, updated_at = t.u from t where o.bucket_id = t.b and o.name = t.n;"
  } | here >/dev/null

  say "6/6 Comparing with the cloud"
  ok=0; compare || ok=1
  rm -f "$W/data.sql"   # it holds every row, sign-in hashes included; the database has it now
  say "Finished in $(( $(date +%s) - start ))s"
  exit $ok
  ;;

late)
  # Cut-over check: rows the cloud wrote after the last copy started (portal users, n8n), which the
  # copy here doesn't have. Inserts and updates only: a delete leaves no timestamp.
  [[ -s "$W/copy-started-at" ]] || die "no copy has run yet"
  since=$(cat "$W/copy-started-at")
  say "Rows changed in the cloud since the copy started ($since):"
  cloud_sql -v since="$since" <<'SQL'
create temp table late (tab text, n bigint);
select format('insert into late select %L, count(*) from %I.%I where %s;',
              table_schema || '.' || table_name, table_schema, table_name,
              string_agg(format('%I > %L::timestamptz', column_name, :'since'), ' or '))
  from information_schema.columns
 where table_schema in ('public','auth','storage')
   and column_name in ('created_at','updated_at','inserted_at','last_sign_in_at','synced_at','sent_at')
   and data_type like 'timestamp%'
   and table_name in (select table_name from information_schema.tables t
                       where t.table_schema = columns.table_schema and t.table_type = 'BASE TABLE')
 group by table_schema, table_name
\gexec
select format('  %-40s %s', tab, n) from late where n > 0 order by n desc;
select case when count(*) = 0 then '  none' else format('  %s tables changed', count(*)) end from late where n > 0;
SQL
  ;;

*)
  echo "Usage: cloud-copy.sh schema|copy|compare|late" >&2; exit 2 ;;
esac
