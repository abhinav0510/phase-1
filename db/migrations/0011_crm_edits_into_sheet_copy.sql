-- 0011 CRM edits are also written into the sheet copy (FINAL-SHIFT-DESIGN.md §4).
--
-- After the shift the sheet copy is what WF1 and WF2 read, and the CRM tables are refreshed from it.
-- So every CRM edit and setting change must land in the copy too, in the sheet's own text, or the next
-- refresh would undo it and the workflows would never see it. crm_edit_begin marks the transaction as
-- a CRM edit; triggers on the edited tables then write the matching cells. Before the shift (no copy
-- loaded) the triggers do nothing. If a copy is loaded but the row cannot be found, the edit is refused,
-- so the CRM and the copy never disagree.
--
-- Fields with no sheet column stay in the database only: startups.bucket and notes, investors.notes,
-- deals.pause_reason. The refresh from the copy leaves those alone.

set local search_path = public;

-- ---------- Mark CRM edits ----------
create or replace function public.crm_edit_begin(uid uuid, perm text) returns void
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
  perform set_config('app.crm_edit', 'on', true);
end $$;

create function sheet.loaded(p_tab text) returns boolean
  language sql stable as $$ select exists (select 1 from sheet.tabs where name = p_tab) $$;

create function sheet.crm_actor() returns text
  language sql stable as $$ select 'crm:' || coalesce(nullif(current_setting('app.actor', true), ''), 'unknown') $$;

-- Rows of a tab whose first-match column equals a name: exact (trimmed), else case- and space-insensitive.
create function sheet.rows_named(p_tab text, p_col text, p_name text) returns setof int
  language plpgsql stable as $$
