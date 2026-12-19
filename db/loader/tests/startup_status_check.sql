-- A startup's status follows the sheet copy on every load, not only the first one.
-- Run after ci_seed.sql and transform.sql. Made-up values; rolled back.
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/loader/tests/startup_status_check.sql

begin;

create function pg_temp.load(p_id text, p_active text, p_reason text) returns void language plpgsql as $$
begin
  insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs) values (p_id, 'test', now(), md5(p_id), '{"STARTUPS": 1, "PIPELINE": 1}');
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select p_id, 'STARTUPS', 2, c, c, md5(c::text)
    from (select jsonb_strip_nulls(jsonb_build_object('startup', 'Test Startup One', 'active', p_active, 'pause_reason', p_reason)) c) x;
  -- The loader's own checks need at least one deal row.
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select p_id, 'PIPELINE', 2, c, c, md5(c::text)
    from (select '{"deal_id": "DTEST-STATUS", "startup": "Test Startup One", "investor": "Test Fund One"}'::jsonb c) x;
  drop table if exists s_in, i_in, c_in, p_in, p_ok, p_msg, cfg, cfg_rules, sp_in, f_in;
  perform migration.run_load(p_id);
end $$;

create function pg_temp.expect(step text, want_status text, want_reason text) returns void language plpgsql as $$
declare s startups;
begin
  select * into s from startups where name = 'Test Startup One';
  if s.lifecycle_status is distinct from want_status or s.pause_reason is distinct from want_reason then
    raise exception 'CHECK FAILED: %: expected %, %; got %, %', step, want_status, want_reason, s.lifecycle_status, s.pause_reason;
  end if;
  raise notice 'ok: %', step;
end $$;

select pg_temp.load('test-status-1', 'Yes', null);
select pg_temp.expect('active in the copy', 'active', null);
select pg_temp.load('test-status-2', 'No', 'Round closed');
select pg_temp.expect('paused later: the new status and reason arrive', 'paused', 'Round closed');
select pg_temp.load('test-status-3', 'TRUE', null);
select pg_temp.expect('active again: the old reason is cleared', 'active', null);

update startups set lifecycle_status = 'onboarding' where name = 'Test Startup One';
select pg_temp.load('test-status-4', 'No', null);
select pg_temp.expect('still onboarding while the copy says No', 'onboarding', null);
update startups set lifecycle_status = 'closed' where name = 'Test Startup One';
select pg_temp.load('test-status-5', 'No', null);
select pg_temp.expect('closed stays closed', 'closed', null);

select 'Startup status checks passed' as result;
rollback;
