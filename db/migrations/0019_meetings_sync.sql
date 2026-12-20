-- New calendar events become meetings again.
--
-- CAL-SYNC (n8n) saves calendar events every hour and then calls resolve_meetings(), which turns them into
-- meetings. Since the move to this server that call was always cut off by the API's 8 second limit, so no
-- meeting was added. It compared every event since 2024 with every startup and investor, every hour.
--
-- 1. Our own addresses never identify an investor. A teammate in an investor's CC field is on nearly every
--    invite, so every event would have been taken for a meeting with that investor. (resolve_mail uses this too.)
-- 2. Only events from the last 45 days and the future are looked at. CAL-SYNC reads 30 days back, so nothing
--    it can change is missed, and older meetings stay as they are.
-- 3. The call may take up to 60 seconds. The API reads this limit from the function.

create or replace view public.v_investor_email as
 select i.id as investor_id,
    lower(m.m[1]) as email,
    split_part(lower(m.m[1]), '@', 2) as domain
   from investors i,
    lateral regexp_matches(lower(coalesce(i.email, '') || ' ' || coalesce(i.cc_email, '')), '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}', 'g') m(m)
  where split_part(lower(m.m[1]), '@', 2) <> 'sidanaventures.com';

CREATE OR REPLACE FUNCTION public.resolve_meetings()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET statement_timeout TO '60s'
AS $function$
declare r jsonb := '{}'::jsonb; n int;
begin
  with ev as (
    select e.ical_uid, e.summary, e.start_at, e.status, e.meet_link, e.attendees,
           regexp_replace(lower(coalesce(e.summary,'')), '[^a-z0-9]', '', 'g') as nk
      from cal_events e
     where e.start_at >= now() - interval '45 days' and coalesce(e.summary,'') <> ''
  ),
  att as (
    select ev.ical_uid, lower(btrim(a)) as email
      from ev, lateral unnest(string_to_array(coalesce(ev.attendees,''), ',')) as a
     where btrim(a) <> ''
  ),
  ia_all as (
    select a.ical_uid, ie.investor_id, 2 as pri
      from att a join v_investor_email ie on ie.email = a.email
    union all
    select a.ical_uid, d.investor_id, 1 as pri
      from att a join v_investor_domain d on split_part(a.email, '@', 2) = d.domain
  ),
  inv_att as (
    select ical_uid, investor_id from (
      select ical_uid, investor_id,
             row_number() over (partition by ical_uid order by pri desc, investor_id) rn
        from ia_all) z where rn = 1
  ),
  inv_title as (
    select nk, investor_id from (
      select ev.nk, k.id as investor_id,
             row_number() over (partition by ev.nk order by k.klen desc, k.id) rn
        from ev join v_investor_key k on position(k.k in ev.nk) > 0) z where rn = 1
  ),
  st_all as (
    select ev.nk, k.id as startup_id, k.k as sk, k.klen as w
      from ev join v_startup_key k on position(k.k in ev.nk) > 0
    union all
    select ev.nk, a.startup_id, a.alias as sk, length(a.alias) as w
      from ev join name_alias a on position(a.alias in ev.nk) > 0
  ),
  st as (
    select nk, startup_id, startup_key from (
      select nk, startup_id, sk as startup_key,
             row_number() over (partition by nk order by w desc, startup_id) rn
        from st_all) z where rn = 1
  ),
  j as (
    select ev.ical_uid, ev.summary, ev.start_at, ev.status, ev.meet_link,
           st.startup_id,
           coalesce(ia.investor_id, it.investor_id) as investor_id,
           st.startup_key,
           (select count(*) from att a
             where a.ical_uid = ev.ical_uid and a.email not like '%@sidanaventures.com') as outsiders
      from ev
      left join st on st.nk = ev.nk
      left join inv_title it on it.nk = ev.nk
      left join inv_att ia on ia.ical_uid = ev.ical_uid
  ),
  k as (
    select j.*,
           -- Label for whichever side is not in the book, with our own name,
           -- our people, the matched side and the scheduling words removed.
           tidy_label(clean_counterparty(j.summary,
             coalesce((select i.name from investors i where i.id = j.investor_id),
                      (select s.name from startups  s where s.id = j.startup_id)))) as other_text
      from j
  )
  insert into meetings (ical_uid, startup_id, investor_id, startup_name, investor_name,
                        in_book, scheduled_at, held, meet_link, source, notes)
  select k.ical_uid, k.startup_id, k.investor_id,
         case when k.startup_id  is null then left(k.other_text, 120) end,
         case when k.investor_id is null then left(k.other_text, 120) end,
         (k.startup_id is not null and k.investor_id is not null),
         k.start_at,
         case when k.status = 'cancelled' then false else null end,
         k.meet_link, 'email', left(coalesce(k.summary,''), 300)
    from k
   where k.outsiders > 0
     and ( k.investor_id is not null
        or ( k.startup_id is not null
             and k.other_text is not null
             and length(regexp_replace(lower(k.other_text), '[^a-z0-9]', '', 'g')) >= 4
             and position(coalesce(k.startup_key,'~')
                   in regexp_replace(lower(k.other_text), '[^a-z0-9]', '', 'g')) = 0 ) )
  on conflict (ical_uid) where ical_uid is not null do update
     set scheduled_at  = excluded.scheduled_at,
         meet_link     = excluded.meet_link,
         investor_id   = coalesce(excluded.investor_id, meetings.investor_id),
         startup_id    = coalesce(excluded.startup_id,  meetings.startup_id),
         startup_name  = excluded.startup_name,
         investor_name = excluded.investor_name,
         held          = coalesce(meetings.held, excluded.held),
         notes         = excluded.notes;
  get diagnostics n = row_count; r := r || jsonb_build_object('meetings_upserted', n);

  -- A label of four characters or fewer is noise, not a company.
  update meetings set startup_name = null
   where startup_name is not null
     and length(regexp_replace(lower(startup_name), '[^a-z0-9]', '', 'g')) <= 4;
  update meetings set investor_name = null
   where investor_name is not null
     and length(regexp_replace(lower(investor_name), '[^a-z0-9]', '', 'g')) <= 4;


  -- An off-book label is kept only if we have actually emailed that company's
  -- domain. "madras mindworks" matches madrasmindworks.com and survives;
  -- "Bokaria" is a person at a fund we already named, and does not.
  --
  -- Compared label-set against domain-set, not row against row: the naive
  -- form was every label times every one of 34k mail rows and hit the
  -- statement timeout, which would have killed the nightly sync.
  with doms as materialized (
    select distinct regexp_replace(lower(split_part(from_email, '@', 2)), '[^a-z0-9]', '', 'g') as d
      from mail_log where from_email is not null and from_email like '%@%'
  ), labels as (
    select distinct regexp_replace(lower(startup_name), '[^a-z0-9]', '', 'g') as k
      from meetings where startup_id is null and startup_name is not null
  ), good as (
    select l.k from labels l
     where length(l.k) >= 5
       and exists (select 1 from doms where position(l.k in doms.d) > 0)
  )
  update meetings m set startup_name = null
   where m.startup_id is null and m.startup_name is not null
     and regexp_replace(lower(m.startup_name), '[^a-z0-9]', '', 'g') not in (select k from good);

  update meetings set superseded_by = 'no counterparty'
   where superseded_by is null and startup_id is null and investor_id is null
     and startup_name is null and investor_name is null;

  with ord as (
    select id, row_number() over (partition by coalesce(startup_id, -1), coalesce(investor_id, -1)
                                  order by scheduled_at) as seq
      from meetings where superseded_by is null
  )
  update meetings m set is_second = (o.seq > 1)
    from ord o where o.id = m.id and m.is_second is distinct from (o.seq > 1);
  get diagnostics n = row_count; r := r || jsonb_build_object('second_flags_fixed', n);

  return r;
end $function$;
