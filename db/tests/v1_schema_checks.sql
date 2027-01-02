-- Checks for migrations 0002–0006 (v1 schema, Phase 1). Run against a throwaway copy that has them
-- applied. Everything happens in one transaction that is rolled back, so the copy is left unchanged.
--
--   psql "$REHEARSAL_URL" -X -v ON_ERROR_STOP=1 -f db/tests/v1_schema_checks.sql
--
-- Prints one "ok" line per check; the first failure stops the run with the reason.

\set QUIET on
begin;
set local client_min_messages = notice;

create temp table t_before as
  select (select count(*) from startups) s, (select count(*) from investors) i,
         (select count(*) from pipeline_deals) p, (select count(*) from meetings) m,
         (select count(*) from matches) x, (select count(*) from mail_log) l;

do $$
declare
  v1 text[] := array['audit_log','app_config','automation_runs','automation_errors','team_members','mailboxes',
    'permissions','team_permissions','startup_aliases','startup_pitch','startup_documents','investor_contacts',
    'investor_criteria','investor_criteria_history','email_suppressions','rematch_queue','deals','deal_messages',
    'deal_events','meeting_notes','thesis_change_proposals','doc_requests','deal_triggers','followups',
    'thesis_asks','thesis_ask_deals','prospects','prospect_messages','email_templates','notifications',
    'workflow_controls','send_limits','visibility_sections','visibility_template','startup_visibility',
    'founder_hidden_items'];
  missing text[]; no_rls text[];
begin
  select array_agg(t) into missing from unnest(v1) t where to_regclass('public.' || t) is null;
  if missing is not null then raise exception 'missing tables: %', missing; end if;
  raise notice 'ok  1  all % new v1 tables exist', array_length(v1, 1);

  select array_agg(c.relname) into no_rls from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relname = any(v1) and not c.relrowsecurity;
  if no_rls is not null then raise exception 'row security off on: %', no_rls; end if;
  raise notice 'ok  2  row security is on for every new table';
end $$;

-- 3. Existing tables still take today's writes (what the sync jobs do), and keep their data.
do $$
declare sid bigint; iid bigint;
begin
  select id into sid from startups order by id limit 1;
  select id into iid from investors order by id limit 1;
  update startups set notes = notes, updated_at = now() where id = sid;
  update investors set notes = notes where id = iid;
  insert into startup_match_profile (startup_name, startup_id, sector_codes)
    values ('zz_check_startup', null, '{saas}');
  insert into meetings (startup_id, investor_id, scheduled_at) values (sid, iid, now());
  raise notice 'ok  3  existing tables accept today''s writes unchanged';
end $$;

-- 4. Audit log: real changes logged, no-op updates skipped, rows can't be edited.
do $$
declare n int; mid smallint;
begin
  insert into team_members (display_name) values ('zz Check Member') returning id into mid;
  update team_members set display_name = 'zz Check Member 2' where id = mid;
  update team_members set display_name = 'zz Check Member 2' where id = mid;   -- no change
  select count(*) into n from audit_log where table_name = 'team_members' and row_id = mid::text;
  if n <> 2 then raise exception 'expected 2 audit rows (insert, update), got %', n; end if;
  begin
    update audit_log set changed_by = 'x' where table_name = 'team_members';
    raise exception 'audit_log update was allowed';
  exception when raise_exception then
    if sqlerrm not like '%append-only%' then raise; end if;
  end;
  raise notice 'ok  4  audit log records real changes only and cannot be edited';
end $$;

