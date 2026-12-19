-- 0009 CRM editing: settings rules, the settings WF1/WF2 will read, and the CRM edit functions.
-- Design: docs/architecture/FINAL-SHIFT-DESIGN.md §2–3.
--
-- Additive only. Editing stays OFF (app_config crm_editing = false) until the shift day: until then the
-- Pilot sheet is the master and the nightly refresh would overwrite any edit made here.
--
-- The CRM calls these functions from the server with the service role and passes the signed-in user's
-- id; only the service role may execute them. Each function checks that user's permission itself.

set local search_path = public;

-- ---------- Settings WF1, WF2 and the reply agent will read after the shift ----------
-- Values here are starting values only. Lists that name real firms or startups start empty: the final
-- load on the shift day copies them from the sheet's CONFIG tab (and WF2's built-in blocked list).
insert into public.app_config (key, value, description) values
  ('crm_editing',                'false', 'Editing in the CRM. Off until the shift day; the sheet is the master until then'),
  -- These three are normally created by the sheet loader; listed so an empty database has them too.
  ('daily_new_sends_per_mailbox','25',    'WF2: new investors per mailbox per day (CONFIG DAILY_NEW_SENDS)'),
  ('investor_lock_days',         '0',     'WF2: days an investor rests after an email (CONFIG INVESTOR_LOCK_DAYS)'),
  ('manual_startups',            '[]',    'Startups shared by hand; automation skips them (CONFIG MANUAL_STARTUPS)'),
  ('new_per_investor_day',       '1',     'WF2: new emails to one investor per day'),
  ('new_per_investor_week',      '5',     'WF2: new emails to one investor per week'),
  ('new_per_startup_week',       '15',    'WF2: new emails for one startup per week'),
  ('blocked_investors',          '[]',    'WF2: investors never emailed'),
  ('digest_investors',           '[]',    'WF2: investors who get one digest email instead of single deals'),
  ('digest_no_fu',               '[]',    'WF2: digest investors who get no follow-ups'),
  ('digest_exclude_startups',    '[]',    'WF2: startups never put in a digest'),
  ('digest_deals_per_email',     '5',     'WF2: deals per digest email'),
  ('digest_per_week',            '15',    'WF2: digest deals per investor per week'),
  ('match_cap_investor_day',     '1',     'WF1: new matches per investor per day'),
  ('match_cap_investor_week',    '5',     'WF1: new matches per investor per week'),
  ('match_cap_owner_day',        '25',    'WF1: new matches per owner per day'),
  ('match_cap_startup_week',     '10',    'WF1: new matches per startup per week'),
  ('match_min_startup_week',     '10',    'WF1: matches each active startup should get per week'),
  ('match_horizon_weekdays',     '60',    'WF1: how many working days ahead matching plans'),
  ('min_round_to_cheque',        '2',     'WF1: smallest round as a multiple of the investor''s cheque'),
  ('reshare_after_days',         '60',    'WF1: days before a passed or silent pair can be shared again'),
  ('reshare_max_per_pair',       '1',     'WF1: times one pair can be re-shared'),
  ('reshare_max_per_run',        '150',   'WF1: re-shares per matching run'),
  ('opener_model',               '""',    'WF1: AI model for opener lines (blank = the workflow default)'),
  ('opener_max_per_run',         '300',   'WF1: opener lines written per run'),
  ('thesis_verify_model',        '""',    'WF1: AI model for the nightly thesis check (blank = the workflow default)'),
  ('thesis_verify_max_per_night','100',   'WF1: investor theses checked per night'),
  ('thesis_verify_per_run',      '25',    'WF1: investor theses checked per run')
on conflict (key) do nothing;

-- ---------- What can be edited, and how ----------
create table public.setting_rules (
  key         text primary key references public.app_config(key),
  sheet_key   text,                            -- the CONFIG name n8n uses today
  kind        text not null check (kind in ('switch','int','list','text','gaps')),
  min_value   int,
  max_value   int,
  is_cap      boolean not null default false,  -- above safe_ceiling_per_mailbox needs controls.caps_above_safe
  permission  text not null references public.permissions(key),
  used_by     text not null,
  grp         text not null,                   -- groups on the Settings screen
  sort        int not null default 0,
  label       text not null,
  help        text
);
alter table public.setting_rules enable row level security;
create policy team_read on public.setting_rules for select to authenticated using (is_staff());

