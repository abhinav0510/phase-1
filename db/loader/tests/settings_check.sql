-- Every setting the CRM can edit shows what the sheet copy says, on every load (WF1 and WF2 read the copy).
-- Run after ci_seed.sql and transform.sql. Made-up values; rolled back.
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/loader/tests/settings_check.sql

begin;

create function pg_temp.load(p_id text, p_config jsonb) returns void language plpgsql as $$
begin
  insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs) values (p_id, 'test', now(), md5(p_id), '{"CONFIG": 1, "PIPELINE": 1}');
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select p_id, 'CONFIG', 1 + row_number() over (), c, c, md5(c::text)
    from (select jsonb_build_object('setting', key, 'value', value) c from jsonb_each_text(p_config)) x;
  -- The loader's own checks need at least one deal row.
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select p_id, 'PIPELINE', 2, c, c, md5(c::text)
    from (select '{"deal_id": "DTEST-SETTINGS", "startup": "Test Startup One", "investor": "Test Fund One"}'::jsonb c) x;
  drop table if exists s_in, i_in, c_in, p_in, p_ok, p_msg, cfg, cfg_rules, sp_in, f_in;
  perform migration.run_load(p_id);
end $$;

create function pg_temp.expect(p_key text, want jsonb, what text) returns void language plpgsql as $$
declare got jsonb := (select value from app_config where key = p_key);
begin
  if got is distinct from want then raise exception 'CHECK FAILED: %: % is %, expected %', what, p_key, got, want; end if;
  raise notice 'ok: %', what;
end $$;

select pg_temp.load('test-settings-1', jsonb_build_object(
  'DIGEST_INVESTORS', E'Test Fund One, Test Fund Two;Fund | Three\n Test Fund Four ,', 'DIGEST_NO_FU', 'Test Fund One',
  'THESIS_VERIFY_MAX_PER_NIGHT', '300', 'THESIS_VERIFY_PER_RUN', 'many', 'DAILY_NEW_SENDS', '30'));
select pg_temp.expect('digest_investors', '["Test Fund One", "Test Fund Two", "Fund | Three", "Test Fund Four"]', 'a list arrives, split as WF2 splits it');
select pg_temp.expect('digest_no_fu', '["Test Fund One"]', 'a list with one name');
select pg_temp.expect('thesis_verify_max_per_night', '300', 'a number arrives');
select pg_temp.expect('thesis_verify_per_run', '25', 'text in a number setting changes nothing');
select pg_temp.expect('reshare_after_days', '60', 'a setting with no CONFIG row keeps its value');
select pg_temp.expect('daily_new_sends_per_mailbox', '30', 'settings loaded on their own still arrive');

select pg_temp.load('test-settings-2', '{"DIGEST_INVESTORS": "", "DIGEST_NO_FU": "Test Fund One"}');
select pg_temp.expect('digest_investors', '[]', 'an emptied list becomes empty');

select 'Settings checks passed' as result;
rollback;
