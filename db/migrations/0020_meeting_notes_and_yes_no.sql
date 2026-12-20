-- Fireflies notes reach their meeting, and "active" is always written Yes or No.
--
-- 1. link_meeting_conclusions() only compared the startup and investor guessed from a call's title. Titles like
--    "A x B", "Founder (Startup) and Sidana Ventures" or "... - Founder Call (...)" give no guess, so those notes
--    were saved and never shown. It now also looks for the meeting's own startup in the call's title.
--    Founders and investors read linked notes, so this is strict: the call starts within 15 minutes of the
--    meeting (45 when both names are in the title), the startup is named whenever the meeting has one, and
--    internal calls, rehearsals and interviews are never linked this way.
-- 2. A ticked checkbox in the old sheet arrived as TRUE. WF1 only accepts "Yes", so it skipped those startups.
--    From now on TRUE and FALSE in the "active" column are stored as Yes and No, whoever writes them.
--    Rows already saved as TRUE are not changed here.

set local search_path = public;

-- Is this name in the title, as whole words? "ZenEdge" finds "Zen Edge"; "Northfund-A" does not find "Northfund and".
create function public.title_names(title text, name text) returns boolean
  language sql immutable
  set search_path = public
as $$
  select length(n) >= 4 and n !~ 'sidana'
     and lower(coalesce(title, '')) ~ ('\m' || regexp_replace(n, '(.)(?=.)', '\1[^a-z0-9]*', 'g') || '\M')
    from (select portal_norm(regexp_replace(coalesce(name, ''), '\s*(\(| - ).*$', '')) as n) x
$$;

create or replace function public.link_meeting_conclusions()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
declare
  by_id    integer;
  by_name  integer;
  by_title integer;
begin
  update meeting_conclusions c
     set meeting_id = m.id, linked_by = 'auto'
    from meetings m
   where c.meeting_id is null
     and m.fireflies_id is not null
     and m.fireflies_id = c.ff_id;
  get diagnostics by_id = row_count;

  with candidates as (
    select distinct on (c.ff_id) c.ff_id, m.id as meeting_id
      from meeting_conclusions c
      join meetings m
        on m.scheduled_at between c.meeting_date - interval '3 hours'
                              and c.meeting_date + interval '3 hours'
      left join startups  s on s.id = m.startup_id
      left join investors i on i.id = m.investor_id
     where c.meeting_id is null
       and c.meeting_date is not null
       and (
         (portal_norm(c.startup_guess) <> ''
          and portal_norm(coalesce(m.startup_name, s.name)) <> ''
          and (portal_norm(coalesce(m.startup_name, s.name)) like '%' || portal_norm(c.startup_guess) || '%'
               or portal_norm(c.startup_guess) like '%' || portal_norm(coalesce(m.startup_name, s.name)) || '%'))
         or
         (portal_norm(c.investor_guess) <> ''
          and portal_norm(coalesce(m.investor_name, i.name)) <> ''
          and (portal_norm(coalesce(m.investor_name, i.name)) like '%' || portal_norm(c.investor_guess) || '%'
               or portal_norm(c.investor_guess) like '%' || portal_norm(coalesce(m.investor_name, i.name)) || '%'))
       )
     order by c.ff_id, abs(extract(epoch from (m.scheduled_at - c.meeting_date)))
  )
  update meeting_conclusions c
     set meeting_id = x.meeting_id, linked_by = 'auto'
    from candidates x
   where c.ff_id = x.ff_id
     and c.meeting_id is null;
  get diagnostics by_name = row_count;

  with near as (
    select c.ff_id, m.id as meeting_id,
           abs(extract(epoch from (m.scheduled_at - c.meeting_date))) / 60 as mins,
           coalesce(m.startup_name, s.name, '') <> '' as has_startup,
           title_names(c.title, coalesce(m.startup_name, s.name)) as startup_named,
           title_names(c.title, coalesce(m.investor_name, i.name)) as investor_named
      from meeting_conclusions c
      join meetings m
        on m.scheduled_at between c.meeting_date - interval '45 minutes'
                              and c.meeting_date + interval '45 minutes'
      left join startups  s on s.id = m.startup_id
      left join investors i on i.id = m.investor_id
     where c.meeting_id is null
       and m.superseded_by is null
       and m.held is distinct from false
       and c.title !~* 'internal|rehearsal|dry run|interview'
  ), candidates as (
    select distinct on (ff_id) ff_id, meeting_id
      from near
     where (startup_named and investor_named)
        or (mins <= 15 and (startup_named or (investor_named and not has_startup)))
     order by ff_id, (startup_named and investor_named) desc, mins, meeting_id
  )
  update meeting_conclusions c
     set meeting_id = x.meeting_id, linked_by = 'auto'
    from candidates x
   where c.ff_id = x.ff_id
     and c.meeting_id is null;
  get diagnostics by_title = row_count;

  return by_id + by_name + by_title;
end;
$function$;

-- The notes already saved find their meetings now, not at 18:00.
select link_meeting_conclusions();

create function sheet.active_yes_no() returns trigger
  language plpgsql
  set search_path = public
as $$
declare yn text := case upper(btrim(new.cells ->> 'active')) when 'TRUE' then 'Yes' when 'FALSE' then 'No' end;
begin
  if yn is null then return new; end if;
  -- Saving another cell of an old TRUE row must not switch that startup on by itself. (put_row writes with
  -- "insert ... on conflict", which arrives here as an insert, so the saved row is looked up.)
  if new.cells ->> 'active' is not distinct from
     (select cells ->> 'active' from sheet.rows where tab = new.tab and row_no = new.row_no) then return new; end if;
  new.cells := new.cells || jsonb_build_object('active', yn);
  new.raw := new.raw || jsonb_build_object('active', yn);
  return new;
end $$;

create trigger active_yes_no before insert or update on sheet.rows
  for each row when (new.tab in ('STARTUPS', 'STARTUP_PROFILE'))
  execute function sheet.active_yes_no();