insert into public.setting_rules (key, sheet_key, kind, min_value, max_value, is_cap, permission, used_by, grp, sort, label, help) values
  ('global_pause',              'GLOBAL_PAUSE',          'switch', null, null, false, 'controls.pause', 'WF1, WF2, reply agent', 'Pause', 1,
     'Pause all deal sharing', 'Stops every send, follow-up, match and agent write on its next step.'),
  ('daily_new_sends_per_mailbox','DAILY_NEW_SENDS',      'int', 0, 500, true,  'controls.caps', 'WF2', 'Sending', 10,
     'New investors per mailbox per day', 'First emails each mailbox may send in a day. Follow-ups are not counted.'),
  ('new_per_investor_day',      'WF2_NEW_PER_INVESTOR_DAY','int', 0, 10, false, 'controls.caps', 'WF2', 'Sending', 11,
     'New emails to one investor per day', null),
  ('new_per_investor_week',     'WF2_NEW_PER_INVESTOR_WEEK','int', 0, 50, false, 'controls.caps', 'WF2', 'Sending', 12,
     'New emails to one investor per week', null),
  ('new_per_startup_week',      'WF2_NEW_PER_STARTUP_WEEK','int', 0, 500, false, 'controls.caps', 'WF2', 'Sending', 13,
     'New emails for one startup per week', null),
  ('investor_lock_days',        'INVESTOR_LOCK_DAYS',    'int', 0, 90, false, 'controls.caps', 'WF2', 'Sending', 14,
     'Days an investor rests after an email', '0 means no rest.'),
  ('followup_gaps_days',        'FU1_DAYS, FU2_DAYS, FU3_DAYS', 'gaps', 1, 60, false, 'controls.caps', 'WF2', 'Follow-ups', 20,
     'Days between follow-ups', 'Days from the first email to follow-up 1, then to follow-up 2, then to follow-up 3.'),
  ('manual_startups',           'MANUAL_STARTUPS',       'list', null, null, false, 'records.edit', 'WF1, WF2, reply agent', 'Lists', 30,
     'Startups shared by hand', 'Automation skips these startups.'),
  ('blocked_investors',         'BLOCKED_INVESTORS',     'list', null, null, false, 'records.edit', 'WF2, reply agent', 'Lists', 31,
     'Investors never emailed', null),
  ('digest_investors',          'DIGEST_INVESTORS',      'list', null, null, false, 'records.edit', 'WF2', 'Digest', 40,
     'Investors who get a digest', 'They get several deals in one email instead of one email per deal.'),
  ('digest_no_fu',              'DIGEST_NO_FU',          'list', null, null, false, 'records.edit', 'WF2', 'Digest', 41,
     'Digest investors with no follow-ups', null),
  ('digest_exclude_startups',   'DIGEST_EXCLUDE_STARTUPS','list', null, null, false, 'records.edit', 'WF2', 'Digest', 42,
     'Startups never put in a digest', null),
  ('digest_deals_per_email',    'DIGEST_DEALS_PER_EMAIL','int', 1, 20, false, 'controls.caps', 'WF2', 'Digest', 43,
     'Deals per digest email', null),
  ('digest_per_week',           'DIGEST_PER_WEEK',       'int', 0, 100, false, 'controls.caps', 'WF2', 'Digest', 44,
     'Digest deals per investor per week', null),
  ('match_cap_investor_day',    null,                    'int', 0, 10, false, 'controls.caps', 'WF1', 'Matching', 50,
     'New matches per investor per day', null),
  ('match_cap_investor_week',   null,                    'int', 0, 50, false, 'controls.caps', 'WF1', 'Matching', 51,
     'New matches per investor per week', null),
  ('match_cap_owner_day',       null,                    'int', 0, 500, true,  'controls.caps', 'WF1', 'Matching', 52,
     'New matches per owner per day', 'Should match the mailbox''s daily new-investor limit.'),
  ('match_cap_startup_week',    null,                    'int', 0, 500, false, 'controls.caps', 'WF1', 'Matching', 53,
     'New matches per startup per week', null),
  ('match_min_startup_week',    null,                    'int', 0, 500, false, 'controls.caps', 'WF1', 'Matching', 54,
     'Matches each active startup should get per week', null),
  ('min_round_to_cheque',       'MIN_ROUND_TO_CHEQUE',   'int', 1, 20, false, 'controls.caps', 'WF1', 'Matching', 55,
     'Smallest round, as a multiple of the cheque', null),
  ('reshare_after_days',        'RESHARE_AFTER_DAYS',    'int', 7, 365, false, 'controls.caps', 'WF1', 'Matching', 56,
     'Days before a pair can be shared again', null),
  ('reshare_max_per_pair',      'RESHARE_MAX_PER_PAIR',  'int', 0, 5, false, 'controls.caps', 'WF1', 'Matching', 57,
     'Re-shares allowed per pair', null),
  ('reshare_max_per_run',       'RESHARE_MAX_PER_RUN',   'int', 0, 1000, false, 'controls.caps', 'WF1', 'Matching', 58,
     'Re-shares per matching run', null),
  ('opener_max_per_run',        'OPENER_MAX_PER_RUN',    'int', 0, 1000, false, 'controls.caps', 'WF1', 'AI', 60,
     'Opener lines written per run', null),
  ('thesis_verify_max_per_night','THESIS_VERIFY_MAX_PER_NIGHT','int', 0, 1000, false, 'controls.caps', 'WF1', 'AI', 61,
     'Investor theses checked per night', null),
  ('thesis_verify_per_run',     'THESIS_VERIFY_PER_RUN', 'int', 0, 200, false, 'controls.caps', 'WF1', 'AI', 62,
     'Investor theses checked per run', null);

