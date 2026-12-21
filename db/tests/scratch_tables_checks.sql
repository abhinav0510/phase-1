-- Checks 0023: the sheet refresh's scratch tables are unlogged; the tables that matter are not.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;

select pg_temp.check((select bool_and(relpersistence = 'u') from pg_class
                       where oid in ('staging.raw_rows'::regclass, 'migration.row_outcomes'::regclass, 'migration.issues'::regclass)),
                     'scratch tables are unlogged');
select pg_temp.check((select bool_and(relpersistence = 'p') from pg_class
                       where oid in ('staging.snapshots'::regclass, 'migration.runs'::regclass, 'migration.checks'::regclass,
                                     'migration.id_map'::regclass, 'migration.team_alias'::regclass, 'migration.response_rules'::regclass,
                                     'public.deals'::regclass, 'public.pipeline_deals'::regclass, 'sheet.rows'::regclass)),
                     'snapshot list, id map, rules and real data stay logged');
-- Their indexes follow the table.
select pg_temp.check(not exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid
                                  where i.indrelid in ('staging.raw_rows'::regclass, 'migration.row_outcomes'::regclass, 'migration.issues'::regclass)
                                    and c.relpersistence <> 'u'), 'their indexes are unlogged too');
-- A snapshot can still be stored, read and removed with its rows.
insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs) values ('db-test-0023', 'test', now(), 'x', '{}');
insert into staging.raw_rows values ('db-test-0023', 'PIPELINE', 2, '{}', '{}', 'h');
insert into migration.row_outcomes values ('db-test-0023', 'PIPELINE', 2, 'loaded', null);
insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule) values ('db-test-0023', 'PIPELINE', 2, 'warning', 'test');
delete from staging.snapshots where id = 'db-test-0023';
select pg_temp.check(not exists (select 1 from staging.raw_rows where snapshot_id = 'db-test-0023')
                     and not exists (select 1 from migration.row_outcomes where snapshot_id = 'db-test-0023')
                     and not exists (select 1 from migration.issues where snapshot_id = 'db-test-0023'), 'removing a snapshot removes its rows');

select 'scratch tables checks passed';
rollback;
