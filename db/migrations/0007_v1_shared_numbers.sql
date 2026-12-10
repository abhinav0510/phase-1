-- 0007 v1 shared number functions (DELIVERY-PHASES §1 goal B3, §4 Phase 1).
--
-- Every number shown on more than one screen is computed here, once, from the rules in
-- docs/architecture/METRIC-DICTIONARY.md. The founder dashboard, admin pages, CRM and daily report
-- all call these functions (from Phase 3), so they always agree. To change a rule, change the one
-- helper below that holds it; every screen follows.
--
-- They read only the v1 tables, which stay empty until the Phase 2 loader fills them.
-- Who may call: the team; a founder for their own startup (always the founder view); an investor
-- for their own firm; and the app's server (service role), which is trusted to pass the right view.

set local search_path = public;

-- ---------- The rules (one place each) ----------

-- Active deal: live status and contact within the last 60 days (dictionary; may change later).
create function public.deal_is_active(status text, last_contact_at timestamptz, first_shared_at timestamptz)
  returns boolean language sql stable
as $$
  select status in ('active','replied','interested','meeting')
     and coalesce(last_contact_at, first_shared_at) >= now() - interval '60 days'
$$;

-- Reply: an investor answer. Out-of-office auto-replies and bounces are not replies.
create function public.event_is_reply(kind text, payload jsonb)
  returns boolean language sql immutable
as $$
  select kind = 'reply' and coalesce(payload ->> 'reply_kind', '') not in ('out_of_office','bounce')
$$;

-- Second meeting: a scheduled or held meeting for a pair that already had an earlier held meeting.
-- Counts as soon as it is booked. Computed live so it is right even when an earlier meeting changes.
create function public.meeting_is_second(mid bigint)
  returns boolean language sql stable
  set search_path = public
as $$
  select m.status in ('scheduled','held')
     and exists (select 1 from meetings p
                  where p.startup_id = m.startup_id and p.investor_id = m.investor_id
                    and p.id <> m.id and p.status = 'held' and p.scheduled_at < m.scheduled_at)
    from meetings m where m.id = mid
$$;

-- Today in IST, the day every daily figure uses.
create function public.ist_today() returns date language sql stable
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- ---------- Who may see what ----------

-- Returns the view to use ('team' or 'founder') or refuses. A founder always gets the founder view;
-- the team may ask for it ("View as founder"); the server passes it when serving a founder.
create function public.startup_view(sid bigint, requested text)
  returns text language plpgsql stable security definer
  set search_path = public
as $$
begin
  if requested not in ('team','founder') then
    raise exception 'view must be team or founder' using errcode = '22023';
  end if;
  if auth.uid() is null then return requested; end if;            -- the app's server (service role)
  if is_staff() then return requested; end if;
  if current_startup_id() = sid then return 'founder'; end if;
  raise exception 'not allowed to read startup %', sid using errcode = '42501';
end $$;

-- Deals a founder may see: not hidden one by one, and not with a hidden investor.
create function public.founder_deal_visible(sid bigint, did bigint, iid bigint)
  returns boolean language sql stable
  set search_path = public
as $$
  select not founder_item_hidden(sid, 'deal', did) and not founder_item_hidden(sid, 'investor', iid)
$$;

-- ---------- startup_meetings ----------

create function public.startup_meetings(sid bigint, view text default 'team')
  returns table (
    meeting_id    bigint,
    deal_id       bigint,
    investor_id   bigint,
    investor_name text,
    scheduled_at  timestamptz,
    duration_min  int,
    status        text,
    is_upcoming   boolean,
    is_second     boolean,
    meet_link     text,
    has_notes     boolean
  )
  language plpgsql stable security definer
  set search_path = public
as $$
declare
  v text := startup_view(sid, view);
  f boolean := v = 'founder';
  show_firm boolean := not f or founder_can_see(sid, 'firm_names');
  show_detail boolean := not f or founder_can_see(sid, 'meeting_details');