-- ---------- Permission checks for a given user (the CRM passes the signed-in user) ----------
create function public.has_permission_for(uid uuid, perm text) returns boolean
  language sql stable security definer
  set search_path = public
as $$
  select exists (
    select 1 from team_members tm
    where tm.user_id = uid and tm.active
      and (tm.is_super_admin
           or exists (select 1 from team_permissions tp
                      where tp.member_id = tm.id and tp.permission_key = perm))
  )
$$;

-- The shared start of every CRM edit: editing on, the user allowed, the change recorded as theirs.
create function public.crm_edit_begin(uid uuid, perm text) returns void
  language plpgsql
  set search_path = public
as $$
begin
  if coalesce((select value from app_config where key = 'crm_editing'), 'false'::jsonb) <> 'true'::jsonb then
    raise exception 'editing_off: editing in the CRM is not switched on yet; make the change in the Pilot sheet'
      using errcode = 'P0001';
  end if;
  if uid is null or not has_permission_for(uid, perm) then
    raise exception 'not_allowed: you need the % permission for this change', perm using errcode = '42501';
  end if;
  perform set_config('app.actor', 'user:' || uid::text, true);
end $$;

-- "Someone else saved first": who and when, from the audit log.
create function public.crm_conflict(tbl text, row_key text) returns void
  language plpgsql
  set search_path = public
