-- 0013 Onboarding a new startup from the CRM (decided 18 Dec 2026).
--
-- One call creates the startup with everything WF1 and WF2 need: the startup row (status
-- 'onboarding', so nothing is shared until the team sets it active), its founder contact, deck, and
-- matching profile, and, once the sheet copy is loaded, its STARTUPS, STARTUP_PROFILE and Founders
-- Info rows in the sheet's own text. The founder's login is created by the app right after (Supabase
-- Auth), with a random one-time password shown once.
--
-- Switched off with the rest of CRM editing until the shift (crm_editing); needs the
-- startups.onboard permission (or super admin).

set local search_path = public;

-- Keep only the columns a tab has (STARTUPS gains and loses helper columns over time).
create function sheet.only_headers(p_tab text, obj jsonb) returns jsonb
  language sql stable as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}')
    from jsonb_each(obj) e, sheet.tabs t
   where t.name = p_tab and e.key = any (t.headers)
$$;

create function public.crm_onboard_startup(uid uuid, p jsonb) returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  t text;
  name_ text := btrim(coalesce(p ->> 'name', ''));
  email_ text := lower(btrim(coalesce(p ->> 'founder_email', '')));
  owner team_members;
  desk_ text := upper(btrim(coalesce(p ->> 'desk', '')));
  day_ text := initcap(left(btrim(coalesce(p ->> 'send_day', '')), 3));
  raise_ numeric;
  arr_ numeric;
  codes text[];
  sid bigint;
  mb smallint;
  r int;
