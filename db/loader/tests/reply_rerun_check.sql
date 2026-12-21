-- Re-run check: a reply the sheet changes between loads reaches the database.
--
-- Load transform.sql into the database first, then run this file. It loads five tiny one-row
-- snapshots in a row, checks the timeline after each, and rolls everything back:
--   1. the investor is out of office            -> 1 reply event, not counted as a reply
--   2. the same row now says "Asked for founder call" -> a 2nd reply event, counted; old one kept
--   3. the same sheet again                     -> nothing added
--   4. the reply goes back to out of office     -> a 3rd event; the earlier real reply still counts
--   5. and back to the call request again        -> a 4th event (same wording as step 2 is fine)
--
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/loader/tests/reply_rerun_check.sql

begin;

create or replace function pg_temp.snap(p_id text, p_resp text) returns void
language plpgsql as $$
declare s text; i text;
begin
  -- Any startup and investor the sheet doesn't already pair.
  select st.name, iv.name into s, i
    from startups st cross join lateral (
      select v.name from investors v
       where not exists (select 1 from deals d where d.startup_id = st.id and d.investor_id = v.id)
         and migration.investor_id(v.name) = v.id
       order by v.id limit 1) iv
   where migration.startup_id(st.name) = st.id
   order by st.id limit 1;
  insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs)
  values (p_id, 'test', now(), md5(p_id), '{"PIPELINE": 1}');
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select p_id, 'PIPELINE', 2, c, c, md5(c::text)
    from (select jsonb_build_object('deal_id', 'DTEST-RERUN', 'startup', s, 'investor', i,
                 'deal_shared', 'Yes', 'date_shared', '2026-12-01', 'last_contact', '2026-12-08',
                 'investor_response', p_resp) c) x;
end $$;

create or replace function pg_temp.load(p_id text) returns void
language plpgsql as $$
begin
  drop table if exists s_in, i_in, c_in, p_in, p_ok, p_msg, cfg, cfg_rules, sp_in, f_in;
  perform migration.run_load(p_id);
end $$;

create or replace function pg_temp.expect(p_step text, p_events int, p_replied boolean, p_kind text) returns void
language plpgsql as $$
declare n int; r boolean; k text;
begin
  select count(*), bool_or(event_is_reply(e.kind, e.payload)) into n, r
    from deal_events e join deals d on d.id = e.deal_id
   where d.deal_code = 'DTEST-RERUN' and e.kind = 'reply';
  select response_kind into k from deals where deal_code = 'DTEST-RERUN';
  if n <> p_events or r is distinct from p_replied or k is distinct from p_kind then
    raise exception '%: expected % reply events, replied %, response %; got %, %, %',
      p_step, p_events, p_replied, p_kind, n, r, k;
  end if;
  raise notice 'ok  %', p_step;
end $$;

select pg_temp.snap('test-rerun-1', 'Out of office, no return date');
select pg_temp.load('test-rerun-1');
select pg_temp.expect('1  out of office: one reply event, not counted as a reply', 1, false, 'out_of_office');

select pg_temp.snap('test-rerun-2', 'Asked for founder call');
select pg_temp.load('test-rerun-2');
select pg_temp.expect('2  changed to a real reply: new event added, counted, history kept', 2, true, 'meeting_request');

select pg_temp.snap('test-rerun-3', 'Asked for founder call');
select pg_temp.load('test-rerun-3');
select pg_temp.expect('3  same sheet again: nothing added', 2, true, 'meeting_request');
do $$ begin
  -- The id map keeps the snapshot the deal was first mapped in: an unchanged row is not rewritten.
  if (select snapshot_id from migration.id_map where tab = 'PIPELINE' and legacy_key = 'DTEST-RERUN') is distinct from 'test-rerun-1' then
    raise exception '3  same sheet again: the id map row was rewritten';
  end if;
  raise notice 'ok  3b unchanged id map row not rewritten';
end $$;

select pg_temp.snap('test-rerun-4', 'Out of office, no return date');
select pg_temp.load('test-rerun-4');
select pg_temp.expect('4  back to out of office: added; the earlier real reply still counts', 3, true, 'out_of_office');

select pg_temp.snap('test-rerun-5', 'Asked for founder call');
select pg_temp.load('test-rerun-5');
select pg_temp.expect('5  back to the earlier wording: added again, latest is the call request', 4, true, 'meeting_request');

rollback;
