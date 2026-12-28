-- Home page figures (0027). Run after ci_seed.sql. Made-up rows only; rolled back at the end.
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'CHECK FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
create temp table before as select (public_home_figures() ->> 'warm_investors')::int w, (public_home_figures() ->> 'live_startups')::int l;

insert into investors (name, status, cold) values
  ('HF Warm Fund', 'active', false), ('HF New Fund', 'active', false), ('HF Cold Fund', 'active', true),
  ('HF Pending Fund', 'pending', false), ('HF Unlisted Fund', 'active', false);
insert into sheet.tabs (name, headers) values ('INVESTORS', array['investor','cold']) on conflict (name) do nothing;
insert into sheet.rows (tab, row_no, cells) values
  ('INVESTORS', 90001, '{"investor":"HF Warm Fund","cold":""}'),
  ('INVESTORS', 90002, '{"investor":"hf new fund ","cold":"New"}');
select pg_temp.check((public_home_figures() ->> 'warm_investors')::int = (select w from before) + 1,
  'only the active listed investor with a blank cold cell counts (not New, cold, pending or unlisted)');

insert into startups (id, name, status) values (990001, 'HF Live Startup', 'live'), (990002, 'HF Demo Startup', 'live'), (990003, 'HF Blocked', 'blocked');
insert into startup_contacts (startup_id, email, source) values (990002, 'demo@example.test', 'demo-seed');
select pg_temp.check((public_home_figures() ->> 'live_startups')::int = (select l from before) + 1, 'live startups, without the demo account');

select pg_temp.check(not has_function_privilege('anon', 'public.public_home_figures()', 'execute'), 'not callable from the browser');
rollback;
\echo home page figures checks passed