begin
  return query
  select m.id, m.deal_id, m.investor_id,
         case when show_firm then i.name end,
         m.scheduled_at, m.duration_min, m.status,
         m.status = 'scheduled' and m.scheduled_at > now(),
         meeting_is_second(m.id),
         case when show_detail then m.meet_link end,
         exists (select 1 from meeting_notes n where n.meeting_id = m.id)
    from meetings m
    left join investors i on i.id = m.investor_id
   where m.startup_id = sid
     and m.status is not null                                  -- v1 rows only (filled from Phase 2)
     and (not f or (not founder_item_hidden(sid, 'meeting', m.id)
                    and founder_deal_visible(sid, coalesce(m.deal_id, 0), m.investor_id)))
   order by m.scheduled_at desc;
end $$;

-- ---------- startup_summary ----------

create function public.startup_summary(sid bigint, view text default 'team')
  returns jsonb
  language plpgsql stable security definer
  set search_path = public
as $$
declare
  v text := startup_view(sid, view);
  f boolean := v = 'founder';
  r jsonb;
begin
  if f and not founder_can_see(sid, 'counts') then
    return jsonb_build_object('startup_id', sid, 'view', v, 'counts_hidden', true, 'as_of', now());
  end if;

  with d as (
    select * from deals
     where startup_id = sid and (not f or founder_deal_visible(sid, id, investor_id))
  ), m as (
    select * from startup_meetings(sid, v)
  )
  select jsonb_build_object(
    'startup_id',            sid,
    'view',                  v,
    'investors_shared_with', (select count(distinct d.investor_id) from d
                               where exists (select 1 from deal_messages x
                                              where x.deal_id = d.id and x.step = 'initial' and x.status = 'sent')),
    'active_deals',          (select count(*) from d where deal_is_active(d.status, d.last_contact_at, d.first_shared_at)),
    'replies',               (select count(*) from d
                               where exists (select 1 from deal_events e
                                              where e.deal_id = d.id and event_is_reply(e.kind, e.payload))),
    'scheduled_meetings',    (select count(*) from m where m.is_upcoming),
    'meetings_held',         (select count(*) from m where m.status = 'held'),
    'second_meetings',       (select count(*) from m where m.is_second),
    'as_of',                 now())
  into r;
  return r;
end $$;

-- ---------- investor_summary ----------

create function public.investor_summary(iid bigint)
  returns jsonb
  language plpgsql stable security definer
  set search_path = public
as $$
declare r jsonb;
begin
  if auth.uid() is not null and not is_staff() and current_investor_id() is distinct from iid then
    raise exception 'not allowed to read investor %', iid using errcode = '42501';
  end if;
  select jsonb_build_object(
    'investor_id',        iid,
    'startups_shared',    (select count(distinct d.startup_id) from deals d
                            where d.investor_id = iid
                              and exists (select 1 from deal_messages x
                                           where x.deal_id = d.id and x.step = 'initial' and x.status = 'sent')),
    'active_deals',       (select count(*) from deals d
                            where d.investor_id = iid and deal_is_active(d.status, d.last_contact_at, d.first_shared_at)),
    'replies',            (select count(*) from deals d
                            where d.investor_id = iid
                              and exists (select 1 from deal_events e
                                           where e.deal_id = d.id and event_is_reply(e.kind, e.payload))),
    'scheduled_meetings', (select count(*) from meetings m
                            where m.investor_id = iid and m.status = 'scheduled' and m.scheduled_at > now()),
    'meetings_held',      (select count(*) from meetings m where m.investor_id = iid and m.status = 'held'),
    'second_meetings',    (select count(*) from meetings m
                            where m.investor_id = iid and m.status is not null and meeting_is_second(m.id)),
    'as_of',              now())
  into r;
  return r;
end $$;

-- ---------- deal_board (team only) ----------

create function public.deal_board(owner smallint default null, only_active boolean default false)
  returns table (
    deal_id             bigint,
    deal_code           text,
    startup_id          bigint,
    startup_name        text,
    investor_id         bigint,
    investor_name       text,
    owner_id            smallint,
    owner_name          text,
    status              text,
    is_active           boolean,
    is_paused           boolean,
    first_shared_at     timestamptz,
    last_contact_at     timestamptz,
    days_since_contact  int,
    next_action         text,
    next_due            date,
    days_overdue        int,
    next_message_step   text,
    next_message_on     date,
    replied             boolean,
    version             int
  )
  language plpgsql stable security definer
  set search_path = public