begin
  return query select row_no from sheet.rows where tab = p_tab and btrim(cells ->> p_col) = btrim(p_name) order by row_no;
  if not found then
    return query select row_no from sheet.rows
                  where tab = p_tab
                    and lower(regexp_replace(btrim(cells ->> p_col), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'))
                  order by row_no;
  end if;
end $$;

-- Write the same cells into every row of a tab that matches a name; refuse if none does.
create function sheet.put_named(p_tab text, p_col text, p_name text, p_values jsonb) returns void
  language plpgsql as $$
declare r int; n int := 0;
begin
  if p_values = '{}' or not sheet.loaded(p_tab) then return; end if;
  for r in select * from sheet.rows_named(p_tab, p_col, p_name) loop
    perform sheet.put_row(p_tab, r, p_values, sheet.crm_actor());
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'not_in_sheet: % is not in the % tab, so the workflows would not see this change', p_name, p_tab
      using errcode = 'P0001';
  end if;
end $$;

-- The owner as the sheet writes it: the CONFIG OWNER_x value or STARTUPS owner text that already
-- means this team member, else the display name.
create function sheet.owner_text(p_member smallint) returns text
  language sql stable as $$
  with tm as (select id, lower(display_name) dn from public.team_members where id = p_member),
  cand as (
    select btrim(cells ->> 'value') t, 0 pri, 1 n from sheet.rows
     where tab = 'CONFIG' and cells ->> 'setting' like 'OWNER\__' and coalesce(btrim(cells ->> 'value'), '') <> ''
    union all
    select btrim(cells ->> 'owner'), 1, count(*) from sheet.rows
     where tab = 'STARTUPS' and coalesce(btrim(cells ->> 'owner'), '') <> '' group by 1
  )
  select coalesce(
    (select c.t from cand c, tm
      where lower(regexp_replace(c.t, '\s+', ' ', 'g')) = tm.dn
         or exists (select 1 from migration.team_alias a
                     where a.alias = lower(regexp_replace(c.t, '\s+', ' ', 'g')) and a.team_member_id = tm.id)
      order by c.pri, c.n desc limit 1),
    (select display_name from public.team_members where id = p_member))
$$;

-- ---------- Settings → CONFIG rows ----------
create function sheet.put_config(p_key text, p_text text) returns void
  language plpgsql as $$
declare r int;
begin
  select row_no into r from sheet.rows where tab = 'CONFIG' and btrim(cells ->> 'setting') = p_key order by row_no limit 1;
  if r is null then
    select coalesce(max(row_no), 1) + 1 into r from sheet.rows where tab = 'CONFIG';
    perform sheet.put_row('CONFIG', r, jsonb_build_object('setting', p_key), sheet.crm_actor());
  end if;
  perform sheet.put_row('CONFIG', r, jsonb_build_object('value', coalesce(p_text, '')), sheet.crm_actor());
end $$;

create function sheet.mirror_setting() returns trigger
  language plpgsql security definer set search_path = public as $$
declare r setting_rules; v jsonb := new.value; g int[];
begin
  if new.value is not distinct from old.value or not sheet.loaded('CONFIG') then return null; end if;
  select * into r from setting_rules where key = new.key;
  if r.sheet_key is null then return null; end if;               -- WF1's hard-coded caps: no CONFIG row today
  if r.kind = 'gaps' then
    -- [2, 6, 10] days from the first email → FU1_DAYS 2, FU2_DAYS 4, FU3_DAYS 4 (days after the step before)
    g := array(select (e #>> '{}')::int from jsonb_array_elements(v) e);
    perform sheet.put_config('FU1_DAYS', g[1]::text);
    perform sheet.put_config('FU2_DAYS', (g[2] - g[1])::text);
    perform sheet.put_config('FU3_DAYS', (g[3] - g[2])::text);
  else
    perform sheet.put_config(r.sheet_key, case r.kind
      when 'switch' then case when v = 'true'::jsonb then 'Yes' else '' end     -- any text pauses; blank runs
      when 'list'   then (select string_agg(e #>> '{}', ', ' order by o) from jsonb_array_elements(v) with ordinality t(e, o))
      else v #>> '{}' end);
  end if;
  return null;
end $$;

create trigger sheet_mirror after update on public.app_config
  for each row when (current_setting('app.crm_edit', true) = 'on')
  execute function sheet.mirror_setting();

-- ---------- Startups → STARTUPS rows ----------
create function sheet.mirror_startup() returns trigger
  language plpgsql security definer set search_path = public as $$
declare c jsonb := '{}';
begin
  if new.lifecycle_status is distinct from old.lifecycle_status then
    c := c || jsonb_build_object('active', case when new.lifecycle_status = 'active' then 'Yes' else 'No' end);
  end if;
  if new.pause_reason is distinct from old.pause_reason then
    c := c || jsonb_build_object('pause_reason', coalesce(new.pause_reason, ''));
  end if;
  if new.owner_id is distinct from old.owner_id and new.owner_id is not null then
    c := c || jsonb_build_object('owner', sheet.owner_text(new.owner_id));
  end if;
  perform sheet.put_named('STARTUPS', 'startup', new.name, c);
  return null;
end $$;

create trigger sheet_mirror after update on public.startups
  for each row when (current_setting('app.crm_edit', true) = 'on')
  execute function sheet.mirror_startup();

-- ---------- Investors → INVESTORS and INVESTOR_CRITERIA rows ----------
-- The sheet → database rule (SYNC-BOOK): ACTIVE→active, HOLD/STOP/INACTIVE→paused, DNC→do_not_contact,
-- PENDING→pending. Going back, a status that already means the same thing is left as written.
create function sheet.criteria_status(s public.investor_status) returns text
  language sql immutable as $$
  select case s when 'active' then 'ACTIVE' when 'engaged' then 'ACTIVE' when 'paused' then 'HOLD'
                when 'do_not_contact' then 'DNC' when 'passed_all' then 'STOP' else 'PENDING' end $$;

create function sheet.status_means(t text) returns text
  language sql immutable as $$
  select case upper(btrim(coalesce(t, ''))) when 'ACTIVE' then 'active' when 'HOLD' then 'paused' when 'STOP' then 'paused'
              when 'INACTIVE' then 'paused' when 'DNC' then 'do_not_contact' else 'pending' end $$;

create function sheet.mirror_investor() returns trigger
  language plpgsql security definer set search_path = public as $$
declare c jsonb := '{}'; r int; cur text; want text;
begin
  if new.do_not_contact is distinct from old.do_not_contact then
    if new.do_not_contact then
      -- Keep the reason already written ("Yes - opted out …"); otherwise just Yes.
      for r in select * from sheet.rows_named('INVESTORS', 'investor', new.name) loop
        if coalesce((select cells ->> 'do_not_contact' from sheet.rows where tab = 'INVESTORS' and row_no = r), '') = '' then
          perform sheet.put_row('INVESTORS', r, '{"do_not_contact":"Yes"}', sheet.crm_actor());
        end if;
      end loop;
    else
      c := c || '{"do_not_contact":""}';
    end if;
  end if;
  if new.contact_person is distinct from old.contact_person then
    c := c || jsonb_build_object('contact_person', coalesce(new.contact_person, ''));
  end if;
  if c <> '{}' then
    perform sheet.put_named('INVESTORS', 'investor', new.name, c);
  elsif new.do_not_contact is distinct from old.do_not_contact and sheet.loaded('INVESTORS')
        and not exists (select 1 from sheet.rows_named('INVESTORS', 'investor', new.name)) then
    raise exception 'not_in_sheet: % is not in the INVESTORS tab, so the workflows would not see this change', new.name
      using errcode = 'P0001';
  end if;

  if sheet.loaded('INVESTOR_CRITERIA') then
    for r in select * from sheet.rows_named('INVESTOR_CRITERIA', 'investor', new.name) loop
      cur := (select cells ->> 'status' from sheet.rows where tab = 'INVESTOR_CRITERIA' and row_no = r);
      want := null;
      if new.status is distinct from old.status and sheet.status_means(cur) is distinct from
         (case when new.status = 'engaged' then 'active' when new.status = 'passed_all' then 'paused' else new.status::text end) then
        want := sheet.criteria_status(new.status);
      end if;
      -- Taking an investor off "do not contact" while the thesis row still says DNC would be undone at once.
      if new.do_not_contact = false and old.do_not_contact and upper(btrim(coalesce(want, cur, ''))) = 'DNC' then
        raise exception 'invalid: % is marked DNC in its thesis status; change the status as well', new.name;
      end if;
      if want is not null then
        perform sheet.put_row('INVESTOR_CRITERIA', r, jsonb_build_object('status', want), sheet.crm_actor());
      end if;
    end loop;
  end if;
  return null;
end $$;

create trigger sheet_mirror after update on public.investors
  for each row when (current_setting('app.crm_edit', true) = 'on')
  execute function sheet.mirror_investor();

-- ---------- Deals → PIPELINE rows ----------
create function sheet.mirror_deal() returns trigger
  language plpgsql security definer set search_path = public as $$
declare c jsonb := '{}';
begin
  if new.next_action is distinct from old.next_action then
    c := c || jsonb_build_object('next_action', coalesce(new.next_action, ''));
  end if;
  if new.next_due is distinct from old.next_due then
    c := c || jsonb_build_object('next_due', coalesce(to_char(new.next_due, 'YYYY-MM-DD'), ''));  -- WF2 needs ISO
  end if;
  if new.notes is distinct from old.notes then
    c := c || jsonb_build_object('notes', coalesce(new.notes, ''));
  end if;
  if new.is_paused is distinct from old.is_paused then
    c := c || jsonb_build_object('pause', case when new.is_paused then 'Yes' else '' end);
  end if;
  perform sheet.put_named('PIPELINE', 'deal_id', new.deal_code, c);
  return null;
end $$;

create trigger sheet_mirror after update on public.deals
  for each row when (current_setting('app.crm_edit', true) = 'on')
  execute function sheet.mirror_deal();

revoke all on all functions in schema sheet from public, anon, authenticated;
