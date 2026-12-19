-- Onboarding a startup from the CRM (0013). Run after ci_seed.sql. Made-up values; rolled back.

begin;

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'CHECK FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
create function pg_temp.must_fail(sql text, want text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'CHECK FAILED: expected "%" from: %', want, sql;
exception when others then
  if sqlerrm like 'CHECK FAILED%' or sqlerrm not like want || '%' then
    raise exception 'CHECK FAILED: wanted "%", got "%" from: %', want, sqlerrm, sql;
  end if;
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c2', 'onboarder@example.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'noperm@example.test');
insert into public.app_users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-0000000000c2', 'onboarder@example.test', 'Onboarder', 'owner'),
  ('00000000-0000-4000-8000-0000000000c3', 'noperm@example.test', 'No Perm', 'owner');
insert into public.team_members (display_name, user_id) values
  ('Test Onboarder', '00000000-0000-4000-8000-0000000000c2'),
  ('Test No Perm', '00000000-0000-4000-8000-0000000000c3');
insert into public.team_permissions (member_id, permission_key)
  select id, 'startups.onboard' from team_members where display_name = 'Test Onboarder';

create temp table t as select
  '00000000-0000-4000-8000-0000000000c2'::uuid ok_user,
  '00000000-0000-4000-8000-0000000000c3'::uuid no_user,
  jsonb_build_object(
    'name', 'Onboard Test Labs', 'sector', 'SaaS | HR', 'stage', 'Seed',
    'owner_id', (select id from team_members where display_name = 'Test Onboarder'),
    'founder_name', 'Test Founder', 'founder_email', 'Founder@Onboard-Labs.example.test', 'founder_phone', '+91 90000 00000',
    'location', 'Pune', 'raise_cr', 5, 'arr_cr', 1.2, 'revenue', 'INR 1.2 Cr ARR',
    'desk', 'Angel', 'send_day', 'Tuesday', 'mailbox', 'dealflow@', 'deck_link', 'https://example.test/deck.pdf',
    'sector_codes', jsonb_build_array('hrtech', 'SAAS_ENTERPRISE'), 'business_model', 'b2b_saas', 'stage_code', 'SEED',
    'geography', 'India') p;

-- Off until the shift, and only with the permission.
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p from t)), 'editing_off');
update app_config set value = 'true' where key = 'crm_editing';
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select no_user from t), (select p from t)), 'not_allowed');

-- Every required field is checked.
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p - 'deck_link' from t)), 'invalid: deck link is required');
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p || '{"sector_codes": []}' from t)), 'invalid: sector codes is required');
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p || '{"founder_email": "nope"}' from t)), 'invalid: the founder email');
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p || '{"send_day": "Sat"}' from t)), 'invalid: send day');
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p || '{"raise_cr": "lots"}' from t)), 'invalid: amounts');
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p || '{"name": "test startup ONE"}' from t)), 'invalid: a startup called');

-- Someone without a sending mailbox cannot be made the owner.
update team_members set owns_startups = false where display_name = 'Test No Perm';
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t),
  (select p || jsonb_build_object('owner_id', (select id from team_members where display_name = 'Test No Perm')) from t)),
  'invalid: that person has no sending mailbox');

-- Before the shift's copy is loaded: the database rows only.
create temp table made as select crm_onboard_startup((select ok_user from t), (select p from t)) r;
create temp table s as select * from startups where id = (select (r ->> 'startup_id')::bigint from made);
select pg_temp.check((select lifecycle_status = 'onboarding' and bucket = 'A' and send_day = 2 and raise_inr_cr = 5
                             and owner_name = 'Test Onboarder' and onboarded_by is not null from s), 'startup created, not shared yet');
select pg_temp.check((select email = 'founder@onboard-labs.example.test' and is_primary and source = 'crm'
                        from startup_contacts where startup_id = (select id from s)), 'founder contact stored lower-case (founders sign in with it)');
select pg_temp.check((select sector_codes = array['HRTECH','SAAS_ENTERPRISE'] and business_model = 'B2B_SAAS' and arr_cr = 1.2
                        from startup_match_profile where startup_id = (select id from s)), 'matching profile in codes');
select pg_temp.check(exists (select 1 from startup_decks where startup_id = (select id from s)), 'deck stored');
select pg_temp.check((select count(*) from audit_log where table_name = 'startups' and row_id = (select id::text from s)
                        and changed_by = 'user:00000000-0000-4000-8000-0000000000c2') = 1, 'the onboarding is in the history, with who did it');
select pg_temp.must_fail(format($q$select crm_onboard_startup(%L, %L)$q$, (select ok_user from t), (select p || '{"name": "Another Labs"}' from t)),
  'invalid: founder@onboard-labs.example.test is already');

-- After the shift: the sheet copy gets the rows, in the sheet's text.
insert into sheet.tabs (name, headers) values
  ('STARTUPS', array['startup','owner','sector','stage','raise_inr_cr','revenue','send_day','deck_link','active','desk','mailbox','pause_reason']),
  ('STARTUP_PROFILE', array['startup','active','confirmed','sector_codes','business_model','stage_code','raise_cr','arr_cr','geography']),
  ('Founders Info', array['Startup','Founder Name','Emails','Contact Number','Location']);
insert into sheet.rows (tab, row_no, cells) values ('STARTUPS', 2, '{"startup":"Existing"}');
select crm_onboard_startup((select ok_user from t), (select p || '{"name": "Copy Test Labs", "founder_email": "f2@copy-labs.example.test"}' from t));
select pg_temp.check((select cells from sheet.rows where tab = 'STARTUPS' and row_no = 3) @>
  '{"startup":"Copy Test Labs","active":"No","send_day":"Tue","desk":"ANGEL","raise_inr_cr":"INR 5 Cr","mailbox":"dealflow@"}',
  'STARTUPS row added after the last row, not active');
select pg_temp.check((select cells ->> 'sector_codes' = 'HRTECH, SAAS_ENTERPRISE' and cells ->> 'active' = 'Yes'
                        from sheet.rows where tab = 'STARTUP_PROFILE'), 'STARTUP_PROFILE row added');
select pg_temp.check((select cells ->> 'Emails' from sheet.rows where tab = 'Founders Info') = 'f2@copy-labs.example.test', 'Founders Info row added');

set local role authenticated;
select pg_temp.must_fail($q$select crm_onboard_startup(null, '{}')$q$, 'permission denied');
reset role;

select 'CRM onboarding checks passed' as result;
rollback;
