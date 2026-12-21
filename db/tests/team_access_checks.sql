-- Team access (0022). Run after ci_seed.sql. Made-up values; rolled back.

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

-- A super admin, a team manager, a view-only member, a member with no login yet, and a founder.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000e1', 'boss@example.test'),
  ('00000000-0000-4000-8000-0000000000e2', 'manager@example.test'),
  ('00000000-0000-4000-8000-0000000000e3', 'viewer@example.test'),
  ('00000000-0000-4000-8000-0000000000e4', 'newcomer@example.test'),
  ('00000000-0000-4000-8000-0000000000e5', 'linked@example.test'),
  ('00000000-0000-4000-8000-0000000000e6', 'founder@zz-team.example.test');
insert into public.app_users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-0000000000e1', 'boss@example.test', 'Boss', 'owner'),
  ('00000000-0000-4000-8000-0000000000e2', 'manager@example.test', 'Manager', 'owner'),
  ('00000000-0000-4000-8000-0000000000e3', 'viewer@example.test', 'Viewer', 'owner'),
  ('00000000-0000-4000-8000-0000000000e4', 'newcomer@example.test', 'Newcomer', 'owner'),
  ('00000000-0000-4000-8000-0000000000e5', 'linked@example.test', 'Linked', 'owner'),
  ('00000000-0000-4000-8000-0000000000e6', 'founder@zz-team.example.test', 'Zz Founder', 'founder');
update public.team_members set is_super_admin = false where is_super_admin;
insert into public.team_members (display_name, user_id, is_super_admin) values
  ('Zz Boss', '00000000-0000-4000-8000-0000000000e1', true),
  ('Zz Manager', '00000000-0000-4000-8000-0000000000e2', false),
  ('Zz Viewer', '00000000-0000-4000-8000-0000000000e3', false),
  ('Zz Mailbox Owner', null, false);
insert into public.team_permissions (member_id, permission_key)
  select id, 'admins.manage' from team_members where display_name = 'Zz Manager';

create temp table t as select
  '00000000-0000-4000-8000-0000000000e1'::uuid boss,
  '00000000-0000-4000-8000-0000000000e2'::uuid manager,
  '00000000-0000-4000-8000-0000000000e3'::uuid viewer,
  '00000000-0000-4000-8000-0000000000e4'::uuid newcomer,
  '00000000-0000-4000-8000-0000000000e5'::uuid linked,
  '00000000-0000-4000-8000-0000000000e6'::uuid founder;
create temp table ids as select
  (select id from team_members where display_name = 'Zz Boss') boss,
  (select id from team_members where display_name = 'Zz Manager') manager,
  (select id from team_members where display_name = 'Zz Viewer') viewer,
  (select id from team_members where display_name = 'Zz Mailbox Owner') owner;

-- Only people with admins.manage (or the super admin) may change access.
select pg_temp.must_fail(format($q$select team_set_permissions(%L, %s, '{records.edit}')$q$, (select viewer from t), (select viewer from ids)), 'not_allowed');
select pg_temp.must_fail(format($q$select team_set_permissions(null, %s, '{records.edit}')$q$, (select viewer from ids)), 'not_allowed');

-- The super admin gives the viewer data editing and n8n settings; the list replaces what was there.
select team_set_permissions((select boss from t), (select viewer from ids), '{records.edit,startups.onboard,controls.pause}');
select team_set_permissions((select boss from t), (select viewer from ids), '{records.edit,controls.pause,controls.caps}');
select pg_temp.check((select array_agg(permission_key order by permission_key) = '{controls.caps,controls.pause,records.edit}'
                        from team_permissions where member_id = (select viewer from ids)), 'permissions replaced by exactly the new list');
select pg_temp.check((select granted_by = (select boss from ids) from team_permissions
                        where member_id = (select viewer from ids) and permission_key = 'controls.caps'), 'who granted it is kept');
select pg_temp.check(exists (select 1 from audit_log where table_name = 'team_permissions'
                        and changed_by = 'user:00000000-0000-4000-8000-0000000000e1'), 'the change is in the history as the super admin''s');
