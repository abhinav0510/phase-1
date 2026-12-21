-- Drafts of a new startup (0021). Run after ci_seed.sql. Made-up values; rolled back.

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
  ('00000000-0000-4000-8000-0000000000d2', 'drafter@example.test'),
  ('00000000-0000-4000-8000-0000000000d3', 'second@example.test'),
  ('00000000-0000-4000-8000-0000000000d4', 'noperm@example.test');
insert into public.app_users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-0000000000d2', 'drafter@example.test', 'Drafter', 'owner'),
  ('00000000-0000-4000-8000-0000000000d3', 'second@example.test', 'Second', 'owner'),
  ('00000000-0000-4000-8000-0000000000d4', 'noperm@example.test', 'No Perm', 'owner');
insert into public.team_members (display_name, user_id) values
  ('Test Drafter', '00000000-0000-4000-8000-0000000000d2'),
  ('Test Second', '00000000-0000-4000-8000-0000000000d3'),
  ('Test No Perm', '00000000-0000-4000-8000-0000000000d4');
insert into public.team_permissions (member_id, permission_key)
  select id, 'startups.onboard' from team_members where display_name in ('Test Drafter', 'Test Second');

create temp table t as select
  '00000000-0000-4000-8000-0000000000d2'::uuid a,
  '00000000-0000-4000-8000-0000000000d3'::uuid b,
  '00000000-0000-4000-8000-0000000000d4'::uuid no_user;
create temp table v (k text primary key, j jsonb);

-- Off until the shift, and only with the onboarding permission.
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, null, null, '{"name":"Zz Draft Labs"}', 0)$q$, (select a from t)), 'editing_off');
update app_config set value = 'true' where key = 'crm_editing';
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, null, null, '{"name":"Zz Draft Labs"}', 0)$q$, (select no_user from t)), 'not_allowed');

-- An empty form (the geography default alone) is not a draft.
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, null, null, '{"name":" ","geography":"India","sector_codes":[]}', 0)$q$, (select a from t)),
  'invalid: fill in at least one field');

-- A new draft: only the form's own fields are kept, as text.
insert into v select 'first', crm_save_startup_draft((select a from t), null, null,
  '{"name":"Zz Draft Labs","raise_cr":3,"founder_email":"f@zz-draft.example.test","sector_codes":["SAAS_ENTERPRISE",7],"password":"nope","owner_id":12}', 1);
select pg_temp.check((select (j ->> 'version')::int = 1 from v where k = 'first'), 'a new draft starts at version 1');
create temp table d as select (j ->> 'id')::bigint id from v where k = 'first';
select pg_temp.check((select data = '{"name":"Zz Draft Labs","raise_cr":"3","founder_email":"f@zz-draft.example.test","sector_codes":["SAAS_ENTERPRISE"],"owner_id":"12"}'::jsonb
                        and step = 1 and created_by = (select a from t) from startup_drafts where id = (select id from d)),
  'only the form fields are stored, numbers as text, unknown keys and non-text codes dropped');

-- Someone else continues it from version 1.
insert into v select 'second', crm_save_startup_draft((select b from t), (select id from d), 1, '{"name":"Zz Draft Labs","revenue":"Pre-revenue"}', 2);
select pg_temp.check((select version = 2 and step = 2 and updated_by = (select b from t) and created_by = (select a from t)
                        from startup_drafts where id = (select id from d)), 'a second person saves over version 1: version 2, theirs');

-- The first person's save, still from version 1, is refused and names who saved.
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, %s, 1, '{"name":"Zz Old"}', 0)$q$, (select a from t), (select id from d)),
  'conflict: Test Second saved this draft at');
select pg_temp.check((select data ->> 'revenue' = 'Pre-revenue' from startup_drafts where id = (select id from d)), 'the refused save changed nothing');

-- Used to create the startup: out of the list, and no more saves.
select crm_finish_startup_draft((select b from t), (select id from d), null);
select pg_temp.check((select finished_at is not null and discarded_at is null from startup_drafts where id = (select id from d)), 'finished');
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, %s, 3, '{"name":"Zz Again"}', 0)$q$, (select a from t), (select id from d)),
  'invalid: this draft was already used');
select pg_temp.must_fail(format($q$select crm_discard_startup_draft(%L, %s, 3)$q$, (select a from t), (select id from d)),
  'invalid: this draft was already used');

-- Discarding: from the current version only, and then it is closed.
insert into v select 'third', crm_save_startup_draft((select a from t), null, null, '{"name":"Zz Throwaway"}', 0);
select pg_temp.must_fail(format($q$select crm_discard_startup_draft(%L, %s, 9)$q$, (select b from t), (select (j ->> 'id')::bigint from v where k = 'third')),
  'conflict: Test Drafter saved this draft at');
select crm_discard_startup_draft((select b from t), (select (j ->> 'id')::bigint from v where k = 'third'), 1);
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, %s, 2, '{"name":"Zz Back"}', 0)$q$, (select a from t), (select (j ->> 'id')::bigint from v where k = 'third')),
  'invalid: Test Second discarded this draft');
select pg_temp.must_fail(format($q$select crm_save_startup_draft(%L, 987654321, 1, '{"name":"Zz Nowhere"}', 0)$q$, (select a from t)), 'not_found');

-- Not reachable by signed-in users or the public: only the app's server, which checks the person.
set local role authenticated;
select pg_temp.must_fail($q$select count(*) from startup_drafts$q$, 'permission denied');
select pg_temp.must_fail($q$select crm_save_startup_draft(null, null, null, '{"name":"x"}', 0)$q$, 'permission denied');
reset role;
set local role anon;
select pg_temp.must_fail($q$select count(*) from startup_drafts$q$, 'permission denied');
reset role;

select 'Startup draft checks passed' as result;
rollback;
