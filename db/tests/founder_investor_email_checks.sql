-- Founders see the email sent about their startup (0024). Run after ci_seed.sql.
-- Made-up rows only; rolled back at the end.

begin;

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'CHECK FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;

create temp table t as select
  (select id from startups where name = 'Test Startup One') sid,
  (select id from startups where name = 'Test Startup Two') sid2;

-- 1. No copy loaded: nothing to show, no error.
select pg_temp.check(founder_investor_email((select sid from t)) is null, 'no STARTUPS copy: null');

-- 2. A made-up copy and templates.
insert into sheet.tabs (name, headers) values
  ('STARTUPS', array['startup','owner','sector','raise_inr_cr','deck_link','brief_html','blind_subject','blind_html','notes']);
insert into sheet.rows (tab, row_no, cells) values
  ('STARTUPS', 2, '{"startup":"test  startup one ","owner":"Someone","sector":"Food","raise_inr_cr":"5","deck_link":"https://example.test/deck",
                    "brief_html":"<p>Brief</p>","blind_subject":"A food company","blind_html":"<p>Blind</p>","notes":"team only"}'),
  ('STARTUPS', 3, '{"startup":"Test Startup One","sector":"Second row"}');
insert into email_templates (key, subject, body_html) values
  ('INITIAL', '{{StartupName}} | {{Sector}}', 'Hi {{ContactPerson}},'),
  ('COLD_INITIAL', '{{BlindSubject}}', 'Hi {{ContactPerson}}, {{MemoBody}}'),
  ('ONBOARDING_INTRO', 'Not for founders', 'x')
on conflict (key) do update set subject = excluded.subject, body_html = excluded.body_html;

create temp table got as select founder_investor_email((select sid from t)) j;
select pg_temp.check((select j #>> '{startup,startup}' from got) = 'Test Startup One', 'the exact name wins over a looser match');
select pg_temp.check((select j #>> '{startup,sector}' from got) = 'Second row', 'reads the matching row');
select pg_temp.check((select j -> 'startup' ? 'owner' or j -> 'startup' ? 'notes' from got) = false, 'team-only cells are left out');
select pg_temp.check((select j #>> '{templates,INITIAL,subject}' from got) = '{{StartupName}} | {{Sector}}', 'the first-email template comes along');
select pg_temp.check((select j #>> '{templates,COLD_INITIAL,body}' from got) like '%{{MemoBody}}%', 'the anonymous template comes along');
select pg_temp.check((select not (j -> 'templates' ? 'ONBOARDING_INTRO') from got), 'other templates are left out');

delete from sheet.rows where tab = 'STARTUPS' and row_no = 3;
select pg_temp.check(founder_investor_email((select sid from t)) #>> '{startup,brief_html}' = '<p>Brief</p>', 'falls back to a case- and space-insensitive name match');
select pg_temp.check(founder_investor_email((select sid2 from t)) is null, 'a startup missing from the copy: null');
select pg_temp.check(founder_investor_email(-1) is null, 'an unknown startup: null');

-- 3. Only the service role may run it.
select pg_temp.check(not has_function_privilege('authenticated', 'public.founder_investor_email(bigint)', 'execute'), 'signed-in users cannot run it');
select pg_temp.check(not has_function_privilege('anon', 'public.founder_investor_email(bigint)', 'execute'), 'visitors cannot run it');
select pg_temp.check(has_function_privilege('service_role', 'public.founder_investor_email(bigint)', 'execute'), 'the app can run it');

rollback;
\echo founder investor email checks passed