-- Back to view only.
select team_set_permissions((select manager from t), (select viewer from ids), '{}');
select pg_temp.check(not exists (select 1 from team_permissions where member_id = (select viewer from ids)), 'an empty list means view only');

-- Refusals that keep the team safe.
select pg_temp.must_fail(format($q$select team_set_permissions(%L, %s, '{records.edit}')$q$, (select manager from t), (select boss from ids)),
  'invalid: the super admin always has every permission');
select pg_temp.must_fail(format($q$select team_set_permissions(%L, %s, '{records.edit}')$q$, (select manager from t), (select manager from ids)),
  'invalid: you cannot take away your own permission');
select pg_temp.must_fail(format($q$select team_set_permissions(%L, %s, '{records.delete_everything}')$q$, (select boss from t), (select viewer from ids)),
  'invalid: there is no permission called records.delete_everything');
select pg_temp.must_fail(format($q$select team_set_active(%L, %s, false)$q$, (select manager from t), (select boss from ids)), 'invalid: the super admin cannot be switched off');
select pg_temp.must_fail(format($q$select team_set_active(%L, %s, false)$q$, (select manager from t), (select manager from ids)), 'invalid: you cannot switch off your own login');

-- A new login gets a new team member; a second login can be linked to a member who had none.
select team_add_member((select manager from t), (select newcomer from t), 'Zz Newcomer', null, '{records.edit}');
select pg_temp.check((select tm.active and tp.permission_key = 'records.edit' from team_members tm join team_permissions tp on tp.member_id = tm.id
                        where tm.user_id = (select newcomer from t)), 'new member made with their permission');
select team_add_member((select boss from t), (select linked from t), null, (select owner from ids), '{}');
select pg_temp.check((select user_id = (select linked from t) from team_members where id = (select owner from ids)), 'login linked to the existing member');
select pg_temp.must_fail(format($q$select team_add_member(%L, %L, 'Zz Again', null, '{}')$q$, (select boss from t), (select newcomer from t)),
  'invalid: this login already belongs to someone on the team');
select pg_temp.must_fail(format($q$select team_add_member(%L, %L, 'zz viewer', null, '{}')$q$, (select boss from t), (select founder from t)),
  'invalid: this login is not a team login');
update app_users set role = 'owner' where id = (select founder from t);
select pg_temp.must_fail(format($q$select team_add_member(%L, %L, 'zz viewer', null, '{}')$q$, (select boss from t), (select founder from t)),
  'invalid: there is already a team member called zz viewer');
select pg_temp.must_fail(format($q$select team_add_member(%L, %L, null, %s, '{}')$q$, (select boss from t), (select founder from t), (select viewer from ids)),
  'invalid: Zz Viewer already has a login');

-- Switching a login off stops it signing in (app_users.active) and removes its permissions' effect.
select team_set_permissions((select boss from t), (select viewer from ids), '{records.edit}');
select team_set_active((select manager from t), (select viewer from ids), false);
select pg_temp.check((select not tm.active and not au.active from team_members tm join app_users au on au.id = tm.user_id
                        where tm.id = (select viewer from ids)), 'switched off in both places');
select pg_temp.check(not has_permission_for((select viewer from t), 'records.edit'), 'a switched-off login has no permissions');
select team_set_active((select manager from t), (select viewer from ids), true);
select pg_temp.check(has_permission_for((select viewer from t), 'records.edit'), 'switched back on');

-- Not reachable by signed-in users or the public: only the app's server.
set local role authenticated;
select pg_temp.must_fail($q$select team_set_permissions(null, 1, '{}')$q$, 'permission denied');
select pg_temp.must_fail($q$select team_set_active(null, 1, false)$q$, 'permission denied');
reset role;
set local role anon;
select pg_temp.must_fail($q$select team_add_member(null, null, 'x', null, '{}')$q$, 'permission denied');
reset role;

select 'Team access checks passed' as result;
rollback;