as $$
declare who text; at timestamptz;
begin
  select coalesce(tm.display_name, a.changed_by), a.changed_at into who, at
    from audit_log a
    left join team_members tm on a.changed_by = 'user:' || tm.user_id::text
   where a.table_name = tbl and a.row_id = row_key
   order by a.changed_at desc limit 1;
  raise exception 'conflict: changed by % at %; reload and try again',
    coalesce(who, 'someone else'), coalesce(to_char(at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'just now')
    using errcode = '40001';
end $$;

-- ---------- Change one setting ----------
create function public.crm_set_setting(uid uuid, p_key text, p_value jsonb, p_expected timestamptz)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  r setting_rules;
  cur app_config;
  ceiling int := (select (value #>> '{}')::int from app_config where key = 'safe_ceiling_per_mailbox');
  n numeric;
  prev int;
  el jsonb;
begin
  select * into r from setting_rules where key = p_key;
  if not found then raise exception 'unknown_setting: % cannot be changed in the CRM', p_key; end if;
  perform crm_edit_begin(uid, r.permission);

  select * into cur from app_config where key = p_key for update;
  if p_expected is not null and cur.updated_at is distinct from p_expected then
    perform crm_conflict('app_config', p_key);
  end if;

  -- Check the value against the rule.
  if r.kind = 'switch' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'invalid: % must be on or off', r.label; end if;
  elsif r.kind = 'int' then
    if jsonb_typeof(p_value) <> 'number' then raise exception 'invalid: % must be a whole number', r.label; end if;
    n := (p_value #>> '{}')::numeric;
    if n <> trunc(n) or n < coalesce(r.min_value, n) or n > coalesce(r.max_value, n) then
      raise exception 'invalid: % must be a whole number from % to %', r.label, r.min_value, r.max_value;
    end if;
    if r.is_cap and n > coalesce(ceiling, 0) and not has_permission_for(uid, 'controls.caps_above_safe') then
      raise exception 'not_allowed: above the safe limit of % per mailbox needs the controls.caps_above_safe permission', ceiling
        using errcode = '42501';
    end if;
  elsif r.kind = 'list' then
    if jsonb_typeof(p_value) <> 'array'
       or exists (select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'string' or btrim(e #>> '{}') = '') then
      raise exception 'invalid: % must be a list of names', r.label;
    end if;
    -- Tidy: trimmed, no repeats, in the order given.
    select coalesce(jsonb_agg(v order by first), '[]') into p_value from (
      select btrim(e #>> '{}') v, min(ord) first
        from jsonb_array_elements(p_value) with ordinality t(e, ord) group by 1) x;
  elsif r.kind = 'text' then
    if jsonb_typeof(p_value) <> 'string' then raise exception 'invalid: % must be text', r.label; end if;
  elsif r.kind = 'gaps' then
    -- Stored as days from the first email (e.g. [2, 6, 10]): each step after the one before.
    if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) <> 3 then
      raise exception 'invalid: % needs three numbers', r.label;
    end if;
    prev := 0;
    for el in select e from jsonb_array_elements(p_value) e loop
      if jsonb_typeof(el) <> 'number' or (el #>> '{}')::numeric <> trunc((el #>> '{}')::numeric)
         or (el #>> '{}')::int <= prev or (el #>> '{}')::int - prev > r.max_value then
        raise exception 'invalid: each follow-up must come 1 to % days after the one before', r.max_value;
      end if;
      prev := (el #>> '{}')::int;
    end loop;
  end if;

  update app_config set value = p_value, updated_by = uid, updated_at = now()
   where key = p_key
  returning * into cur;
  return to_jsonb(cur);
end $$;

-- ---------- Startups and investors get the same version and history as the v1 tables ----------
-- (0003 left this for when the loader writes them; the nightly refresh does now.)
create trigger version before update on public.startups
  for each row execute function public.bump_version();
create trigger version before update on public.investors
  for each row execute function public.bump_version();
create trigger audit after insert or update or delete on public.startups
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.investors
  for each row execute function public.audit_row();

-- ---------- Edit a startup: team fields only, never what the founder saved ----------
create function public.crm_update_startup(uid uuid, p_id bigint, p_version int, p_changes jsonb)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  allowed constant text[] := array['lifecycle_status','pause_reason','bucket','owner_id','notes'];
  bad text;
  cur startups;
  owner team_members;
begin
  perform crm_edit_begin(uid, 'records.edit');
  select k into bad from jsonb_object_keys(p_changes) k where k <> all (allowed) limit 1;
  if bad is not null then raise exception 'not_editable: % cannot be changed in the CRM', bad; end if;

  select * into cur from startups where id = p_id for update;
  if not found then raise exception 'not_found: startup %', p_id; end if;
  if cur.version <> p_version then perform crm_conflict('startups', p_id::text); end if;

  if p_changes ? 'owner_id' and p_changes ->> 'owner_id' is not null then
    select * into owner from team_members where id = (p_changes ->> 'owner_id')::smallint and active;
    if not found then raise exception 'invalid: that owner is not an active team member'; end if;
  end if;
  if p_changes ->> 'lifecycle_status' = 'paused' and nullif(btrim(coalesce(p_changes ->> 'pause_reason', cur.pause_reason, '')), '') is null then
    raise exception 'invalid: give a reason when pausing a startup';
  end if;

  update startups s set
    lifecycle_status = case when p_changes ? 'lifecycle_status' then p_changes ->> 'lifecycle_status' else s.lifecycle_status end,
    pause_reason     = case when p_changes ? 'pause_reason' then nullif(btrim(p_changes ->> 'pause_reason'), '')
                            when p_changes ->> 'lifecycle_status' = 'active' then null else s.pause_reason end,
    bucket           = case when p_changes ? 'bucket' then (p_changes ->> 'bucket')::bucket else s.bucket end,
    owner_id         = case when p_changes ? 'owner_id' then (p_changes ->> 'owner_id')::smallint else s.owner_id end,
    owner_name       = case when p_changes ? 'owner_id' then owner.display_name else s.owner_name end,
    notes            = case when p_changes ? 'notes' then nullif(p_changes ->> 'notes', '') else s.notes end
  where s.id = p_id
  returning * into cur;
  return to_jsonb(cur);
end $$;

-- ---------- Edit an investor: team fields only, never what the agents write ----------
create function public.crm_update_investor(uid uuid, p_id bigint, p_version int, p_changes jsonb)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  allowed constant text[] := array['status','do_not_contact','contact_person','notes'];
  bad text;
  cur investors;
begin
  perform crm_edit_begin(uid, 'records.edit');
  select k into bad from jsonb_object_keys(p_changes) k where k <> all (allowed) limit 1;
  if bad is not null then raise exception 'not_editable: % cannot be changed in the CRM', bad; end if;
  if p_changes ? 'do_not_contact' and jsonb_typeof(p_changes -> 'do_not_contact') <> 'boolean' then
    raise exception 'invalid: do not contact must be yes or no';
  end if;

  select * into cur from investors where id = p_id for update;
  if not found then raise exception 'not_found: investor %', p_id; end if;
  if cur.version <> p_version then perform crm_conflict('investors', p_id::text); end if;

  update investors i set
    status         = case when p_changes ? 'status' then (p_changes ->> 'status')::investor_status else i.status end,
    do_not_contact = case when p_changes ? 'do_not_contact' then (p_changes ->> 'do_not_contact')::boolean else i.do_not_contact end,
    contact_person = case when p_changes ? 'contact_person' then nullif(btrim(p_changes ->> 'contact_person'), '') else i.contact_person end,
    notes          = case when p_changes ? 'notes' then nullif(p_changes ->> 'notes', '') else i.notes end
  where i.id = p_id
  returning * into cur;
  return to_jsonb(cur);
end $$;

-- ---------- Edit a deal: the team's plan for it, never what the senders recorded ----------
create function public.crm_update_deal(uid uuid, p_code text, p_version int, p_changes jsonb)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  allowed constant text[] := array['next_action','next_due','notes','is_paused','pause_reason'];
  bad text;
  cur deals;
begin
  perform crm_edit_begin(uid, 'records.edit');
  select k into bad from jsonb_object_keys(p_changes) k where k <> all (allowed) limit 1;
  if bad is not null then raise exception 'not_editable: % cannot be changed in the CRM', bad; end if;
  if p_changes ? 'is_paused' and jsonb_typeof(p_changes -> 'is_paused') <> 'boolean' then
    raise exception 'invalid: paused must be yes or no';
  end if;

  select * into cur from deals where deal_code = p_code for update;
  if not found then raise exception 'not_found: deal %', p_code; end if;
  if cur.version <> p_version then perform crm_conflict('deals', cur.id::text); end if;
  if (p_changes -> 'is_paused') = 'true'::jsonb
     and nullif(btrim(coalesce(p_changes ->> 'pause_reason', cur.pause_reason, '')), '') is null then
    raise exception 'invalid: give a reason when pausing a deal';
  end if;

  update deals d set
    next_action  = case when p_changes ? 'next_action' then nullif(btrim(p_changes ->> 'next_action'), '') else d.next_action end,
    next_due     = case when p_changes ? 'next_due' then (nullif(p_changes ->> 'next_due', ''))::date else d.next_due end,
    notes        = case when p_changes ? 'notes' then nullif(p_changes ->> 'notes', '') else d.notes end,
    is_paused    = case when p_changes ? 'is_paused' then (p_changes ->> 'is_paused')::boolean else d.is_paused end,
    pause_reason = case when p_changes ? 'pause_reason' then nullif(btrim(p_changes ->> 'pause_reason'), '')
                        when (p_changes -> 'is_paused') = 'false'::jsonb then null else d.pause_reason end
  where d.id = cur.id
  returning * into cur;
  return to_jsonb(cur);
end $$;

-- ---------- Only the server (service role) may call the edit functions ----------
revoke all on function public.has_permission_for(uuid, text) from public, anon, authenticated;
revoke all on function public.crm_edit_begin(uuid, text) from public, anon, authenticated;
revoke all on function public.crm_conflict(text, text) from public, anon, authenticated;
revoke all on function public.crm_set_setting(uuid, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.crm_update_startup(uuid, bigint, int, jsonb) from public, anon, authenticated;
revoke all on function public.crm_update_investor(uuid, bigint, int, jsonb) from public, anon, authenticated;
revoke all on function public.crm_update_deal(uuid, text, int, jsonb) from public, anon, authenticated;
grant execute on function public.crm_set_setting(uuid, text, jsonb, timestamptz) to service_role;
grant execute on function public.crm_update_startup(uuid, bigint, int, jsonb) to service_role;
grant execute on function public.crm_update_investor(uuid, bigint, int, jsonb) to service_role;
grant execute on function public.crm_update_deal(uuid, text, int, jsonb) to service_role;
grant select on public.setting_rules to service_role;
