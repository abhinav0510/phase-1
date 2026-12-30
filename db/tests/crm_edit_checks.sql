-- Contract checks for the CRM edit functions (0009). Run after ci_seed.sql on a fresh database.
-- Made-up rows only. Everything runs in one transaction and is rolled back at the end.

begin;

-- A super admin, a member allowed to edit records and change caps (not above the safe limit),
-- and a member with no permissions.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a2', 'editor@example.test'),
  ('00000000-0000-4000-8000-0000000000a3', 'viewer@example.test');
insert into public.app_users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-0000000000a2', 'editor@example.test', 'Test Editor', 'owner'),
  ('00000000-0000-4000-8000-0000000000a3', 'viewer@example.test', 'Test Viewer', 'owner');
insert into public.team_members (display_name, user_id, is_super_admin) values
  ('Test Boss',   '00000000-0000-4000-8000-000000000001', true),
  ('Test Editor', '00000000-0000-4000-8000-0000000000a2', false),
  ('Test Viewer', '00000000-0000-4000-8000-0000000000a3', false);
insert into public.team_permissions (member_id, permission_key)
  select id, p from public.team_members, unnest(array['records.edit','controls.caps','controls.pause']) p
   where display_name = 'Test Editor';

insert into public.deals (deal_code, startup_id, investor_id, status)
  select 'DTEST1', (select id from startups where name = 'Test Startup One'), (select id from investors where name = 'Test Fund One'), 'active';

create temp table t_ids as select
  '00000000-0000-4000-8000-000000000001'::uuid boss,
  '00000000-0000-4000-8000-0000000000a2'::uuid editor,
  '00000000-0000-4000-8000-0000000000a3'::uuid viewer,
  (select id from startups where name = 'Test Startup One') sid,
  (select id from investors where name = 'Test Fund One') iid;

-- Expect a call to fail with a message starting with `want`, and not with a class 40 code: PostgREST
-- takes those as temporary and repeats the call until the gateway times out.
create function pg_temp.must_fail(sql text, want text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'CHECK FAILED: expected "%" from: %', want, sql;
exception when others then
  if sqlerrm like 'CHECK FAILED%' or sqlerrm not like want || '%' then
    raise exception 'CHECK FAILED: wanted "%", got "%" from: %', want, sqlerrm, sql;
  end if;
  if sqlstate like '40%' then raise exception 'CHECK FAILED: code % would be retried, from: %', sqlstate, sql; end if;
end $$;

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'CHECK FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;

-- 1. Every rule points at a setting, and editing starts switched off.
select pg_temp.check(not exists (select 1 from setting_rules r left join app_config c using (key) where c.key is null),
  'every setting rule has a setting');
select pg_temp.check((select value from app_config where key = 'crm_editing') = 'false', 'editing starts off');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'daily_new_sends_per_mailbox', '30', null)$q$, (select boss from t_ids)),
  'editing_off');

update app_config set value = 'true' where key = 'crm_editing';

-- 2. Settings.
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'daily_new_sends_per_mailbox', '30', null)$q$, (select viewer from t_ids)),
  'not_allowed');
select pg_temp.must_fail(format($q$select crm_set_setting(null, 'daily_new_sends_per_mailbox', '30', null)$q$), 'not_allowed');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'fx_usd_inr', '90', null)$q$, (select boss from t_ids)),
  'unknown_setting');

select crm_set_setting((select editor from t_ids), 'daily_new_sends_per_mailbox', '30', null);
select pg_temp.check((select value from app_config where key = 'daily_new_sends_per_mailbox') = '30', 'editor changes a cap');
select pg_temp.check((select changed_by from audit_log where table_name = 'app_config' and row_id = 'daily_new_sends_per_mailbox'
                       order by id desc limit 1) = 'user:' || (select editor from t_ids), 'the change is logged as the editor');

select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'daily_new_sends_per_mailbox', '200', null)$q$, (select editor from t_ids)),
  'not_allowed');
select crm_set_setting((select boss from t_ids), 'daily_new_sends_per_mailbox', '200', null);
select pg_temp.check((select value from app_config where key = 'daily_new_sends_per_mailbox') = '200', 'super admin goes above the safe limit');

select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'daily_new_sends_per_mailbox', '25.5', null)$q$, (select boss from t_ids)), 'invalid');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'daily_new_sends_per_mailbox', '"25"', null)$q$, (select boss from t_ids)), 'invalid');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'daily_new_sends_per_mailbox', '-1', null)$q$, (select boss from t_ids)), 'invalid');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'global_pause', '"yes"', null)$q$, (select boss from t_ids)), 'invalid');

select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'global_pause', 'true', '2000-01-01')$q$, (select editor from t_ids)),
  'conflict');
select crm_set_setting((select editor from t_ids), 'global_pause', 'true',
                       (select updated_at from app_config where key = 'global_pause'));
select pg_temp.check((select value from app_config where key = 'global_pause') = 'true', 'pause with the right version');

select crm_set_setting((select editor from t_ids), 'manual_startups', '[" Alpha ", "Beta", "Alpha"]', null);
select pg_temp.check((select value from app_config where key = 'manual_startups') = '["Alpha", "Beta"]', 'lists are trimmed and de-duplicated');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'manual_startups', '["A", 3]', null)$q$, (select editor from t_ids)), 'invalid');

select crm_set_setting((select editor from t_ids), 'followup_gaps_days', '[3, 7, 12]', null);
select pg_temp.check((select value from app_config where key = 'followup_gaps_days') = '[3, 7, 12]', 'follow-up gaps');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'followup_gaps_days', '[3, 3, 12]', null)$q$, (select editor from t_ids)), 'invalid');
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'followup_gaps_days', '[3, 7]', null)$q$, (select editor from t_ids)), 'invalid');