begin
  perform crm_edit_begin(uid, 'startups.onboard');

  -- Required fields, in the order the form shows them.
  foreach t in array array['name','sector','stage','founder_name','founder_email','founder_phone','raise_cr','revenue',
                           'desk','send_day','mailbox','deck_link','sector_codes','business_model','stage_code','geography'] loop
    if nullif(btrim(coalesce(p ->> t, p -> t #>> '{}', '')), '') is null
       or (t = 'sector_codes' and jsonb_array_length(coalesce(p -> t, '[]')) = 0) then
      raise exception 'invalid: % is required', replace(t, '_', ' ');
    end if;
  end loop;
  if length(name_) > 120 then raise exception 'invalid: the startup name is too long'; end if;
  if email_ !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid: the founder email is not a valid address'; end if;
  if desk_ not in ('ANGEL', 'MIDDLE') then raise exception 'invalid: desk must be Angel or Middle'; end if;
  if day_ not in ('Mon', 'Tue', 'Wed', 'Thu', 'Fri') then raise exception 'invalid: send day must be Monday to Friday'; end if;
  if p ->> 'deck_link' !~ '^https?://' then raise exception 'invalid: the deck link must start with http:// or https://'; end if;
  begin
    raise_ := (p ->> 'raise_cr')::numeric;
    arr_ := nullif(p ->> 'arr_cr', '')::numeric;
  exception when others then
    raise exception 'invalid: amounts must be numbers in INR crore';
  end;
  if raise_ <= 0 or raise_ > 10000 or arr_ < 0 then raise exception 'invalid: amounts must be numbers in INR crore'; end if;
  select array_agg(distinct upper(btrim(c))) into codes from jsonb_array_elements_text(p -> 'sector_codes') c where btrim(c) <> '';

  select * into owner from team_members where id = (p ->> 'owner_id')::smallint and active;
  if not found then raise exception 'invalid: pick an owner from the team'; end if;

  -- One name per startup: the sheet matches startups by name.
  if exists (select 1 from startups
              where regexp_replace(lower(name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(name_), '[^a-z0-9]', '', 'g')) then
    raise exception 'invalid: a startup called % already exists', name_;
  end if;
  if exists (select 1 from startup_contacts where email = email_) then
    raise exception 'invalid: % is already a founder email for another startup; founders sign in with it, so it must be unique', email_;
  end if;

  select id into mb from mailboxes where active is not false and lower(address) like lower(btrim(p ->> 'mailbox')) || '%' order by id limit 1;

  insert into startups (name, sector, stage, owner_id, owner_name, bucket, status, lifecycle_status, raise_inr_cr,
                        ask_currency, ask_amount, ask_as_written, ask_source, ask_updated_on, revenue_note, desk, send_day, mailbox_id,
                        onboarded_by, onboarded_at)
  values (name_, btrim(p ->> 'sector'), btrim(p ->> 'stage'), owner.id, owner.display_name,
          case desk_ when 'ANGEL' then 'A' else 'C' end::bucket, 'live', 'onboarding', raise_,
          'INR', raise_, 'INR ' || raise_ || ' Cr', 'crm onboarding', current_date, btrim(p ->> 'revenue'), desk_,
          array_position(array['Mon','Tue','Wed','Thu','Fri'], day_), mb, owner.id, now())
  returning id into sid;

  insert into startup_contacts (startup_id, email, founder_name, phone, location, is_primary, source, sheet_name)
  values (sid, email_, btrim(p ->> 'founder_name'), btrim(p ->> 'founder_phone'), nullif(btrim(coalesce(p ->> 'location', '')), ''),
          true, 'crm', name_);

  insert into startup_decks (startup_id, sheet_name, deck_link, link_kind)
  values (sid, name_, btrim(p ->> 'deck_link'), case when p ->> 'deck_link' ~ '(drive|docs)\.google\.com' then 'google' else 'external' end);

  insert into startup_match_profile (startup_name, startup_id, active, confirmed, sector_codes, business_model, stage_code,
                                     raise_cr, arr_cr, geography)
  values (name_, sid, true, 'CRM', codes, upper(btrim(p ->> 'business_model')), upper(btrim(p ->> 'stage_code')),
          raise_, arr_, btrim(p ->> 'geography'));

  -- After the shift: the same startup in the sheet copy, so WF1 and WF2 see it. Not active in STARTUPS
  -- until the team sets it active in the CRM (the mirror trigger writes active Yes then).
  if sheet.loaded('STARTUPS') then
    select coalesce(max(row_no), 1) + 1 into r from sheet.rows where tab = 'STARTUPS';
    perform sheet.put_row('STARTUPS', r, sheet.only_headers('STARTUPS', jsonb_build_object(
      'startup', name_, 'owner', sheet.owner_text(owner.id), 'sector', btrim(p ->> 'sector'), 'stage', btrim(p ->> 'stage'),
      'raise_inr_cr', 'INR ' || raise_ || ' Cr', 'revenue', btrim(p ->> 'revenue'), 'send_day', day_,
      'deck_link', btrim(p ->> 'deck_link'), 'active', 'No', 'desk', desk_, 'mailbox', btrim(p ->> 'mailbox'))),
      sheet.crm_actor());
  end if;
  if sheet.loaded('STARTUP_PROFILE') then
    select coalesce(max(row_no), 1) + 1 into r from sheet.rows where tab = 'STARTUP_PROFILE';
    perform sheet.put_row('STARTUP_PROFILE', r, jsonb_build_object(
      'startup', name_, 'active', 'Yes', 'confirmed', 'CRM', 'sector_codes', array_to_string(codes, ', '),
      'business_model', upper(btrim(p ->> 'business_model')), 'stage_code', upper(btrim(p ->> 'stage_code')),
      'raise_cr', raise_::text, 'arr_cr', coalesce(arr_::text, ''), 'geography', btrim(p ->> 'geography')), sheet.crm_actor());
  end if;
  if sheet.loaded('Founders Info') then
    select coalesce(max(row_no), 1) + 1 into r from sheet.rows where tab = 'Founders Info';
    perform sheet.put_row('Founders Info', r, jsonb_build_object(
      'Startup', name_, 'Founder Name', btrim(p ->> 'founder_name'), 'Emails', email_,
      'Contact Number', btrim(p ->> 'founder_phone'), 'Location', coalesce(btrim(p ->> 'location'), '')), sheet.crm_actor());
  end if;

  return jsonb_build_object('startup_id', sid, 'name', name_);
end $$;

revoke all on function public.crm_onboard_startup(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.crm_onboard_startup(uuid, jsonb) to service_role;