as $$
begin
  if auth.uid() is not null and not is_staff() then
    raise exception 'the deal board is for the team only' using errcode = '42501';
  end if;
  return query
  select d.id, d.deal_code, d.startup_id, s.name, d.investor_id, i.name, d.owner_id, t.display_name,
         d.status,
         deal_is_active(d.status, d.last_contact_at, d.first_shared_at),
         d.is_paused, d.first_shared_at, d.last_contact_at,
         (ist_today() - (coalesce(d.last_contact_at, d.first_shared_at) at time zone 'Asia/Kolkata')::date),
         d.next_action, d.next_due,
         greatest(ist_today() - d.next_due, 0),
         nm.step, nm.scheduled_for,
         exists (select 1 from deal_events e where e.deal_id = d.id and event_is_reply(e.kind, e.payload)),
         d.version
    from deals d
    join startups s on s.id = d.startup_id
    join investors i on i.id = d.investor_id
    left join team_members t on t.id = d.owner_id
    left join lateral (select x.step, x.scheduled_for from deal_messages x
                        where x.deal_id = d.id and x.status = 'queued'
                        order by x.scheduled_for nulls last limit 1) nm on true
   where (deal_board.owner is null or d.owner_id = deal_board.owner)
     and (not only_active or deal_is_active(d.status, d.last_contact_at, d.first_shared_at))
   order by d.next_due nulls last, d.last_contact_at desc nulls last;
end $$;

-- ---------- daily_report (team only) ----------

create function public.daily_report(on_day date default null)
  returns table (
    owner_id         smallint,
    owner_name       text,
    first_emails     int,
    followups        int,
    replies          int,
    passes           int,
    meetings_booked  int,
    meetings_held    int
  )
  language plpgsql stable security definer
  set search_path = public
as $$
declare d0 date := coalesce(on_day, ist_today());
begin
  if auth.uid() is not null and not is_staff() then
    raise exception 'the daily report is for the team only' using errcode = '42501';
  end if;
  return query
  with sends as (
    select dl.owner_id, x.step from deal_messages x join deals dl on dl.id = x.deal_id
     where x.status = 'sent' and (x.sent_at at time zone 'Asia/Kolkata')::date = d0
  ), ev as (
    select dl.owner_id, e.kind, e.payload from deal_events e join deals dl on dl.id = e.deal_id
     where (e.at at time zone 'Asia/Kolkata')::date = d0
  ), held as (
    select dl.owner_id from meetings m join deals dl on dl.id = m.deal_id
     where m.status = 'held' and (m.scheduled_at at time zone 'Asia/Kolkata')::date = d0
  ), owners as (
    select s.owner_id from sends s union select e.owner_id from ev e union select h.owner_id from held h
  )
  select o.owner_id, coalesce(t.display_name, 'Unassigned'),
         (select count(*) from sends s where s.owner_id is not distinct from o.owner_id and s.step = 'initial')::int,
         (select count(*) from sends s where s.owner_id is not distinct from o.owner_id and s.step in ('fu1','fu2','fu3'))::int,
         (select count(*) from ev e where e.owner_id is not distinct from o.owner_id and event_is_reply(e.kind, e.payload))::int,
         (select count(*) from ev e where e.owner_id is not distinct from o.owner_id and e.kind = 'passed')::int,
         (select count(*) from ev e where e.owner_id is not distinct from o.owner_id and e.kind = 'meeting_booked')::int,
         (select count(*) from held h where h.owner_id is not distinct from o.owner_id)::int
    from owners o left join team_members t on t.id = o.owner_id
   order by 2;
end $$;

-- ---------- Who can call them ----------
-- Not anonymous visitors. Signed-in users are checked inside each function.
revoke execute on function public.startup_view(bigint, text),
                           public.startup_meetings(bigint, text),
                           public.startup_summary(bigint, text),
                           public.investor_summary(bigint),
                           public.deal_board(smallint, boolean),
                           public.daily_report(date)
  from public, anon;
grant execute on function public.startup_meetings(bigint, text),
                          public.startup_summary(bigint, text),
                          public.investor_summary(bigint),
                          public.deal_board(smallint, boolean),
                          public.daily_report(date)
  to authenticated, service_role;