-- 3. Startups.
select pg_temp.must_fail(format($q$select crm_update_startup(%L, %s, 1, '{"name": "New"}')$q$, (select editor from t_ids), (select sid from t_ids)),
  'not_editable');
select pg_temp.must_fail(format($q$select crm_update_startup(%L, %s, 99, '{"notes": "x"}')$q$, (select editor from t_ids), (select sid from t_ids)),
  'conflict');
update team_members set owns_startups = false where display_name = 'Test Viewer';
select pg_temp.must_fail(format($q$select crm_update_startup(%L, %s, 1, '{"owner_id": %s}')$q$, (select editor from t_ids), (select sid from t_ids),
  (select id from team_members where display_name = 'Test Viewer')), 'invalid: that person has no sending mailbox');
select pg_temp.must_fail(format($q$select crm_update_startup(%L, %s, 1, '{"lifecycle_status": "paused"}')$q$, (select editor from t_ids), (select sid from t_ids)),
  'invalid');
select crm_update_startup((select editor from t_ids), (select sid from t_ids), 1,
  jsonb_build_object('lifecycle_status', 'paused', 'pause_reason', 'Founder asked', 'bucket', 'A',
                     'owner_id', (select id from team_members where display_name = 'Test Editor')));
select pg_temp.check((select lifecycle_status = 'paused' and bucket = 'A' and owner_name = 'Test Editor' and version = 2
                        from startups where id = (select sid from t_ids)), 'startup paused, bucket and owner set, version 2');
select crm_update_startup((select editor from t_ids), (select sid from t_ids), 2, '{"lifecycle_status": "active"}');
select pg_temp.check((select pause_reason is null from startups where id = (select sid from t_ids)), 'resuming clears the pause reason');
-- 0028: a change of stage sets the portal status as SYNC-BOOK would (active -> live, else blocked).
select pg_temp.check((select status = 'live' from startups where id = (select sid from t_ids)), 'made active: portal status live straight away');
select crm_update_startup((select editor from t_ids), (select sid from t_ids), 3, '{"lifecycle_status": "paused", "pause_reason": "Round closed"}');
select pg_temp.check((select status = 'blocked' from startups where id = (select sid from t_ids)), 'paused: portal status blocked straight away');
update startups set status = 'term_sheet' where id = (select sid from t_ids);
select crm_update_startup((select editor from t_ids), (select sid from t_ids), (select version from startups where id = (select sid from t_ids)), '{"notes": "status stays"}');
select pg_temp.check((select status = 'term_sheet' from startups where id = (select sid from t_ids)), 'a save that keeps the stage leaves the portal status alone');
update startups set lifecycle_status = 'onboarding', status = 'blocked' where id = (select sid from t_ids);
select crm_update_startup((select editor from t_ids), (select sid from t_ids), (select version from startups where id = (select sid from t_ids)), '{"lifecycle_status": "active"}');
select pg_temp.check((select status = 'live' and lifecycle_status = 'active' from startups where id = (select sid from t_ids)), 'onboarding made active: live straight away');

-- 4. Investors.
select pg_temp.must_fail(format($q$select crm_update_investor(%L, %s, 1, '{"why_line": "x"}')$q$, (select editor from t_ids), (select iid from t_ids)),
  'not_editable');
select crm_update_investor((select editor from t_ids), (select iid from t_ids), 1,
  '{"do_not_contact": true, "status": "do_not_contact", "contact_person": " Ms Test "}');
select pg_temp.check((select do_not_contact and status = 'do_not_contact' and contact_person = 'Ms Test'
                        from investors where id = (select iid from t_ids)), 'investor marked do not contact');
select pg_temp.must_fail(format($q$select crm_update_investor(%L, %s, 2, '{"do_not_contact": "yes"}')$q$, (select editor from t_ids), (select iid from t_ids)),
  'invalid');

-- 5. Deals.
select pg_temp.must_fail(format($q$select crm_update_deal(%L, 'DTEST1', 1, '{"status": "passed"}')$q$, (select editor from t_ids)), 'not_editable');
select pg_temp.must_fail(format($q$select crm_update_deal(%L, 'DTEST1', 1, '{"is_paused": true}')$q$, (select editor from t_ids)), 'invalid');
select crm_update_deal((select editor from t_ids), 'DTEST1', 1, '{"next_action": "Send deck", "next_due": "2027-01-05", "notes": "Warm"}');
select pg_temp.check((select next_action = 'Send deck' and next_due = '2027-01-05' and version = 2 from deals where deal_code = 'DTEST1'),
  'deal next action and due date');
select pg_temp.must_fail(format($q$select crm_update_deal(%L, 'DTEST1', 1, '{"notes": "late"}')$q$, (select editor from t_ids)), 'conflict');
select pg_temp.must_fail(format($q$select crm_update_deal(%L, 'NOPE', 1, '{"notes": "x"}')$q$, (select editor from t_ids)), 'not_found');

-- 6. Only the server can call them.
set local role authenticated;
select pg_temp.must_fail(format($q$select crm_set_setting(%L, 'global_pause', 'false', null)$q$, '00000000-0000-4000-8000-000000000001'),
  'permission denied');
reset role;
set local role anon;
select pg_temp.must_fail($q$select crm_update_deal('00000000-0000-4000-8000-000000000001', 'DTEST1', 2, '{"notes": "x"}')$q$, 'permission denied');
reset role;

select 'CRM edit checks passed' as result;
rollback;