-- 5. Deals: one live deal per firm, version bump, timeline copies ids and is append-only.
do $$
declare sid bigint; iid bigint; did bigint; v int; e record;
begin
  select id into sid from startups order by id limit 1;
  select id into iid from investors order by id limit 1;
  insert into deals (deal_code, startup_id, investor_id, status) values ('ZZ001', sid, iid, 'active')
    returning id into did;
  begin
    insert into deals (deal_code, startup_id, investor_id, status) values ('ZZ002', sid, iid, 'planned');
    raise exception 'second live deal for the same firm was allowed';
  exception when unique_violation then null;
  end;
  update deals set status = 'replied' where id = did;
  update deals set status = 'replied' where id = did;                          -- no change
  select version into v from deals where id = did;
  if v <> 2 then raise exception 'expected version 2, got %', v; end if;

  insert into deal_events (deal_id, startup_id, investor_id, kind) values (did, 0, 0, 'reply')
    returning * into e;
  if e.startup_id <> sid or e.investor_id <> iid then raise exception 'deal_events did not copy ids'; end if;
  begin
    update deal_events set kind = 'note' where id = e.id;
    raise exception 'deal_events update was allowed';
  exception when raise_exception then
    if sqlerrm not like '%append-only%' then raise; end if;
  end;

  insert into deal_messages (deal_id, step, idempotency_key) values (did, 'fu1', did || ':fu1');
  begin
    insert into deal_messages (deal_id, step, idempotency_key) values (did, 'fu1', did || ':fu1');
    raise exception 'the same email was queued twice';
  exception when unique_violation then null;
  end;
  update deals set status = 'passed' where id = did;
  insert into deals (deal_code, startup_id, investor_id) values ('ZZ003', sid, iid);   -- allowed once closed
  raise notice 'ok  5  deals: one live per firm, versioned, timeline append-only, no double sends';
end $$;

-- 6. Thesis history is written automatically.
do $$
declare iid bigint; n int;
begin
  -- An investor with no thesis yet: once the sheet loader has run, most investors already have one,
  -- and a second thesis row for the same investor is refused by the primary key.
  select id into iid from investors i
   where not exists (select 1 from investor_criteria c where c.investor_id = i.id)
   order by id limit 1;
  if iid is null then raise exception 'check 6 needs an investor without a thesis'; end if;
  insert into investor_criteria (investor_id, cheque_min_cr, cheque_max_cr, source) values (iid, 1, 5, 'team');
  update investor_criteria set cheque_max_cr = 8 where investor_id = iid;
  select count(*) into n from investor_criteria_history where investor_id = iid;
  if n <> 2 then raise exception 'expected 2 thesis versions, got %', n; end if;
  begin
    update investor_criteria set cheque_min_cr = 10 where investor_id = iid;
    raise exception 'cheque_min above cheque_max was allowed';
  exception when check_violation then null;
  end;
  raise notice 'ok  6  thesis versions are kept automatically; bad cheque ranges are refused';
end $$;

-- 7. Founder visibility defaults (sign-off decision 4) and overrides.
do $$
declare sid bigint;
begin
  select id into sid from startups order by id limit 1;
  if not founder_can_see(sid, 'stages') then raise exception 'stages should be visible by default'; end if;
  if founder_can_see(sid, 'email_content') or founder_can_see(sid, 'match_reasons') then
    raise exception 'email_content and match_reasons should be hidden by default'; end if;
  if founder_can_see(sid, 'no_such_section') then raise exception 'unknown sections should be hidden'; end if;
  insert into startup_visibility (startup_id, section_key, visible) values (sid, 'email_content', true);
  if not founder_can_see(sid, 'email_content') then raise exception 'per-startup override ignored'; end if;
  raise notice 'ok  7  founder visibility: agreed defaults, per-startup override wins';
end $$;

-- 8–10 run as a signed-in team member, the way the CRM will.
create temp table t_ids as
  select (select id from app_users where role = 'owner' and active order by created_at limit 1) as owner_uid,
         (select id from app_users where role = 'founder' order by created_at limit 1) as founder_uid;
grant select on t_ids to authenticated;
-- Browsers have no rights here since 0029. Put them back inside this rolled-back transaction, so
-- the row level security underneath stays tested as the second line of defence.
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

do $$
declare u uuid := (select owner_uid from t_ids);
begin
  if u is null then raise exception 'no owner login in this copy to test with'; end if;
  insert into team_members (display_name, user_id) values ('zz Check Admin', u);
end $$;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', owner_uid, 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', owner_uid::text, true)  -- older auth.uid() reads only this
  from t_ids \gset

do $$
declare n int;
begin
  if has_permission('controls.pause') then raise exception 'permission granted without a grant'; end if;
  select count(*) into n from deals;                      -- team can read
  update workflow_controls set enabled = false;           -- no rows match for a user without the grant
  begin
    insert into send_limits (scope, daily_total_cap) values ('global', 50);
    raise exception 'send_limits insert allowed without controls.caps';
  exception when insufficient_privilege then null;
  end;
  update team_members set is_super_admin = true where display_name = 'zz Check Admin';
  if exists (select 1 from team_members where is_super_admin) then
    raise exception 'a user without admins.manage made themselves super admin';
  end if;
  raise notice 'ok  8  without a grant: can read, cannot change controls or become super admin';
end $$;

reset role;
insert into team_permissions (member_id, permission_key)
  select id, p from team_members, unnest(array['controls.caps','admins.manage']) p
   where display_name = 'zz Check Admin';
set local role authenticated;

do $$
begin
  if not has_permission('controls.caps') then raise exception 'grant not seen'; end if;
  insert into send_limits (scope, daily_total_cap) values ('global', 100);    -- under the 120 ceiling
  begin
    insert into send_limits (scope, scope_id, daily_total_cap) values ('mailbox', '1', 500);
    raise exception 'cap above the safe ceiling was allowed';
  exception when raise_exception then
    if sqlerrm not like '%caps_above_safe%' then raise; end if;
  end;
  if (select updated_by from send_limits where scope = 'global') is null then
    raise exception 'send_limits.updated_by not filled';
  end if;
  begin
    update team_members set is_super_admin = true where display_name = 'zz Check Admin';
    raise exception 'an admin made themselves super admin';
  exception when raise_exception then
    if sqlerrm not like '%migration%' then raise; end if;
  end;
  raise notice 'ok  9  with grants: caps up to the ceiling only, change is signed; super admin stays migration-only';
end $$;

reset role;
do $$
declare n int;
begin
  select count(*) into n from control_changes where table_name = 'send_limits';
  if n < 1 then raise exception 'control_changes shows no history'; end if;
  if not exists (select 1 from control_changes
                 where table_name = 'send_limits' and changed_by = 'user:' || (select owner_uid from t_ids)) then
    raise exception 'audit did not record the signed-in user as the one who changed the limit';
  end if;
  raise notice 'ok 10  Control Center history shows who changed which limit';
end $$;

-- 11. Founders and investors see none of the new tables yet (their access comes in Phase 3).
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', founder_uid, 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', founder_uid::text, true)  -- older auth.uid() reads only this
  from t_ids \gset
do $$
declare n int;
begin
  if (select founder_uid from t_ids) is null then raise notice 'skip 11  no founder login in this copy'; return; end if;
  select count(*) into n from deals;
  if n <> 0 then raise exception 'a founder can read % deals', n; end if;
  select count(*) into n from audit_log;
  if n <> 0 then raise exception 'a founder can read the audit log'; end if;
  raise notice 'ok 11  a founder login sees no rows in the new tables';
end $$;
reset role;

do $$
declare b record; a record;
begin
  select * into b from t_before;
  select (select count(*) from startups) s, (select count(*) from investors) i,
         (select count(*) from pipeline_deals) p, (select count(*) from matches) x,
         (select count(*) from mail_log) l into a;
  if (b.s, b.i, b.p, b.x, b.l) is distinct from (a.s, a.i, a.p, a.x, a.l) then
    raise exception 'existing row counts changed: before % after %', b, a;
  end if;
  raise notice 'ok 12  existing data untouched (% startups, % investors, % pipeline rows)', a.s, a.i, a.p;
end $$;

rollback;
