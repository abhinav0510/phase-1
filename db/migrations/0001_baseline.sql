-- baseline: 0001 Baseline: the public schema of the cloud Supabase project as it was on
-- baseline: 6 Dec 2026, before the move to the self-hosted database. Generated, not written by
-- baseline: hand: `deploy/db/cloud-copy.sh schema` (pg_dump --schema-only --schema=public).
-- baseline: It replaces MIGRATIONS/001-019, which had been run by hand in the cloud project.
-- baseline: cloud-copy.sh compares the live cloud schema with this file (ignoring these lines)
-- baseline: and refuses to copy if they differ. Never edit it: add 0002 and onward instead.
--
-- PostgreSQL database dump
--



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--

CREATE SCHEMA IF NOT EXISTS public;


ALTER SCHEMA public OWNER TO pg_database_owner;

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: ai_action; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.ai_action AS ENUM (
    'matched',
    'scored',
    'sent',
    'classified',
    'extracted',
    'added',
    'booked',
    'skipped',
    'error'
);


ALTER TYPE public.ai_action OWNER TO postgres;

--
-- Name: bucket; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.bucket AS ENUM (
    'HOT10',
    'A',
    'B',
    'C',
    'UNASSIGNED'
);


ALTER TYPE public.bucket OWNER TO postgres;

--
-- Name: channel; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.channel AS ENUM (
    'email',
    'linkedin',
    'whatsapp',
    'call',
    'event',
    'referral'
);


ALTER TYPE public.channel OWNER TO postgres;

--
-- Name: doc_class; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.doc_class AS ENUM (
    'strong',
    'weak',
    'needs_review'
);


ALTER TYPE public.doc_class OWNER TO postgres;

--
-- Name: investor_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.investor_status AS ENUM (
    'active',
    'engaged',
    'pending',
    'paused',
    'passed_all',
    'do_not_contact'
);


ALTER TYPE public.investor_status OWNER TO postgres;

--
-- Name: investor_type; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.investor_type AS ENUM (
    'angel',
    'angel_network',
    'syndicate',
    'micro_vc',
    'seed_fund',
    'institutional_vc',
    'family_office',
    'other'
);


ALTER TYPE public.investor_type OWNER TO postgres;

--
-- Name: match_state; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.match_state AS ENUM (
    'queued',
    'sent',
    'paused',
    'tracker_only',
    'not_queued'
);


ALTER TYPE public.match_state OWNER TO postgres;

--
-- Name: match_type; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.match_type AS ENUM (
    'strict',
    'perfect',
    'sector_only',
    'stage_off',
    'below_min_cheque'
);


ALTER TYPE public.match_type OWNER TO postgres;

--
-- Name: reply_kind; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.reply_kind AS ENUM (
    'interested',
    'pass',
    'unclear',
    'out_of_office',
    'bounce'
);


ALTER TYPE public.reply_kind OWNER TO postgres;

--
-- Name: startup_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.startup_status AS ENUM (
    'live',
    'a1_ready',
    'a2_waiting',
    'term_sheet',
    'closed',
    'silent',
    'blocked',
    'mandate_closed'
);


ALTER TYPE public.startup_status OWNER TO postgres;

--
-- Name: user_role; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.user_role AS ENUM (
    'owner',
    'ops',
    'deals_desk',
    'angel_desk',
    'founder',
    'investor'
);


ALTER TYPE public.user_role OWNER TO postgres;

--
-- Name: can_see_startup(bigint); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.can_see_startup(sid bigint) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from startups s where s.id = sid)
     and (is_admin()
       or (current_app_role() = 'deals_desk' and (select bucket from startups where id = sid) in ('HOT10','C'))
       or (current_app_role() = 'angel_desk' and (select bucket from startups where id = sid) in ('A','B'))
       or (current_app_role() = 'founder'    and sid = current_startup_id()))
$$;


ALTER FUNCTION public.can_see_startup(sid bigint) OWNER TO postgres;

--
-- Name: classify_replies(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.classify_replies() RETURNS jsonb
    LANGUAGE sql
    AS $$ select digest_replies() $$;


ALTER FUNCTION public.classify_replies() OWNER TO postgres;

--
-- Name: clean_counterparty(text, text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.clean_counterparty(title text, drop_name text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $_$
  with toks as (
    select coalesce(nullif(string_agg(
             regexp_replace(w, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'), '|'), ''), '(?!)') as alt
      from regexp_split_to_table(lower(coalesce(drop_name, '')), '\s+') as w
     where length(w) >= 3
  )
  select nullif(btrim(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    coalesce(title, ''),
    -- a person signed with our suffix is us, not the other side
    '(?i)\m[a-z]+(\s+[a-z]+)?\s+sv\M', ' ', 'g'),
    '(?i)\m(sidana ventures llp|sidana ventures|sidana)\M', ' ', 'g'),
    -- the side already identified
    '(?i)\m(' || (select alt from toks) || ')\M', ' ', 'g'),
    -- our people
    '(?i)\m(aditya|rakesh|shradhaa|shradha|akansha|bhawna|bhawana|ashish|chaman|tanishq|sakshi|neeti)\M', ' ', 'g'),
    -- recurrence, durations, honorifics, scheduling words
    '(?i)\m(\d+\s*(minute|min|hour|hr)s?( meeting| call)?|regular|weekly|monthly|quarterly|daily|recurring|standup|stand up|touch ?base|check ?in|catch ?up|follow ?up|kick ?off|event name|google meet|zoom|teams|meeting|call|sync|session|slot|invite|invitation|reschedul\w*|new time|tentative|confirmed|discussion|intro|update|review|mr|mrs|ms|dr|sir|and|with|the)\M', ' ', 'g'),
    '[|<>()\[\]:,\-/]+', ' ', 'g'))
  , '')
$_$;


ALTER FUNCTION public.clean_counterparty(title text, drop_name text) OWNER TO postgres;

--
-- Name: clean_snippet(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.clean_snippet(raw text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $_$
  select nullif(btrim(
    regexp_replace(
      left(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              replace(replace(replace(replace(replace(replace(coalesce(raw, ''),
                '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'),
                '&nbsp;', ' '), '&amp;', '&'),
              '(?is)\s*(On\s+\w{3},?\s+\w{3}\s+\d{1,2},?\s+\d{4}.*|On\s+\w{3},\s+\d{1,2}\s+\w{3}\s+\d{4}.*|-{2,}\s*Original Message.*|From:\s+\S+@.*|_{5,}.*|\*{5,}.*)$', ''),
            '(?is)\s*\m(best regards|warm regards|kind regards|best wishes|thanks (and|&) regards|many thanks|sincerely|cheers|regards|best)\M\s*[,.]?\s.{0,120}$', ''),
          '(?i)^\s*(hi|hello|hey|dear|good (morning|afternoon|evening))\s+[\w.\-]{1,24}\s*[,:]?\s+', ''),
        240),
      '\s+', ' ', 'g')
  ), '')
$_$;


ALTER FUNCTION public.clean_snippet(raw text) OWNER TO postgres;

--
-- Name: current_app_role(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.current_app_role() RETURNS public.user_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select role from app_users where id = auth.uid() and active
$$;


ALTER FUNCTION public.current_app_role() OWNER TO postgres;

--
-- Name: current_investor_id(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.current_investor_id() RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select investor_id from app_users where id = auth.uid() and active
$$;


ALTER FUNCTION public.current_investor_id() OWNER TO postgres;

--
-- Name: current_startup_id(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.current_startup_id() RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select startup_id from public.app_users where id = auth.uid();
$$;


ALTER FUNCTION public.current_startup_id() OWNER TO postgres;

--
-- Name: dedupe_meetings(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.dedupe_meetings() RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare r jsonb := '{}'::jsonb; n int;
begin
  -- The hand-loaded rows stand down in favour of the calendar-keyed ones.
  update meetings set superseded_by = 'cal_sync'
   where ical_uid is null and superseded_by is null
     and exists (select 1 from meetings k where k.ical_uid is not null);
  get diagnostics n = row_count; r := r || jsonb_build_object('handloaded_superseded', n);

  -- Same pair, same calendar day, more than one entry: keep the earliest.
  with d as (
    select id, row_number() over (
             partition by coalesce(startup_id, -1), coalesce(investor_id, -1),
                          (scheduled_at at time zone 'Asia/Kolkata')::date
             order by scheduled_at, id) as seq
      from meetings where superseded_by is null
  )
  update meetings m set superseded_by = 'same-day duplicate'
    from d where d.id = m.id and d.seq > 1;
  get diagnostics n = row_count; r := r || jsonb_build_object('same_day_duplicates', n);

  -- Recount firsts and seconds over what survives.
  with ord as (
    select id, row_number() over (partition by coalesce(startup_id, -1), coalesce(investor_id, -1)
                                  order by scheduled_at) as seq
      from meetings where superseded_by is null
  )
  update meetings m set is_second = (o.seq > 1)
    from ord o where o.id = m.id and m.is_second is distinct from (o.seq > 1);
  get diagnostics n = row_count; r := r || jsonb_build_object('second_flags_fixed', n);

  return r;
end $$;


ALTER FUNCTION public.dedupe_meetings() OWNER TO postgres;

--
-- Name: digest_replies(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.digest_replies() RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare r jsonb := '{}'::jsonb; n int;
begin
  update mail_log set reply_gist = clean_snippet(snippet)
   where direction = 'in' and snippet is not null
     and reply_gist is distinct from clean_snippet(snippet);
  get diagnostics n = row_count; r := r || jsonb_build_object('gists', n);

  -- Derived, so every run re-decides and an improved rule takes effect.
  update mail_log set reply_kind = null
   where direction = 'in' and investor_id is not null
     and reply_kind in ('other', 'invite');

  -- Calendar traffic first. An accepted invite is not somebody waiting on a
  -- reply, and counting it as one was inflating "who is waiting on us" with
  -- Google Meet boilerplate.
  update mail_log set reply_kind = 'invite'
   where direction = 'in' and investor_id is not null and reply_kind is null
     and (coalesce(subject,'') ~* '^\s*(accepted|declined|tentative|invitation|updated invitation|cancelled event|canceled event)\s*:'
       or coalesce(reply_gist,'') ~* '(join with google meet|invitation from google calendar|view your event at|this event has been (cancell?ed|updated)|has (accepted|declined) this invitation|event name\s+\d+\s+minute)');
  get diagnostics n = row_count; r := r || jsonb_build_object('invite', n);

  update mail_log set reply_kind = 'pass'
   where direction = 'in' and investor_id is not null and reply_kind is null
     and coalesce(reply_gist,'') <> ''
     and reply_gist ~* '(not a fit|not the right fit|do(es)? ?n.?t fit|doesn.?t fit|we.{0,6}ll pass|we pass\M|passing on|take a pass|not interested|unable to (proceed|participate|invest)|not able to (participate|proceed)|cannot participate|unfortunately we|not for us|outside (our|the) (scope|mandate|thesis|focus)|do(es)? ?n.?t (look at|invest in)|not our (sector|space|thesis|focus)|too early for us|too late for us|we (are )?declin|regret (that|to)|will not be (able|proceeding)|decided (not to|to pass))';
  get diagnostics n = row_count; r := r || jsonb_build_object('pass', n);

  update mail_log set reply_kind = 'interested'
   where direction = 'in' and investor_id is not null and reply_kind is null
     and coalesce(reply_gist,'') <> ''
     and reply_gist ~* '(interested|keen to|happy to (connect|chat|meet|discuss|review)|glad to (reconnect|connect)|let us (connect|discuss)|let.s (connect|discuss|schedule|set up)|please share|share the (mis|deck|deta|data|financ)|data ?room|send (us |me )?the deck|set up a call|schedule a call|book a (call|slot)|would love to|can we (set up|schedule)|connect us to)';
  get diagnostics n = row_count; r := r || jsonb_build_object('interested', n);

  update mail_log set reply_kind = 'other'
   where direction = 'in' and investor_id is not null and reply_kind is null
     and coalesce(reply_gist,'') <> '';
  get diagnostics n = row_count; r := r || jsonb_build_object('other', n);
  return r;
end $$;


ALTER FUNCTION public.digest_replies() OWNER TO postgres;

--
-- Name: grant_portal_access_from_pipeline(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.grant_portal_access_from_pipeline() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  r       record;
  granted integer := 0;
  added   integer;
begin
  for r in
    select distinct on (x.investor_id) x.*
      from (
        select e.investor_id, e.startup_id, e.deal_id, e.via, 1 as pri
          from portal_engagements e
         where e.investor_id is not null and e.startup_id is not null
        union all
        -- A meeting fixed without a categorised reply (CAL-SYNC row).
        select m.investor_id, m.startup_id, null, 'meeting', 2
          from meetings m
         where m.investor_id is not null
           and m.startup_id is not null
           and coalesce(m.notes, '') !~* 'cancel'
      ) x
      join investors i on i.id = x.investor_id
     where coalesce(i.do_not_contact, false) = false
       and coalesce(i.status::text, '') <> 'do_not_contact'
     order by x.investor_id, x.pri
  loop
    insert into investor_portal_access (investor_id, granted_via, deal_id, startup_id, granted_by)
    values (r.investor_id, r.via, r.deal_id, r.startup_id, 'system')
    on conflict (investor_id) do nothing;
    get diagnostics added = row_count;

    if added > 0 then
      granted := granted + 1;
      insert into portal_activity (portal, actor_label, action, investor_id, startup_id, meta)
      values ('system', 'system', 'access_granted', r.investor_id, r.startup_id,
              jsonb_build_object('via', r.via, 'deal_id', r.deal_id));
    end if;
  end loop;

  -- Interest for EVERY engaged or met pair, not just the one that opened access,
  -- so an investor who met three founders can open and chat with all three.
  insert into investor_interest (investor_id, startup_id, source)
  select distinct x.investor_id, x.startup_id, 'email_reply'
    from (
      select e.investor_id, e.startup_id
        from portal_engagements e
       where e.investor_id is not null and e.startup_id is not null
      union
      select m.investor_id, m.startup_id
        from meetings m
       where m.investor_id is not null
         and m.startup_id is not null
         and coalesce(m.notes, '') !~* 'cancel'
    ) x
    join investors i on i.id = x.investor_id
   where coalesce(i.do_not_contact, false) = false
     and coalesce(i.status::text, '') <> 'do_not_contact'
     -- This runs every 5 minutes: never undo an investor's own choice in the portal.
     and not exists (
       select 1 from portal_activity pa
        where pa.investor_id = x.investor_id
          and pa.startup_id  = x.startup_id
          and pa.action in ('interest_removed', 'deal_passed'))
  on conflict (investor_id, startup_id) do nothing;

  return granted;
end;
$$;


ALTER FUNCTION public.grant_portal_access_from_pipeline() OWNER TO postgres;

--
-- Name: is_admin(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.app_users
    where id = auth.uid()
      and role in ('owner','ops','deals_desk','angel_desk')
  );
$$;


ALTER FUNCTION public.is_admin() OWNER TO postgres;

--
-- Name: is_staff(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_staff() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select current_app_role() in ('owner','ops','deals_desk','angel_desk')
$$;


ALTER FUNCTION public.is_staff() OWNER TO postgres;

--
-- Name: link_meeting_conclusions(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.link_meeting_conclusions() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  by_id   integer;
  by_name integer;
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

  return by_id + by_name;
end;
$$;


ALTER FUNCTION public.link_meeting_conclusions() OWNER TO postgres;

--
-- Name: portal_norm(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.portal_norm(t text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$ select regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]', '', 'g') $$;


ALTER FUNCTION public.portal_norm(t text) OWNER TO postgres;

--
-- Name: prune_ai_raw_output(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.prune_ai_raw_output() RETURNS void
    LANGUAGE sql
    AS $$
  update ai_log set raw_output = null
  where raw_output is not null and ran_at < now() - interval '90 days'
$$;


ALTER FUNCTION public.prune_ai_raw_output() OWNER TO postgres;

--
-- Name: resolve_mail(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.resolve_mail() RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare r jsonb := '{}'::jsonb; n int; batch_n int; total_dir int := 0;
begin
    -- 1. Direction in bounded batches to avoid statement timeout.
    LOOP
      update mail_log set direction = case when from_email ilike '%@sidanaventures.com' then 'out' else 'in' end
       where gmail_id in (select gmail_id from mail_log where direction is null limit 500);
      get diagnostics batch_n = row_count;
      total_dir := total_dir + batch_n;
      EXIT WHEN batch_n = 0;
    END LOOP;
    r := r || jsonb_build_object('direction_set', total_dir);

    -- 2. Investor by exact address, either side of the conversation.
    with cand as (
      select m.gmail_id, ie.investor_id,
             row_number() over (partition by m.gmail_id order by ie.investor_id) rn
        from mail_log m
        join v_investor_email ie
          on (m.direction = 'in'  and m.from_email = ie.email)
          or (m.direction = 'out' and position(ie.email in
                coalesce(m.to_emails,'') || ',' || coalesce(m.cc_emails,'')) > 0)
       where m.investor_id is null
    )
    update mail_log m set investor_id = c.investor_id
      from cand c where c.rn = 1 and m.gmail_id = c.gmail_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('investor_by_email', n);

    -- 3. Investor by domain, for a partner whose own address we never had.
    with cand as (
      select m.gmail_id, d.investor_id,
             row_number() over (partition by m.gmail_id order by d.investor_id) rn
        from mail_log m
        join v_investor_domain d
          on (m.direction = 'in'  and split_part(m.from_email, '@', 2) = d.domain)
          or (m.direction = 'out' and position('@' || d.domain in
                coalesce(m.to_emails,'') || ',' || coalesce(m.cc_emails,'')) > 0)
       where m.investor_id is null
    )
    update mail_log m set investor_id = c.investor_id
      from cand c where c.rn = 1 and m.gmail_id = c.gmail_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('investor_by_domain', n);

    -- 4. Startup from the subject. Longest name wins.
    with norm as (
      select gmail_id, regexp_replace(lower(coalesce(subject,'')), '[^a-z0-9]', '', 'g') as s
        from mail_log where startup_id is null and subject is not null
    ),
    allc as (
      select n.gmail_id, k.id as startup_id, k.klen as w
        from norm n join v_startup_key k on position(k.k in n.s) > 0
      union all
      select n.gmail_id, a.startup_id, length(a.alias) as w
        from norm n join name_alias a on position(a.alias in n.s) > 0
    ),
    cand as (
      select gmail_id, startup_id,
             row_number() over (partition by gmail_id order by w desc, startup_id) rn
        from allc
    )
    update mail_log m set startup_id = c.startup_id
      from cand c where c.rn = 1 and m.gmail_id = c.gmail_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('startup_from_subject', n);

    -- 5. Outbound mail carrying a deal becomes a share.
    with src as (
      select m.gmail_id, m.thread_id, m.startup_id, m.investor_id, m.sent_at,
             m.subject, m.to_emails, m.from_email,
             row_number() over (partition by coalesce(m.thread_id, m.gmail_id), m.investor_id
                                order by m.sent_at) - 1 as fu
        from mail_log m
       where m.direction = 'out' and m.investor_id is not null
         and m.startup_id is not null and m.sent_at is not null
    )
    insert into shares (startup_id, investor_id, sent_at, mailbox, is_followup,
                        followup_no, subject, gmail_id, thread_id, to_email, source)
    select s.startup_id, s.investor_id, s.sent_at,
           case split_part(s.from_email, '@', 1)
             when 'dealflow' then 'Chaman' when 'investors' then 'Aditya'
             when 'akansha' then 'Akansha' when 'shradhaa' then 'Shradha'
             when 'admin' then 'Admin' when 'ceooffice' then 'CEO office'
             else s.from_email end,
           s.fu > 0, nullif(s.fu, 0)::int,
           s.subject, s.gmail_id, s.thread_id, s.to_emails, 'gmail'
      from src s
      on conflict (gmail_id, investor_id) where gmail_id is not null do nothing;
    get diagnostics n = row_count; r := r || jsonb_build_object('shares_inserted', n);

    -- 6. Stamp replies on the last preceding share.
    with pick as (
      select distinct on (ml.gmail_id) ml.gmail_id, ml.sent_at, s.id as share_id
        from mail_log ml
        join shares s on s.investor_id = ml.investor_id
                     and s.startup_id  = ml.startup_id
                     and s.superseded_by is null
                     and s.sent_at <= ml.sent_at
       where ml.direction = 'in' and ml.investor_id is not null
         and ml.startup_id is not null
       order by ml.gmail_id, s.sent_at desc
    ),
    f as (select share_id, min(sent_at) as at from pick group by share_id)
    update shares t set replied_at = least(coalesce(t.replied_at, f.at), f.at)
      from f where t.id = f.share_id and (t.replied_at is null or t.replied_at > f.at);
    get diagnostics n = row_count; r := r || jsonb_build_object('replies_stamped', n);

    return r;
end
$$;


ALTER FUNCTION public.resolve_mail() OWNER TO postgres;

--
-- Name: resolve_meetings(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.resolve_meetings() RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare r jsonb := '{}'::jsonb; n int;
begin
  with ev as (
    select e.ical_uid, e.summary, e.start_at, e.status, e.meet_link, e.attendees,
           regexp_replace(lower(coalesce(e.summary,'')), '[^a-z0-9]', '', 'g') as nk
      from cal_events e
     where e.start_at is not null and coalesce(e.summary,'') <> ''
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
end $$;


ALTER FUNCTION public.resolve_meetings() OWNER TO postgres;

--
-- Name: tidy_label(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.tidy_label(s text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select nullif(btrim(regexp_replace(coalesce(s, ''), '\s+', ' ', 'g')), '')
$$;


ALTER FUNCTION public.tidy_label(s text) OWNER TO postgres;

--
-- Name: touch_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ begin new.updated_at = now(); return new; end $$;


ALTER FUNCTION public.touch_updated_at() OWNER TO postgres;

--
-- Name: weekly_reports_touch_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.weekly_reports_touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


ALTER FUNCTION public.weekly_reports_touch_updated_at() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ai_log; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.ai_log (
    id bigint NOT NULL,
    run_id bigint,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    workflow text NOT NULL,
    action public.ai_action NOT NULL,
    entity_type text,
    entity_id bigint,
    entity_name text,
    decision text,
    reasoning text,
    model text,
    input_tokens integer,
    output_tokens integer,
    cost_usd numeric(10,6),
    ok boolean DEFAULT true NOT NULL,
    error_msg text,
    raw_output jsonb
);


ALTER TABLE public.ai_log OWNER TO postgres;

--
-- Name: COLUMN ai_log.reasoning; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public.ai_log.reasoning IS 'Why the AI decided this. The skipped rows are the valuable ones — a startup silently getting nothing every night shows up here and nowhere else.';


--
-- Name: ai_log_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.ai_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.ai_log_id_seq OWNER TO postgres;

--
-- Name: ai_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.ai_log_id_seq OWNED BY public.ai_log.id;


--
-- Name: ai_runs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.ai_runs (
    id bigint NOT NULL,
    workflow text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    items_processed integer DEFAULT 0 NOT NULL,
    items_ok integer DEFAULT 0 NOT NULL,
    items_skipped integer DEFAULT 0 NOT NULL,
    items_error integer DEFAULT 0 NOT NULL,
    total_cost_usd numeric(10,4) DEFAULT 0 NOT NULL,
    n8n_execution_id text
);


ALTER TABLE public.ai_runs OWNER TO postgres;

--
-- Name: ai_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.ai_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.ai_runs_id_seq OWNER TO postgres;

--
-- Name: ai_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.ai_runs_id_seq OWNED BY public.ai_runs.id;


--
-- Name: announcement_dismissals; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.announcement_dismissals (
    announcement_id bigint NOT NULL,
    user_id uuid NOT NULL,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.announcement_dismissals OWNER TO postgres;

--
-- Name: announcements; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.announcements (
    id bigint NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    kind text DEFAULT 'update'::text NOT NULL,
    audience text DEFAULT 'all'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    publish_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    created_by uuid,
    created_by_email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT announcements_audience_check CHECK ((audience = ANY (ARRAY['all'::text, 'founders'::text, 'team'::text]))),
    CONSTRAINT announcements_kind_check CHECK ((kind = ANY (ARRAY['update'::text, 'change'::text, 'maintenance'::text, 'info'::text])))
);


ALTER TABLE public.announcements OWNER TO postgres;

--
-- Name: announcements_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.announcements ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.announcements_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: app_users; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.app_users (
    id uuid NOT NULL,
    email text NOT NULL,
    full_name text NOT NULL,
    role public.user_role DEFAULT 'ops'::public.user_role NOT NULL,
    startup_id bigint,
    investor_id bigint,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.app_users OWNER TO postgres;

--
-- Name: TABLE app_users; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public.app_users IS 'One row per login. Created by an owner after inviting the person in Supabase Auth. No public signup.';


--
-- Name: cal_events; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.cal_events (
    ical_uid text NOT NULL,
    event_id text,
    summary text,
    start_at timestamp with time zone,
    status text,
    meet_link text,
    attendees text,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.cal_events OWNER TO postgres;

--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.chat_messages (
    id bigint NOT NULL,
    thread_id bigint NOT NULL,
    sender_role text NOT NULL,
    sender_user_id uuid,
    body text DEFAULT ''::text NOT NULL,
    meeting_at timestamp with time zone,
    meet_link text,
    attachment_path text,
    attachment_name text,
    attachment_type text,
    attachment_size integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chat_messages_attachment_size_check CHECK (((attachment_size IS NULL) OR ((attachment_size >= 1) AND (attachment_size <= 3145728)))),
    CONSTRAINT chat_messages_body_check CHECK ((char_length(body) <= 4000)),
    CONSTRAINT chat_messages_check CHECK (((sender_role = 'system'::text) OR (sender_user_id IS NOT NULL))),
    CONSTRAINT chat_messages_check1 CHECK (((char_length(body) > 0) OR (attachment_path IS NOT NULL))),
    CONSTRAINT chat_messages_sender_role_check CHECK ((sender_role = ANY (ARRAY['investor'::text, 'founder'::text, 'system'::text])))
);


ALTER TABLE public.chat_messages OWNER TO postgres;

--
-- Name: chat_messages_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.chat_messages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.chat_messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: chat_threads; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.chat_threads (
    id bigint NOT NULL,
    investor_id bigint NOT NULL,
    startup_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_message_at timestamp with time zone,
    investor_last_read_at timestamp with time zone,
    founder_last_read_at timestamp with time zone
);


ALTER TABLE public.chat_threads OWNER TO postgres;

--
-- Name: chat_threads_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.chat_threads ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.chat_threads_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: contact_sync_runs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.contact_sync_runs (
    id bigint NOT NULL,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    trigger text,
    rows_read integer DEFAULT 0 NOT NULL,
    matched_startups integer DEFAULT 0 NOT NULL,
    emails integer DEFAULT 0 NOT NULL,
    unmatched jsonb DEFAULT '[]'::jsonb NOT NULL
);


ALTER TABLE public.contact_sync_runs OWNER TO postgres;

--
-- Name: contact_sync_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.contact_sync_runs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.contact_sync_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: docs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.docs (
    id bigint NOT NULL,
    startup_id bigint NOT NULL,
    investor_id bigint,
    doc_type text NOT NULL,
    requested_at timestamp with time zone,
    received_at timestamp with time zone,
    classification public.doc_class,
    classify_note text,
    chaser_count integer DEFAULT 0 NOT NULL,
    last_chased_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.docs OWNER TO postgres;

--
-- Name: docs_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.docs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.docs_id_seq OWNER TO postgres;

--
-- Name: docs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.docs_id_seq OWNED BY public.docs.id;


--
-- Name: email_broadcast_recipients; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.email_broadcast_recipients (
    id bigint NOT NULL,
    broadcast_id bigint NOT NULL,
    startup_id bigint,
    startup_name text,
    emails text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    error text,
    gmail_id text,
    sent_at timestamp with time zone,
    CONSTRAINT email_broadcast_recipients_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])))
);


ALTER TABLE public.email_broadcast_recipients OWNER TO postgres;

--
-- Name: email_broadcast_recipients_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.email_broadcast_recipients ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.email_broadcast_recipients_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: email_broadcasts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.email_broadcasts (
    id bigint NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    audience text NOT NULL,
    recipient_count integer DEFAULT 0 NOT NULL,
    sent_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    sent_by uuid,
    sent_by_email text,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT email_broadcasts_audience_check CHECK ((audience = ANY (ARRAY['all'::text, 'selected'::text, 'custom'::text, 'test'::text]))),
    CONSTRAINT email_broadcasts_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sending'::text, 'sent'::text, 'partial'::text, 'failed'::text])))
);


ALTER TABLE public.email_broadcasts OWNER TO postgres;

--
-- Name: email_broadcasts_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.email_broadcasts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.email_broadcasts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: funding_rounds; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.funding_rounds (
    id bigint NOT NULL,
    startup_id bigint,
    closed_on date,
    amount numeric(12,3),
    currency text,
    as_written text,
    instrument text,
    round_name text,
    lead_investor_id bigint,
    lead_investor_name text,
    notes text,
    source text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT funding_rounds_currency_check CHECK (((currency IS NULL) OR (currency = ANY (ARRAY['INR'::text, 'USD'::text]))))
);


ALTER TABLE public.funding_rounds OWNER TO postgres;

--
-- Name: funding_rounds_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.funding_rounds_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.funding_rounds_id_seq OWNER TO postgres;

--
-- Name: funding_rounds_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.funding_rounds_id_seq OWNED BY public.funding_rounds.id;


--
-- Name: investor_deal_triggers; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investor_deal_triggers (
    id bigint NOT NULL,
    investor_id bigint NOT NULL,
    startup_id bigint NOT NULL,
    metric text NOT NULL,
    threshold numeric NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    fired_at timestamp with time zone,
    fired_value numeric,
    cancelled_at timestamp with time zone,
    CONSTRAINT investor_deal_triggers_metric_check CHECK ((metric = ANY (ARRAY['mrr_l'::text, 'arr_cr'::text, 'growth_pct'::text]))),
    CONSTRAINT investor_deal_triggers_threshold_check CHECK ((threshold > (0)::numeric))
);


ALTER TABLE public.investor_deal_triggers OWNER TO postgres;

--
-- Name: investor_deal_triggers_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_deal_triggers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.investor_deal_triggers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: investor_interest; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investor_interest (
    id bigint NOT NULL,
    investor_id bigint NOT NULL,
    startup_id bigint NOT NULL,
    source text DEFAULT 'portal'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT investor_interest_source_check CHECK ((source = ANY (ARRAY['email_reply'::text, 'portal'::text, 'admin'::text])))
);


ALTER TABLE public.investor_interest OWNER TO postgres;

--
-- Name: investor_interest_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_interest ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.investor_interest_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: investor_notifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investor_notifications (
    id bigint NOT NULL,
    investor_id bigint NOT NULL,
    startup_id bigint,
    kind text DEFAULT 'trigger_met'::text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone,
    emailed_at timestamp with time zone
);


ALTER TABLE public.investor_notifications OWNER TO postgres;

--
-- Name: investor_notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_notifications ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.investor_notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: investor_passes; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investor_passes (
    id bigint NOT NULL,
    investor_id bigint NOT NULL,
    startup_id bigint NOT NULL,
    reason_category text NOT NULL,
    reason_text text,
    thesis_changes jsonb DEFAULT '{}'::jsonb NOT NULL,
    passed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT investor_passes_reason_category_check CHECK ((reason_category = ANY (ARRAY['sector'::text, 'stage'::text, 'cheque'::text, 'traction'::text, 'valuation'::text, 'team'::text, 'market'::text, 'conflict'::text, 'other'::text]))),
    CONSTRAINT investor_passes_reason_text_check CHECK (((reason_text IS NULL) OR (char_length(reason_text) <= 1000)))
);


ALTER TABLE public.investor_passes OWNER TO postgres;

--
-- Name: investor_passes_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_passes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.investor_passes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: investor_portal_access; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investor_portal_access (
    investor_id bigint NOT NULL,
    granted_via text NOT NULL,
    deal_id text,
    startup_id bigint,
    invite_status text DEFAULT 'pending'::text NOT NULL,
    invite_sent_at timestamp with time zone,
    login_emails text[] DEFAULT '{}'::text[] NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    granted_by text,
    first_signin_at timestamp with time zone,
    revoked_at timestamp with time zone,
    revoked_by text,
    CONSTRAINT investor_portal_access_granted_via_check CHECK ((granted_via = ANY (ARRAY['documents'::text, 'meeting'::text, 'reply'::text, 'admin'::text, 'backfill'::text]))),
    CONSTRAINT investor_portal_access_invite_status_check CHECK ((invite_status = ANY (ARRAY['pending'::text, 'sent'::text])))
);


ALTER TABLE public.investor_portal_access OWNER TO postgres;

--
-- Name: investor_thesis; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investor_thesis (
    investor_id bigint NOT NULL,
    sectors text[] DEFAULT '{}'::text[] NOT NULL,
    stages text[] DEFAULT '{}'::text[] NOT NULL,
    cheque_min_cr numeric,
    cheque_max_cr numeric,
    excluded_sectors text[] DEFAULT '{}'::text[] NOT NULL,
    excluded_stages text[] DEFAULT '{}'::text[] NOT NULL,
    min_revenue_inr_l numeric,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT investor_thesis_cheque_max_cr_check CHECK (((cheque_max_cr IS NULL) OR (cheque_max_cr >= (0)::numeric))),
    CONSTRAINT investor_thesis_cheque_min_cr_check CHECK (((cheque_min_cr IS NULL) OR (cheque_min_cr >= (0)::numeric))),
    CONSTRAINT investor_thesis_cheque_range CHECK (((cheque_min_cr IS NULL) OR (cheque_max_cr IS NULL) OR (cheque_min_cr <= cheque_max_cr))),
    CONSTRAINT investor_thesis_min_revenue_inr_l_check CHECK (((min_revenue_inr_l IS NULL) OR (min_revenue_inr_l >= (0)::numeric)))
);


ALTER TABLE public.investor_thesis OWNER TO postgres;

--
-- Name: investors; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.investors (
    id bigint NOT NULL,
    name text NOT NULL,
    contact_person text,
    email text,
    cc_email text,
    linkedin_url text,
    type public.investor_type DEFAULT 'other'::public.investor_type NOT NULL,
    status public.investor_status DEFAULT 'pending'::public.investor_status NOT NULL,
    sectors text[],
    stage_pref text[],
    cheque_min_cr numeric(10,2),
    cheque_max_cr numeric(10,2),
    cheque_as_written text,
    geography text,
    do_not_contact boolean DEFAULT false NOT NULL,
    suppressed boolean DEFAULT false NOT NULL,
    suppressed_reason text,
    last_contacted_on date,
    contacted_by text,
    thesis_call_on date,
    source text,
    added_month date,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    cheque_max_cr_stated numeric(10,2),
    lead_max_cr numeric(10,2),
    round_max_cr numeric(10,2),
    arr_min_cr numeric(10,2),
    arr_min_strict boolean,
    revenue_required boolean,
    sector_mode text,
    sectors_excluded text[],
    models_in text[],
    models_excluded text[],
    stage_min text,
    stage_max text,
    other_requirements text,
    women_only boolean,
    confirmed text
);


ALTER TABLE public.investors OWNER TO postgres;

--
-- Name: investors_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.investors_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.investors_id_seq OWNER TO postgres;

--
-- Name: investors_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.investors_id_seq OWNED BY public.investors.id;


--
-- Name: investors_usable; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.investors_usable AS
 SELECT id,
    name,
    contact_person,
    email,
    cc_email,
    linkedin_url,
    type,
    status,
    sectors,
    stage_pref,
    cheque_min_cr,
    cheque_max_cr,
    cheque_as_written,
    geography,
    do_not_contact,
    suppressed,
    suppressed_reason,
    last_contacted_on,
    contacted_by,
    thesis_call_on,
    source,
    added_month,
    notes,
    created_at,
    updated_at
   FROM public.investors
  WHERE ((NOT do_not_contact) AND (NOT suppressed) AND (sectors IS NOT NULL) AND (array_length(sectors, 1) > 0) AND (stage_pref IS NOT NULL) AND (array_length(stage_pref, 1) > 0) AND (cheque_min_cr IS NOT NULL) AND (cheque_max_cr IS NOT NULL));


ALTER VIEW public.investors_usable OWNER TO postgres;

--
-- Name: mail_log; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.mail_log (
    gmail_id text NOT NULL,
    thread_id text,
    mailbox text,
    from_email text,
    to_emails text,
    cc_emails text,
    subject text,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    direction text,
    investor_id bigint,
    startup_id bigint,
    snippet text,
    reply_kind text,
    reply_gist text
);


ALTER TABLE public.mail_log OWNER TO postgres;

--
-- Name: matches; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.matches (
    id bigint NOT NULL,
    startup_id bigint NOT NULL,
    investor_id bigint NOT NULL,
    type public.match_type NOT NULL,
    state public.match_state DEFAULT 'queued'::public.match_state NOT NULL,
    score numeric(6,2),
    stage_fit boolean,
    cheque_fit boolean,
    priority integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.matches OWNER TO postgres;

--
-- Name: matches_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.matches_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.matches_id_seq OWNER TO postgres;

--
-- Name: matches_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.matches_id_seq OWNED BY public.matches.id;


--
-- Name: meeting_conclusions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.meeting_conclusions (
    ff_id text NOT NULL,
    meeting_id bigint,
    meeting_date timestamp with time zone,
    title text,
    attendees text,
    startup_guess text,
    investor_guess text,
    overview text,
    action_items text,
    ff_url text,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    linked_by text,
    CONSTRAINT meeting_conclusions_linked_by_check CHECK ((linked_by = ANY (ARRAY['auto'::text, 'admin'::text])))
);


ALTER TABLE public.meeting_conclusions OWNER TO postgres;

--
-- Name: meetings; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.meetings (
    id bigint NOT NULL,
    startup_id bigint,
    investor_id bigint,
    scheduled_at timestamp with time zone NOT NULL,
    held boolean,
    is_second boolean DEFAULT false NOT NULL,
    source public.channel DEFAULT 'email'::public.channel NOT NULL,
    from_matcher boolean,
    fireflies_id text,
    meet_link text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    startup_name text,
    investor_name text,
    in_book boolean,
    ical_uid text,
    superseded_by text
);


ALTER TABLE public.meetings OWNER TO postgres;

--
-- Name: meetings_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.meetings_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.meetings_id_seq OWNER TO postgres;

--
-- Name: meetings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.meetings_id_seq OWNED BY public.meetings.id;


--
-- Name: name_alias; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.name_alias (
    alias text NOT NULL,
    startup_id bigint
);


ALTER TABLE public.name_alias OWNER TO postgres;

--
-- Name: outreach; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.outreach (
    id bigint NOT NULL,
    investor_id bigint,
    target_name text,
    target_email text,
    target_firm text,
    channel public.channel NOT NULL,
    sent_at timestamp with time zone NOT NULL,
    mailbox text,
    accepted_at timestamp with time zone,
    replied_at timestamp with time zone,
    bounced boolean DEFAULT false NOT NULL,
    became_investor_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.outreach OWNER TO postgres;

--
-- Name: outreach_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.outreach_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.outreach_id_seq OWNER TO postgres;

--
-- Name: outreach_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.outreach_id_seq OWNED BY public.outreach.id;


--
-- Name: pipeline_deals; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.pipeline_deals (
    deal_id text NOT NULL,
    row_no integer NOT NULL,
    startup text,
    owner text,
    investor text,
    investor_domains text[] DEFAULT '{}'::text[] NOT NULL,
    match_type text,
    deal_shared text,
    date_shared text,
    channel text,
    thread_id text,
    fu1_date text,
    fu2_date text,
    fu3_date text,
    last_contact text,
    next_action text,
    investor_response text,
    pass_reason text,
    meeting_scheduled text,
    meeting_date text,
    meetings_held text,
    meeting_outcome text,
    deal_status text,
    pause text,
    current_stage text,
    synced_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.pipeline_deals OWNER TO postgres;

--
-- Name: pipeline_sync_runs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.pipeline_sync_runs (
    id bigint NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone DEFAULT now() NOT NULL,
    rows_read integer NOT NULL,
    rows_written integer NOT NULL,
    rows_removed integer DEFAULT 0 NOT NULL,
    ok boolean NOT NULL,
    error text
);


ALTER TABLE public.pipeline_sync_runs OWNER TO postgres;

--
-- Name: pipeline_sync_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.pipeline_sync_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.pipeline_sync_runs_id_seq OWNER TO postgres;

--
-- Name: pipeline_sync_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.pipeline_sync_runs_id_seq OWNED BY public.pipeline_sync_runs.id;


--
-- Name: portal_activity; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.portal_activity (
    id bigint NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    actor_user_id uuid,
    actor_label text,
    portal text NOT NULL,
    action text NOT NULL,
    investor_id bigint,
    startup_id bigint,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT portal_activity_portal_check CHECK ((portal = ANY (ARRAY['investor'::text, 'founder'::text, 'admin'::text, 'system'::text])))
);


ALTER TABLE public.portal_activity OWNER TO postgres;

--
-- Name: portal_activity_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.portal_activity ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.portal_activity_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: startups; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startups (
    id bigint NOT NULL,
    name text NOT NULL,
    sector text,
    subsector text,
    stage text,
    bucket public.bucket DEFAULT 'UNASSIGNED'::public.bucket NOT NULL,
    owner_name text,
    status public.startup_status DEFAULT 'live'::public.startup_status NOT NULL,
    ask_current_cr numeric(10,2),
    ask_reset_cr numeric(10,2),
    reset_written_at timestamp with time zone,
    revenue_note text,
    revenue_inr_l numeric(12,2),
    burn_inr_l numeric(10,2),
    runway_months numeric(5,1),
    score integer,
    scored_at timestamp with time zone,
    rule_tier text,
    mandate_signed_on date,
    mandate_closed_on date,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ask_currency text,
    ask_amount numeric(12,3),
    ask_as_written text,
    ask_source text,
    ask_updated_on date,
    allocation_left_amount numeric(12,3),
    allocation_left_as_written text,
    allocation_source text,
    allocation_updated_on date,
    CONSTRAINT startups_ask_currency_chk CHECK (((ask_currency IS NULL) OR (ask_currency = ANY (ARRAY['INR'::text, 'USD'::text])))),
    CONSTRAINT startups_score_check CHECK (((score >= 0) AND (score <= 100)))
);


ALTER TABLE public.startups OWNER TO postgres;

--
-- Name: portal_engagements; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.portal_engagements AS
 WITH engaged AS (
         SELECT pd.deal_id,
            pd.thread_id,
            pd.startup AS startup_name,
            pd.investor AS investor_name,
                CASE
                    WHEN (pd.investor_response ~~* 'documents requested%'::text) THEN 'documents'::text
                    ELSE 'meeting'::text
                END AS via
           FROM public.pipeline_deals pd
          WHERE ((pd.investor_response ~~* 'documents requested%'::text) OR (pd.investor_response ~~* 'positive%meeting%'::text))
        )
 SELECT e.deal_id,
    e.thread_id,
    e.startup_name,
    e.investor_name,
    e.via,
    COALESCE(ml.investor_id, inv.id) AS investor_id,
    COALESCE(ml.startup_id, st.id) AS startup_id
   FROM (((engaged e
     LEFT JOIN LATERAL ( SELECT m.investor_id,
            m.startup_id
           FROM public.mail_log m
          WHERE ((e.thread_id IS NOT NULL) AND (m.thread_id = e.thread_id) AND (m.investor_id IS NOT NULL) AND (m.startup_id IS NOT NULL))
          ORDER BY m.sent_at DESC NULLS LAST
         LIMIT 1) ml ON (true))
     LEFT JOIN LATERAL ( SELECT min(i.id) AS id
           FROM public.investors i
          WHERE ((public.portal_norm(i.name) = public.portal_norm(e.investor_name)) AND (public.portal_norm(e.investor_name) <> ''::text))
         HAVING (count(*) = 1)) inv ON (true))
     LEFT JOIN LATERAL ( SELECT min(s.id) AS id
           FROM public.startups s
          WHERE ((public.portal_norm(s.name) = public.portal_norm(e.startup_name)) AND (public.portal_norm(e.startup_name) <> ''::text))
         HAVING (count(*) = 1)) st ON (true));


ALTER VIEW public.portal_engagements OWNER TO postgres;

--
-- Name: portal_engaged_unresolved; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.portal_engaged_unresolved AS
 SELECT deal_id,
    thread_id,
    startup_name,
    investor_name,
    via,
    investor_id,
    startup_id
   FROM public.portal_engagements e
  WHERE (((investor_id IS NULL) OR (startup_id IS NULL)) AND (NOT (EXISTS ( SELECT 1
           FROM public.investor_portal_access a
          WHERE (a.investor_id = e.investor_id)))));


ALTER VIEW public.portal_engaged_unresolved OWNER TO postgres;

--
-- Name: portal_meetings; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.portal_meetings (
    id bigint NOT NULL,
    investor_id bigint NOT NULL,
    startup_id bigint NOT NULL,
    scheduled_at timestamp with time zone NOT NULL,
    duration_min integer DEFAULT 30 NOT NULL,
    meet_link text,
    calendar_event_id text,
    ical_uid text,
    status text DEFAULT 'scheduled'::text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT portal_meetings_duration_min_check CHECK (((duration_min >= 15) AND (duration_min <= 180))),
    CONSTRAINT portal_meetings_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'cancelled'::text])))
);


ALTER TABLE public.portal_meetings OWNER TO postgres;

--
-- Name: portal_meetings_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.portal_meetings ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.portal_meetings_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: replies; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.replies (
    id bigint NOT NULL,
    share_id bigint,
    investor_id bigint NOT NULL,
    startup_id bigint,
    received_at timestamp with time zone NOT NULL,
    kind public.reply_kind NOT NULL,
    reason text,
    extracted_stage text[],
    extracted_sectors text[],
    extracted_min_cr numeric(10,2),
    extracted_max_cr numeric(10,2),
    raw_snippet text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.replies OWNER TO postgres;

--
-- Name: replies_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.replies_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.replies_id_seq OWNER TO postgres;

--
-- Name: replies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.replies_id_seq OWNED BY public.replies.id;


--
-- Name: shares; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.shares (
    id bigint NOT NULL,
    startup_id bigint NOT NULL,
    investor_id bigint NOT NULL,
    sent_at timestamp with time zone NOT NULL,
    mailbox text,
    type public.match_type,
    opened_at timestamp with time zone,
    replied_at timestamp with time zone,
    is_followup boolean DEFAULT false NOT NULL,
    followup_no integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    subject text,
    gmail_id text,
    thread_id text,
    to_email text,
    source text,
    superseded_by text
);


ALTER TABLE public.shares OWNER TO postgres;

--
-- Name: shares_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.shares_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.shares_id_seq OWNER TO postgres;

--
-- Name: shares_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.shares_id_seq OWNED BY public.shares.id;


--
-- Name: startup_branding; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_branding (
    startup_id bigint NOT NULL,
    logo_path text,
    logo_content_type text,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.startup_branding OWNER TO postgres;

--
-- Name: startup_contacts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_contacts (
    id bigint NOT NULL,
    startup_id bigint NOT NULL,
    email text NOT NULL,
    founder_name text,
    sheet_name text,
    source text DEFAULT 'founders_info'::text NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.startup_contacts OWNER TO postgres;

--
-- Name: startup_contacts_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_contacts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.startup_contacts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: startup_decks; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_decks (
    startup_id bigint NOT NULL,
    sheet_name text,
    deck_link text NOT NULL,
    resolved_url text,
    drive_file_id text,
    link_kind text DEFAULT 'external'::text NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT startup_decks_link_kind_check CHECK ((link_kind = ANY (ARRAY['google'::text, 'external'::text])))
);


ALTER TABLE public.startup_decks OWNER TO postgres;

--
-- Name: startup_financial_months; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_financial_months (
    startup_id bigint NOT NULL,
    month text NOT NULL,
    revenue_inr_l numeric,
    mrr_inr_l numeric,
    expenses_inr_l numeric,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT startup_financial_months_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text))
);


ALTER TABLE public.startup_financial_months OWNER TO postgres;

--
-- Name: startup_financial_years; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_financial_years (
    startup_id bigint NOT NULL,
    fy_start integer NOT NULL,
    kind text NOT NULL,
    revenue_inr_l numeric NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT startup_financial_years_kind_check CHECK ((kind = ANY (ARRAY['actual'::text, 'projected'::text])))
);


ALTER TABLE public.startup_financial_years OWNER TO postgres;

--
-- Name: startup_match_profile; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_match_profile (
    startup_name text NOT NULL,
    startup_id bigint,
    active boolean DEFAULT true NOT NULL,
    confirmed text,
    sector_codes text[] DEFAULT '{}'::text[] NOT NULL,
    business_model text,
    stage_code text,
    raise_cr numeric,
    arr_cr numeric,
    geography text,
    synced_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.startup_match_profile OWNER TO postgres;

--
-- Name: startup_mis_files; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_mis_files (
    id bigint NOT NULL,
    startup_id bigint NOT NULL,
    file_path text NOT NULL,
    file_name text NOT NULL,
    content_type text NOT NULL,
    size_bytes bigint NOT NULL,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.startup_mis_files OWNER TO postgres;

--
-- Name: startup_mis_files_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.startup_mis_files_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.startup_mis_files_id_seq OWNER TO postgres;

--
-- Name: startup_mis_files_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.startup_mis_files_id_seq OWNED BY public.startup_mis_files.id;


--
-- Name: startup_profile_prefill; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_profile_prefill (
    startup_id bigint NOT NULL,
    answers jsonb DEFAULT '{}'::jsonb NOT NULL,
    source text,
    imported_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.startup_profile_prefill OWNER TO postgres;

--
-- Name: startup_profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.startup_profiles (
    startup_id bigint NOT NULL,
    answers jsonb DEFAULT '{}'::jsonb NOT NULL,
    approved_answers jsonb,
    status text DEFAULT 'draft'::text NOT NULL,
    submitted_at timestamp with time zone,
    reviewed_at timestamp with time zone,
    reviewed_by uuid,
    reviewed_by_email text,
    review_note text,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT startup_profiles_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'changes_requested'::text])))
);


ALTER TABLE public.startup_profiles OWNER TO postgres;

--
-- Name: startups_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.startups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.startups_id_seq OWNER TO postgres;

--
-- Name: startups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.startups_id_seq OWNED BY public.startups.id;


--
-- Name: task_heartbeat; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.task_heartbeat (
    task text NOT NULL,
    last_run_at timestamp with time zone,
    note text,
    updated_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.task_heartbeat OWNER TO postgres;

--
-- Name: v_changes_7d; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_changes_7d AS
 SELECT 'meeting'::text AS kind,
    m.scheduled_at AS at,
    m.startup_id,
    m.investor_id,
    COALESCE(s.name, m.startup_name) AS startup,
    COALESCE(i.name, m.investor_name) AS investor,
        CASE
            WHEN m.is_second THEN 'Second meeting'::text
            ELSE 'Meeting'::text
        END AS detail
   FROM ((public.meetings m
     LEFT JOIN public.startups s ON ((s.id = m.startup_id)))
     LEFT JOIN public.investors i ON ((i.id = m.investor_id)))
  WHERE ((m.superseded_by IS NULL) AND (m.created_at > (now() - '7 days'::interval)))
UNION ALL
 SELECT 'reply'::text AS kind,
    ml.sent_at AS at,
    ml.startup_id,
    ml.investor_id,
    s.name AS startup,
    i.name AS investor,
    COALESCE(ml.reply_gist, ml.subject) AS detail
   FROM ((public.mail_log ml
     LEFT JOIN public.startups s ON ((s.id = ml.startup_id)))
     LEFT JOIN public.investors i ON ((i.id = ml.investor_id)))
  WHERE ((ml.direction = 'in'::text) AND (ml.investor_id IS NOT NULL) AND (ml.sent_at > (now() - '7 days'::interval)))
UNION ALL
 SELECT 'investor_added'::text AS kind,
    i.created_at AS at,
    NULL::bigint AS startup_id,
    i.id AS investor_id,
    NULL::text AS startup,
    i.name AS investor,
    COALESCE(i.contact_person, ''::text) AS detail
   FROM public.investors i
  WHERE (i.created_at > (now() - '7 days'::interval))
UNION ALL
 SELECT 'funding'::text AS kind,
    (f.closed_on)::timestamp with time zone AS at,
    f.startup_id,
    f.lead_investor_id AS investor_id,
    s.name AS startup,
    COALESCE(i.name, f.lead_investor_name) AS investor,
    ('Round closed '::text || COALESCE(f.as_written, ''::text)) AS detail
   FROM ((public.funding_rounds f
     LEFT JOIN public.startups s ON ((s.id = f.startup_id)))
     LEFT JOIN public.investors i ON ((i.id = f.lead_investor_id)))
  WHERE (f.closed_on > (CURRENT_DATE - 7));


ALTER VIEW public.v_changes_7d OWNER TO postgres;

--
-- Name: v_investor_cohorts; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_investor_cohorts AS
 SELECT i.added_month,
    count(DISTINCT i.id) AS investors_added,
    count(DISTINCT i.id) FILTER (WHERE (i.thesis_call_on IS NOT NULL)) AS activated,
    count(DISTINCT sh.id) AS deals_sent,
    count(DISTINCT m.id) AS meetings_given,
    round(((count(DISTINCT m.id))::numeric / (NULLIF(count(DISTINCT i.id), 0))::numeric), 2) AS meetings_per_investor
   FROM ((public.investors i
     LEFT JOIN public.shares sh ON (((sh.investor_id = i.id) AND (sh.superseded_by IS NULL))))
     LEFT JOIN public.meetings m ON (((m.investor_id = i.id) AND (m.superseded_by IS NULL))))
  GROUP BY i.added_month
  ORDER BY i.added_month DESC;


ALTER VIEW public.v_investor_cohorts OWNER TO postgres;

--
-- Name: v_investor_email; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_investor_email AS
 SELECT i.id AS investor_id,
    lower(m.m[1]) AS email,
    split_part(lower(m.m[1]), '@'::text, 2) AS domain
   FROM public.investors i,
    LATERAL regexp_matches(lower(((COALESCE(i.email, ''::text) || ' '::text) || COALESCE(i.cc_email, ''::text))), '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'::text, 'g'::text) m(m);


ALTER VIEW public.v_investor_email OWNER TO postgres;

--
-- Name: v_investor_domain; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_investor_domain AS
 SELECT domain,
    min(investor_id) AS investor_id
   FROM public.v_investor_email
  WHERE (domain <> ALL (ARRAY['gmail.com'::text, 'googlemail.com'::text, 'yahoo.com'::text, 'yahoo.in'::text, 'yahoo.co.in'::text, 'outlook.com'::text, 'hotmail.com'::text, 'icloud.com'::text, 'rediffmail.com'::text, 'proton.me'::text, 'protonmail.com'::text, 'live.com'::text, 'aol.com'::text, 'sidanaventures.com'::text]))
  GROUP BY domain
 HAVING (count(DISTINCT investor_id) = 1);


ALTER VIEW public.v_investor_domain OWNER TO postgres;

--
-- Name: v_investor_key; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_investor_key AS
 SELECT id,
    regexp_replace(lower(name), '[^a-z0-9]'::text, ''::text, 'g'::text) AS k,
    length(regexp_replace(lower(name), '[^a-z0-9]'::text, ''::text, 'g'::text)) AS klen
   FROM public.investors
  WHERE (length(regexp_replace(lower(name), '[^a-z0-9]'::text, ''::text, 'g'::text)) >= 5);


ALTER VIEW public.v_investor_key OWNER TO postgres;

--
-- Name: v_owed_replies; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_owed_replies AS
 WITH t AS (
         SELECT COALESCE(ml.thread_id, ml.gmail_id) AS thread,
            ml.startup_id,
            ml.investor_id,
            max(ml.sent_at) FILTER (WHERE ((ml.direction = 'in'::text) AND (COALESCE(ml.reply_kind, ''::text) <> 'invite'::text))) AS last_in,
            max(ml.sent_at) FILTER (WHERE (ml.direction = 'out'::text)) AS last_out,
            (array_agg(ml.reply_gist ORDER BY ml.sent_at DESC) FILTER (WHERE ((ml.direction = 'in'::text) AND (ml.reply_gist IS NOT NULL) AND (COALESCE(ml.reply_kind, ''::text) <> 'invite'::text))))[1] AS gist,
            (array_agg(ml.subject ORDER BY ml.sent_at DESC))[1] AS subject,
            (array_agg(ml.reply_kind ORDER BY ml.sent_at DESC) FILTER (WHERE ((ml.direction = 'in'::text) AND (ml.reply_kind IS NOT NULL) AND (ml.reply_kind <> 'invite'::text))))[1] AS kind
           FROM public.mail_log ml
          WHERE (ml.investor_id IS NOT NULL)
          GROUP BY COALESCE(ml.thread_id, ml.gmail_id), ml.startup_id, ml.investor_id
        )
 SELECT t.thread,
    t.startup_id,
    t.investor_id,
    s.name AS startup,
    s.bucket,
    s.owner_name,
    i.name AS investor,
    i.status AS investor_status,
    t.last_in,
    t.last_out,
    t.gist,
    t.subject,
    t.kind,
    (CURRENT_DATE - (t.last_in)::date) AS days_waiting
   FROM ((t
     LEFT JOIN public.startups s ON ((s.id = t.startup_id)))
     LEFT JOIN public.investors i ON ((i.id = t.investor_id)))
  WHERE ((t.last_in IS NOT NULL) AND ((t.last_out IS NULL) OR (t.last_in > t.last_out)) AND (t.last_in > (now() - '120 days'::interval)))
  ORDER BY t.last_in DESC;


ALTER VIEW public.v_owed_replies OWNER TO postgres;

--
-- Name: v_recent_replies; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_recent_replies AS
 SELECT r.received_at,
    r.kind,
    r.reason,
    r.raw_snippet,
    s.id AS startup_id,
    s.name AS startup,
    i.id AS investor_id,
    i.name AS investor
   FROM ((public.replies r
     LEFT JOIN public.startups s ON ((s.id = r.startup_id)))
     JOIN public.investors i ON ((i.id = r.investor_id)))
  ORDER BY r.received_at DESC;


ALTER VIEW public.v_recent_replies OWNER TO postgres;

--
-- Name: v_silent_startups; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_silent_startups AS
SELECT
    NULL::bigint AS id,
    NULL::text AS name,
    NULL::public.bucket AS bucket,
    NULL::text AS owner_name,
    NULL::numeric(10,2) AS ask_current_cr,
    NULL::numeric(10,2) AS ask_reset_cr,
    NULL::timestamp with time zone AS last_send,
    NULL::bigint AS meetings_all_time,
    NULL::integer AS days_since_send;


ALTER VIEW public.v_silent_startups OWNER TO postgres;

--
-- Name: v_startup_funnel; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_startup_funnel AS
SELECT
    NULL::bigint AS id,
    NULL::text AS name,
    NULL::public.bucket AS bucket,
    NULL::text AS owner_name,
    NULL::public.startup_status AS status,
    NULL::integer AS score,
    NULL::numeric(10,2) AS ask_current_cr,
    NULL::numeric(10,2) AS ask_reset_cr,
    NULL::bigint AS sent,
    NULL::bigint AS opened,
    NULL::bigint AS replied,
    NULL::bigint AS meetings,
    NULL::bigint AS second_meetings,
    NULL::timestamp with time zone AS last_send,
    NULL::timestamp with time zone AS last_meeting,
    NULL::text AS ask_as_written,
    NULL::text AS ask_currency,
    NULL::numeric(12,3) AS ask_amount,
    NULL::text AS allocation_left_as_written,
    NULL::date AS ask_updated_on,
    NULL::bigint AS sent_new,
    NULL::bigint AS sent_followup,
    NULL::bigint AS investors_reached;


ALTER VIEW public.v_startup_funnel OWNER TO postgres;

--
-- Name: v_startup_board; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_startup_board AS
 SELECT s.id,
    s.name,
    s.bucket,
    s.owner_name,
    s.status,
    s.sector,
    s.stage,
    s.ask_as_written,
    s.allocation_left_as_written,
    s.ask_updated_on,
    f.sent,
    f.sent_new,
    f.sent_followup,
    f.investors_reached,
    f.replied,
    f.meetings,
    f.second_meetings,
    f.last_send,
    f.last_meeting,
    (CURRENT_DATE - (f.last_send)::date) AS days_since_send,
    (CURRENT_DATE - (f.last_meeting)::date) AS days_since_meeting,
    ( SELECT count(*) AS count
           FROM public.v_owed_replies o
          WHERE (o.startup_id = s.id)) AS owed_replies,
    ( SELECT count(*) AS count
           FROM public.funding_rounds fr
          WHERE (fr.startup_id = s.id)) AS rounds_closed,
    (EXISTS ( SELECT 1
           FROM public.meetings m
          WHERE ((m.startup_id = s.id) AND (m.superseded_by IS NULL) AND (m.scheduled_at >= now())))) AS has_upcoming
   FROM (public.startups s
     JOIN public.v_startup_funnel f ON ((f.id = s.id)));


ALTER VIEW public.v_startup_board OWNER TO postgres;

--
-- Name: v_startup_key; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_startup_key AS
 SELECT id,
    regexp_replace(lower(name), '[^a-z0-9]'::text, ''::text, 'g'::text) AS k,
    length(regexp_replace(lower(name), '[^a-z0-9]'::text, ''::text, 'g'::text)) AS klen
   FROM public.startups
  WHERE (length(regexp_replace(lower(name), '[^a-z0-9]'::text, ''::text, 'g'::text)) >= 5);


ALTER VIEW public.v_startup_key OWNER TO postgres;

--
-- Name: v_today; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_today AS
 SELECT ( SELECT count(*) AS count
           FROM public.shares
          WHERE (((shares.sent_at)::date = CURRENT_DATE) AND (shares.superseded_by IS NULL))) AS deals_sent,
    ( SELECT count(*) AS count
           FROM public.meetings
          WHERE ((((meetings.scheduled_at AT TIME ZONE 'Asia/Kolkata'::text))::date = CURRENT_DATE) AND (meetings.superseded_by IS NULL))) AS meetings_today,
    ( SELECT count(*) AS count
           FROM public.meetings
          WHERE (((meetings.created_at)::date = CURRENT_DATE) AND (meetings.superseded_by IS NULL))) AS meetings_booked,
    ( SELECT count(*) AS count
           FROM public.meetings
          WHERE ((((meetings.scheduled_at AT TIME ZONE 'Asia/Kolkata'::text))::date = CURRENT_DATE) AND meetings.is_second AND (meetings.superseded_by IS NULL))) AS second_meetings,
    ( SELECT count(*) AS count
           FROM public.replies
          WHERE ((replies.received_at)::date = CURRENT_DATE)) AS replies_in,
    ( SELECT count(*) AS count
           FROM public.replies
          WHERE (((replies.received_at)::date = CURRENT_DATE) AND (replies.kind = 'interested'::public.reply_kind))) AS replies_interested,
    ( SELECT count(*) AS count
           FROM public.replies
          WHERE (((replies.received_at)::date = CURRENT_DATE) AND (replies.kind = 'pass'::public.reply_kind))) AS replies_pass,
    ( SELECT count(*) AS count
           FROM public.docs
          WHERE ((docs.received_at)::date = CURRENT_DATE)) AS docs_in,
    ( SELECT count(*) AS count
           FROM public.investors
          WHERE ((investors.created_at)::date = CURRENT_DATE)) AS investors_added,
    ( SELECT count(*) AS count
           FROM public.ai_log
          WHERE (((ai_log.ran_at)::date = CURRENT_DATE) AND (NOT ai_log.ok))) AS errors,
    ( SELECT COALESCE(sum(ai_log.cost_usd), (0)::numeric) AS "coalesce"
           FROM public.ai_log
          WHERE ((ai_log.ran_at)::date = CURRENT_DATE)) AS cost_usd_today,
    ( SELECT count(*) AS count
           FROM public.shares
          WHERE (((shares.sent_at)::date = CURRENT_DATE) AND (shares.superseded_by IS NULL) AND (NOT shares.is_followup))) AS deals_new,
    ( SELECT count(*) AS count
           FROM public.shares
          WHERE (((shares.sent_at)::date = CURRENT_DATE) AND (shares.superseded_by IS NULL) AND shares.is_followup)) AS deals_followup,
    ( SELECT count(DISTINCT shares.startup_id) AS count
           FROM public.shares
          WHERE (((shares.sent_at)::date = CURRENT_DATE) AND (shares.superseded_by IS NULL) AND (NOT shares.is_followup))) AS startups_new,
    ( SELECT count(DISTINCT shares.investor_id) AS count
           FROM public.shares
          WHERE (((shares.sent_at)::date = CURRENT_DATE) AND (shares.superseded_by IS NULL) AND (NOT shares.is_followup))) AS investors_new;


ALTER VIEW public.v_today OWNER TO postgres;

--
-- Name: v_upcoming_meetings; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.v_upcoming_meetings AS
 SELECT m.id,
    m.scheduled_at,
    m.is_second,
    m.meet_link,
    m.in_book,
    m.startup_id,
    COALESCE(s.name, m.startup_name) AS startup,
    s.bucket,
    s.owner_name,
    m.investor_id,
    COALESCE(i.name, m.investor_name) AS investor
   FROM ((public.meetings m
     LEFT JOIN public.startups s ON ((s.id = m.startup_id)))
     LEFT JOIN public.investors i ON ((i.id = m.investor_id)))
  WHERE ((m.scheduled_at >= now()) AND (m.superseded_by IS NULL))
  ORDER BY m.scheduled_at;


ALTER VIEW public.v_upcoming_meetings OWNER TO postgres;

--
-- Name: weekly_reports; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.weekly_reports (
    id bigint NOT NULL,
    startup_id bigint,
    startup_key text NOT NULL,
    startup_name text,
    week_start date NOT NULL,
    week_end date,
    owner_name text,
    founder_name text,
    reached integer DEFAULT 0 NOT NULL,
    followups integer DEFAULT 0 NOT NULL,
    passed integer DEFAULT 0 NOT NULL,
    meetings integer DEFAULT 0 NOT NULL,
    feedback_count integer DEFAULT 0 NOT NULL,
    meeting_list jsonb DEFAULT '[]'::jsonb NOT NULL,
    passed_list jsonb DEFAULT '[]'::jsonb NOT NULL,
    feedback_list jsonb DEFAULT '[]'::jsonb NOT NULL,
    subject text,
    report_html text,
    sent_to text,
    source text DEFAULT 'weekly-workflow'::text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.weekly_reports OWNER TO postgres;

--
-- Name: weekly_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.weekly_reports ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.weekly_reports_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ai_log id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ai_log ALTER COLUMN id SET DEFAULT nextval('public.ai_log_id_seq'::regclass);


--
-- Name: ai_runs id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ai_runs ALTER COLUMN id SET DEFAULT nextval('public.ai_runs_id_seq'::regclass);


--
-- Name: docs id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.docs ALTER COLUMN id SET DEFAULT nextval('public.docs_id_seq'::regclass);


--
-- Name: funding_rounds id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.funding_rounds ALTER COLUMN id SET DEFAULT nextval('public.funding_rounds_id_seq'::regclass);


--
-- Name: investors id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investors ALTER COLUMN id SET DEFAULT nextval('public.investors_id_seq'::regclass);


--
-- Name: matches id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.matches ALTER COLUMN id SET DEFAULT nextval('public.matches_id_seq'::regclass);


--
-- Name: meetings id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.meetings ALTER COLUMN id SET DEFAULT nextval('public.meetings_id_seq'::regclass);


--
-- Name: outreach id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.outreach ALTER COLUMN id SET DEFAULT nextval('public.outreach_id_seq'::regclass);


--
-- Name: pipeline_sync_runs id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.pipeline_sync_runs ALTER COLUMN id SET DEFAULT nextval('public.pipeline_sync_runs_id_seq'::regclass);


--
-- Name: replies id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.replies ALTER COLUMN id SET DEFAULT nextval('public.replies_id_seq'::regclass);


--
-- Name: shares id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.shares ALTER COLUMN id SET DEFAULT nextval('public.shares_id_seq'::regclass);


--
-- Name: startup_mis_files id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_mis_files ALTER COLUMN id SET DEFAULT nextval('public.startup_mis_files_id_seq'::regclass);


--
-- Name: startups id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startups ALTER COLUMN id SET DEFAULT nextval('public.startups_id_seq'::regclass);


--
-- Name: ai_log ai_log_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ai_log
    ADD CONSTRAINT ai_log_pkey PRIMARY KEY (id);


--
-- Name: ai_runs ai_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ai_runs
    ADD CONSTRAINT ai_runs_pkey PRIMARY KEY (id);


--
-- Name: announcement_dismissals announcement_dismissals_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.announcement_dismissals
    ADD CONSTRAINT announcement_dismissals_pkey PRIMARY KEY (announcement_id, user_id);


--
-- Name: announcements announcements_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_pkey PRIMARY KEY (id);


--
-- Name: app_users app_users_email_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.app_users
    ADD CONSTRAINT app_users_email_key UNIQUE (email);


--
-- Name: app_users app_users_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.app_users
    ADD CONSTRAINT app_users_pkey PRIMARY KEY (id);


--
-- Name: cal_events cal_events_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cal_events
    ADD CONSTRAINT cal_events_pkey PRIMARY KEY (ical_uid);


--
-- Name: chat_messages chat_messages_attachment_path_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_attachment_path_key UNIQUE (attachment_path);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: chat_threads chat_threads_investor_id_startup_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.chat_threads
    ADD CONSTRAINT chat_threads_investor_id_startup_id_key UNIQUE (investor_id, startup_id);


--
-- Name: chat_threads chat_threads_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.chat_threads
    ADD CONSTRAINT chat_threads_pkey PRIMARY KEY (id);


--
-- Name: contact_sync_runs contact_sync_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.contact_sync_runs
    ADD CONSTRAINT contact_sync_runs_pkey PRIMARY KEY (id);


--
-- Name: docs docs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.docs
    ADD CONSTRAINT docs_pkey PRIMARY KEY (id);


--
-- Name: email_broadcast_recipients email_broadcast_recipients_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.email_broadcast_recipients
    ADD CONSTRAINT email_broadcast_recipients_pkey PRIMARY KEY (id);


--
-- Name: email_broadcasts email_broadcasts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.email_broadcasts
    ADD CONSTRAINT email_broadcasts_pkey PRIMARY KEY (id);


--
-- Name: funding_rounds funding_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.funding_rounds
    ADD CONSTRAINT funding_rounds_pkey PRIMARY KEY (id);


--
-- Name: investor_deal_triggers investor_deal_triggers_investor_id_startup_id_metric_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_deal_triggers
    ADD CONSTRAINT investor_deal_triggers_investor_id_startup_id_metric_key UNIQUE (investor_id, startup_id, metric);


--
-- Name: investor_deal_triggers investor_deal_triggers_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_deal_triggers
    ADD CONSTRAINT investor_deal_triggers_pkey PRIMARY KEY (id);


--
-- Name: investor_interest investor_interest_investor_id_startup_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_interest
    ADD CONSTRAINT investor_interest_investor_id_startup_id_key UNIQUE (investor_id, startup_id);


--
-- Name: investor_interest investor_interest_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_interest
    ADD CONSTRAINT investor_interest_pkey PRIMARY KEY (id);


--
-- Name: investor_notifications investor_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_notifications
    ADD CONSTRAINT investor_notifications_pkey PRIMARY KEY (id);


--
-- Name: investor_passes investor_passes_investor_id_startup_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_passes
    ADD CONSTRAINT investor_passes_investor_id_startup_id_key UNIQUE (investor_id, startup_id);


--
-- Name: investor_passes investor_passes_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_passes
    ADD CONSTRAINT investor_passes_pkey PRIMARY KEY (id);


--
-- Name: investor_portal_access investor_portal_access_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_portal_access
    ADD CONSTRAINT investor_portal_access_pkey PRIMARY KEY (investor_id);


--
-- Name: investor_thesis investor_thesis_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investor_thesis
    ADD CONSTRAINT investor_thesis_pkey PRIMARY KEY (investor_id);


--
-- Name: investors investors_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investors
    ADD CONSTRAINT investors_name_key UNIQUE (name);


--
-- Name: investors investors_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.investors
    ADD CONSTRAINT investors_pkey PRIMARY KEY (id);


--
-- Name: mail_log mail_log_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.mail_log
    ADD CONSTRAINT mail_log_pkey PRIMARY KEY (gmail_id);


--
-- Name: matches matches_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.matches
    ADD CONSTRAINT matches_pkey PRIMARY KEY (id);


--
-- Name: matches matches_startup_id_investor_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.matches
    ADD CONSTRAINT matches_startup_id_investor_id_key UNIQUE (startup_id, investor_id);


--
-- Name: meeting_conclusions meeting_conclusions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.meeting_conclusions
    ADD CONSTRAINT meeting_conclusions_pkey PRIMARY KEY (ff_id);


--
-- Name: meetings meetings_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_pkey PRIMARY KEY (id);


--
-- Name: name_alias name_alias_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.name_alias
    ADD CONSTRAINT name_alias_pkey PRIMARY KEY (alias);


--
-- Name: outreach outreach_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.outreach
    ADD CONSTRAINT outreach_pkey PRIMARY KEY (id);


--
-- Name: pipeline_deals pipeline_deals_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.pipeline_deals
    ADD CONSTRAINT pipeline_deals_pkey PRIMARY KEY (deal_id);


--
-- Name: pipeline_sync_runs pipeline_sync_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.pipeline_sync_runs
    ADD CONSTRAINT pipeline_sync_runs_pkey PRIMARY KEY (id);


--
-- Name: portal_activity portal_activity_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.portal_activity
    ADD CONSTRAINT portal_activity_pkey PRIMARY KEY (id);


--
-- Name: portal_meetings portal_meetings_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.portal_meetings
    ADD CONSTRAINT portal_meetings_pkey PRIMARY KEY (id);


--
-- Name: replies replies_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.replies
    ADD CONSTRAINT replies_pkey PRIMARY KEY (id);


--
-- Name: shares shares_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.shares
    ADD CONSTRAINT shares_pkey PRIMARY KEY (id);


--
-- Name: startup_branding startup_branding_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_branding
    ADD CONSTRAINT startup_branding_pkey PRIMARY KEY (startup_id);


--
-- Name: startup_contacts startup_contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_contacts
    ADD CONSTRAINT startup_contacts_pkey PRIMARY KEY (id);


--
-- Name: startup_decks startup_decks_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_decks
    ADD CONSTRAINT startup_decks_pkey PRIMARY KEY (startup_id);


--
-- Name: startup_financial_months startup_financial_months_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_financial_months
    ADD CONSTRAINT startup_financial_months_pkey PRIMARY KEY (startup_id, month);


--
-- Name: startup_financial_years startup_financial_years_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_financial_years
    ADD CONSTRAINT startup_financial_years_pkey PRIMARY KEY (startup_id, fy_start, kind);


--
-- Name: startup_match_profile startup_match_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_match_profile
    ADD CONSTRAINT startup_match_profile_pkey PRIMARY KEY (startup_name);


--
-- Name: startup_mis_files startup_mis_files_file_path_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_mis_files
    ADD CONSTRAINT startup_mis_files_file_path_key UNIQUE (file_path);


--
-- Name: startup_mis_files startup_mis_files_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_mis_files
    ADD CONSTRAINT startup_mis_files_pkey PRIMARY KEY (id);


--
-- Name: startup_profile_prefill startup_profile_prefill_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_profile_prefill
    ADD CONSTRAINT startup_profile_prefill_pkey PRIMARY KEY (startup_id);


--
-- Name: startup_profiles startup_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startup_profiles
    ADD CONSTRAINT startup_profiles_pkey PRIMARY KEY (startup_id);


--
-- Name: startups startups_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startups
    ADD CONSTRAINT startups_name_key UNIQUE (name);


--
-- Name: startups startups_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.startups
    ADD CONSTRAINT startups_pkey PRIMARY KEY (id);


--
-- Name: task_heartbeat task_heartbeat_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.task_heartbeat
    ADD CONSTRAINT task_heartbeat_pkey PRIMARY KEY (task);


--
-- Name: weekly_reports weekly_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_pkey PRIMARY KEY (id);


--
-- Name: ai_log_action_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX ai_log_action_idx ON public.ai_log USING btree (action);


--
-- Name: ai_log_entity_name_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX ai_log_entity_name_idx ON public.ai_log USING btree (entity_name);


--
-- Name: ai_log_ok_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX ai_log_ok_idx ON public.ai_log USING btree (ok) WHERE (ok = false);


--
-- Name: ai_log_ran_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX ai_log_ran_at_idx ON public.ai_log USING btree (ran_at DESC);


--
-- Name: ai_log_workflow_ran_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX ai_log_workflow_ran_at_idx ON public.ai_log USING btree (workflow, ran_at DESC);


--
-- Name: ai_runs_workflow_started_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX ai_runs_workflow_started_at_idx ON public.ai_runs USING btree (workflow, started_at DESC);


--
-- Name: announcements_active_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX announcements_active_idx ON public.announcements USING btree (is_active, publish_at DESC);


--
-- Name: cal_events_start_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX cal_events_start_idx ON public.cal_events USING btree (start_at);


--
-- Name: chat_messages_meeting_notice_key; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX chat_messages_meeting_notice_key ON public.chat_messages USING btree (thread_id, meeting_at) WHERE (sender_role = 'system'::text);


--
-- Name: chat_messages_thread_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX chat_messages_thread_idx ON public.chat_messages USING btree (thread_id, created_at);


--
-- Name: chat_threads_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX chat_threads_startup_idx ON public.chat_threads USING btree (startup_id);


--
-- Name: docs_received_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX docs_received_at_idx ON public.docs USING btree (received_at);


--
-- Name: docs_startup_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX docs_startup_id_idx ON public.docs USING btree (startup_id);


--
-- Name: email_broadcast_recipients_broadcast_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX email_broadcast_recipients_broadcast_idx ON public.email_broadcast_recipients USING btree (broadcast_id);


--
-- Name: email_broadcasts_created_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX email_broadcasts_created_idx ON public.email_broadcasts USING btree (created_at DESC);


--
-- Name: funding_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX funding_startup_idx ON public.funding_rounds USING btree (startup_id, closed_on DESC);


--
-- Name: investor_deal_triggers_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investor_deal_triggers_startup_idx ON public.investor_deal_triggers USING btree (startup_id) WHERE ((fired_at IS NULL) AND (cancelled_at IS NULL));


--
-- Name: investor_interest_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investor_interest_startup_idx ON public.investor_interest USING btree (startup_id);


--
-- Name: investor_notifications_unread_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investor_notifications_unread_idx ON public.investor_notifications USING btree (investor_id) WHERE (read_at IS NULL);


--
-- Name: investor_portal_access_login_emails_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investor_portal_access_login_emails_idx ON public.investor_portal_access USING gin (login_emails);


--
-- Name: investor_portal_access_pending_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investor_portal_access_pending_idx ON public.investor_portal_access USING btree (invite_status) WHERE (revoked_at IS NULL);


--
-- Name: investors_added_month_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investors_added_month_idx ON public.investors USING btree (added_month);


--
-- Name: investors_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investors_status_idx ON public.investors USING btree (status);


--
-- Name: investors_thesis_call_on_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investors_thesis_call_on_idx ON public.investors USING btree (thesis_call_on);


--
-- Name: investors_type_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX investors_type_idx ON public.investors USING btree (type);


--
-- Name: mail_log_inv_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX mail_log_inv_idx ON public.mail_log USING btree (investor_id, sent_at DESC);


--
-- Name: mail_log_sent_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX mail_log_sent_at_idx ON public.mail_log USING btree (sent_at);


--
-- Name: mail_log_st_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX mail_log_st_idx ON public.mail_log USING btree (startup_id, sent_at DESC);


--
-- Name: mail_log_to_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX mail_log_to_idx ON public.mail_log USING btree (to_emails);


--
-- Name: matches_investor_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX matches_investor_id_idx ON public.matches USING btree (investor_id);


--
-- Name: matches_startup_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX matches_startup_id_idx ON public.matches USING btree (startup_id);


--
-- Name: matches_state_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX matches_state_idx ON public.matches USING btree (state);


--
-- Name: meeting_conclusions_meeting_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX meeting_conclusions_meeting_idx ON public.meeting_conclusions USING btree (meeting_id);


--
-- Name: meeting_conclusions_unlinked_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX meeting_conclusions_unlinked_idx ON public.meeting_conclusions USING btree (meeting_date) WHERE (meeting_id IS NULL);


--
-- Name: meetings_ical_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX meetings_ical_uidx ON public.meetings USING btree (ical_uid) WHERE (ical_uid IS NOT NULL);


--
-- Name: meetings_is_second_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX meetings_is_second_idx ON public.meetings USING btree (is_second);


--
-- Name: meetings_scheduled_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX meetings_scheduled_at_idx ON public.meetings USING btree (scheduled_at);


--
-- Name: meetings_startup_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX meetings_startup_id_idx ON public.meetings USING btree (startup_id);


--
-- Name: outreach_channel_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX outreach_channel_idx ON public.outreach USING btree (channel);


--
-- Name: outreach_sent_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX outreach_sent_at_idx ON public.outreach USING btree (sent_at);


--
-- Name: pipeline_deals_date_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX pipeline_deals_date_idx ON public.pipeline_deals USING btree (date_shared);


--
-- Name: pipeline_deals_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX pipeline_deals_startup_idx ON public.pipeline_deals USING btree (startup);


--
-- Name: pipeline_sync_runs_started_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX pipeline_sync_runs_started_idx ON public.pipeline_sync_runs USING btree (started_at DESC);


--
-- Name: portal_activity_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX portal_activity_at_idx ON public.portal_activity USING btree (at DESC);


--
-- Name: portal_activity_investor_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX portal_activity_investor_idx ON public.portal_activity USING btree (investor_id, at DESC);


--
-- Name: portal_activity_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX portal_activity_startup_idx ON public.portal_activity USING btree (startup_id, at DESC);


--
-- Name: portal_meetings_ical_uid_key; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX portal_meetings_ical_uid_key ON public.portal_meetings USING btree (ical_uid) WHERE (ical_uid IS NOT NULL);


--
-- Name: portal_meetings_pair_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX portal_meetings_pair_idx ON public.portal_meetings USING btree (investor_id, startup_id);


--
-- Name: portal_meetings_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX portal_meetings_startup_idx ON public.portal_meetings USING btree (startup_id);


--
-- Name: replies_investor_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX replies_investor_id_idx ON public.replies USING btree (investor_id);


--
-- Name: replies_received_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX replies_received_at_idx ON public.replies USING btree (received_at);


--
-- Name: shares_gmail_inv_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX shares_gmail_inv_uidx ON public.shares USING btree (gmail_id, investor_id) WHERE (gmail_id IS NOT NULL);


--
-- Name: shares_investor_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX shares_investor_id_idx ON public.shares USING btree (investor_id);


--
-- Name: shares_sent_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX shares_sent_at_idx ON public.shares USING btree (sent_at);


--
-- Name: shares_startup_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX shares_startup_id_idx ON public.shares USING btree (startup_id);


--
-- Name: startup_contacts_startup_email_key; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX startup_contacts_startup_email_key ON public.startup_contacts USING btree (startup_id, email);


--
-- Name: startup_contacts_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX startup_contacts_startup_idx ON public.startup_contacts USING btree (startup_id);


--
-- Name: startup_mis_files_startup_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX startup_mis_files_startup_idx ON public.startup_mis_files USING btree (startup_id, created_at DESC);


--
-- Name: startup_profiles_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX startup_profiles_status_idx ON public.startup_profiles USING btree (status, submitted_at DESC);


--
-- Name: startups_bucket_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX startups_bucket_idx ON public.startups USING btree (bucket);


--
-- Name: startups_owner_name_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX startups_owner_name_idx ON public.startups USING btree (owner_name);


--
-- Name: startups_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX startups_status_idx ON public.startups USING btree (status);


--
-- Name: weekly_reports_startup_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX weekly_reports_startup_id_idx ON public.weekly_reports USING btree (startup_id);


--
-- Name: weekly_reports_startup_week_key; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX weekly_reports_startup_week_key ON public.weekly_reports USING btree (startup_key, week_start);


--
-- Name: v_silent_startups _RETURN; Type: RULE; Schema: public; Owner: postgres
--

CREATE OR REPLACE VIEW public.v_silent_startups AS
 SELECT s.id,
    s.name,
    s.bucket,
    s.owner_name,
    s.ask_current_cr,
    s.ask_reset_cr,
    max(sh.sent_at) AS last_send,
    count(DISTINCT m.id) AS meetings_all_time,
    (CURRENT_DATE - (max(sh.sent_at))::date) AS days_since_send
   FROM ((public.startups s
     LEFT JOIN public.shares sh ON (((sh.startup_id = s.id) AND (sh.superseded_by IS NULL))))
     LEFT JOIN public.meetings m ON (((m.startup_id = s.id) AND (m.superseded_by IS NULL))))
  WHERE (s.status <> ALL (ARRAY['closed'::public.startup_status, 'mandate_closed'::public.startup_status]))
  GROUP BY s.id
 HAVING ((count(DISTINCT m.id) = 0) OR (max(sh.sent_at) IS NULL) OR (max(sh.sent_at) < (now() - '21 days'::interval)))
  ORDER BY (CURRENT_DATE - (max(sh.sent_at))::date) DESC;


--
-- Name: v_startup_funnel _RETURN; Type: RULE; Schema: public; Owner: postgres
--

CREATE OR REPLACE VIEW public.v_startup_funnel AS
 SELECT s.id,
    s.name,
    s.bucket,
    s.owner_name,
    s.status,
    s.score,
    s.ask_current_cr,
    s.ask_reset_cr,
    count(DISTINCT sh.id) AS sent,
    count(DISTINCT sh.id) FILTER (WHERE (sh.opened_at IS NOT NULL)) AS opened,
    count(DISTINCT sh.id) FILTER (WHERE (sh.replied_at IS NOT NULL)) AS replied,
    count(DISTINCT m.id) AS meetings,
    count(DISTINCT m.id) FILTER (WHERE m.is_second) AS second_meetings,
    max(sh.sent_at) AS last_send,
    max(m.scheduled_at) AS last_meeting,
    s.ask_as_written,
    s.ask_currency,
    s.ask_amount,
    s.allocation_left_as_written,
    s.ask_updated_on,
    count(DISTINCT sh.id) FILTER (WHERE (NOT sh.is_followup)) AS sent_new,
    count(DISTINCT sh.id) FILTER (WHERE sh.is_followup) AS sent_followup,
    count(DISTINCT sh.investor_id) AS investors_reached
   FROM ((public.startups s
     LEFT JOIN public.shares sh ON (((sh.startup_id = s.id) AND (sh.superseded_by IS NULL))))
     LEFT JOIN public.meetings m ON (((m.startup_id = s.id) AND (m.superseded_by IS NULL))))
  GROUP BY s.id;


--
-- Name: investors t_investors_touch; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER t_investors_touch BEFORE UPDATE ON public.investors FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: startups t_startups_touch; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER t_startups_touch BEFORE UPDATE ON public.startups FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: weekly_reports weekly_reports_touch; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER weekly_reports_touch BEFORE UPDATE ON public.weekly_reports FOR EACH ROW EXECUTE FUNCTION public.weekly_reports_touch_updated_at();


--
-- Name: ai_log ai_log_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.ai_log
    ADD CONSTRAINT ai_log_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.ai_runs(id) ON DELETE CASCADE;


--
-- Name: announcement_dismissals announcement_dismissals_announcement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.announcement_dismissals
    ADD CONSTRAINT announcement_dismissals_announcement_id_fkey FOREIGN KEY (announcement_id) REFERENCES public.announcements(id) ON DELETE CASCADE;


--
-- Name: app_users app_users_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.app_users
    ADD CONSTRAINT app_users_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: chat_messages chat_messages_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.chat_threads(id) ON DELETE CASCADE;


--
-- Name: docs docs_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.docs
    ADD CONSTRAINT docs_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE SET NULL;


--
-- Name: docs docs_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.docs
    ADD CONSTRAINT docs_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE CASCADE;


--
-- Name: email_broadcast_recipients email_broadcast_recipients_broadcast_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.email_broadcast_recipients
    ADD CONSTRAINT email_broadcast_recipients_broadcast_id_fkey FOREIGN KEY (broadcast_id) REFERENCES public.email_broadcasts(id) ON DELETE CASCADE;


--
-- Name: funding_rounds funding_rounds_lead_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.funding_rounds
    ADD CONSTRAINT funding_rounds_lead_investor_id_fkey FOREIGN KEY (lead_investor_id) REFERENCES public.investors(id);


--
-- Name: funding_rounds funding_rounds_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.funding_rounds
    ADD CONSTRAINT funding_rounds_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE CASCADE;


--
-- Name: mail_log mail_log_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.mail_log
    ADD CONSTRAINT mail_log_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id);


--
-- Name: mail_log mail_log_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.mail_log
    ADD CONSTRAINT mail_log_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id);


--
-- Name: matches matches_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.matches
    ADD CONSTRAINT matches_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE CASCADE;


--
-- Name: matches matches_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.matches
    ADD CONSTRAINT matches_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE CASCADE;


--
-- Name: meetings meetings_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE SET NULL;


--
-- Name: meetings meetings_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE CASCADE;


--
-- Name: name_alias name_alias_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.name_alias
    ADD CONSTRAINT name_alias_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE CASCADE;


--
-- Name: outreach outreach_became_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.outreach
    ADD CONSTRAINT outreach_became_investor_id_fkey FOREIGN KEY (became_investor_id) REFERENCES public.investors(id) ON DELETE SET NULL;


--
-- Name: outreach outreach_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.outreach
    ADD CONSTRAINT outreach_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE CASCADE;


--
-- Name: replies replies_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.replies
    ADD CONSTRAINT replies_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE CASCADE;


--
-- Name: replies replies_share_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.replies
    ADD CONSTRAINT replies_share_id_fkey FOREIGN KEY (share_id) REFERENCES public.shares(id) ON DELETE SET NULL;


--
-- Name: replies replies_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.replies
    ADD CONSTRAINT replies_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE SET NULL;


--
-- Name: shares shares_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.shares
    ADD CONSTRAINT shares_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE CASCADE;


--
-- Name: shares shares_startup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.shares
    ADD CONSTRAINT shares_startup_id_fkey FOREIGN KEY (startup_id) REFERENCES public.startups(id) ON DELETE CASCADE;


--
-- Name: app_users admin_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY admin_read ON public.app_users FOR SELECT USING (public.is_admin());


--
-- Name: app_users admin_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY admin_write ON public.app_users USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: ai_log; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.ai_log ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_log ai_log_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY ai_log_read ON public.ai_log FOR SELECT USING (public.is_admin());


--
-- Name: ai_runs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.ai_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_runs ai_runs_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY ai_runs_read ON public.ai_runs FOR SELECT USING (public.is_admin());


--
-- Name: announcement_dismissals; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.announcement_dismissals ENABLE ROW LEVEL SECURITY;

--
-- Name: announcements; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

--
-- Name: app_users; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;

--
-- Name: app_users app_users_select_self; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY app_users_select_self ON public.app_users FOR SELECT TO authenticated USING ((public.is_admin() OR (id = auth.uid())));


--
-- Name: cal_events; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.cal_events ENABLE ROW LEVEL SECURITY;

--
-- Name: cal_events cal_events_staff; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY cal_events_staff ON public.cal_events USING (public.is_staff());


--
-- Name: chat_messages; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_threads; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.chat_threads ENABLE ROW LEVEL SECURITY;

--
-- Name: contact_sync_runs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.contact_sync_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: docs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.docs ENABLE ROW LEVEL SECURITY;

--
-- Name: docs docs_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY docs_read ON public.docs FOR SELECT USING (public.can_see_startup(startup_id));


--
-- Name: docs docs_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY docs_select_own ON public.docs FOR SELECT TO authenticated USING ((public.is_admin() OR (startup_id = public.current_startup_id())));


--
-- Name: docs docs_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY docs_write ON public.docs USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: email_broadcast_recipients; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.email_broadcast_recipients ENABLE ROW LEVEL SECURITY;

--
-- Name: email_broadcasts; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.email_broadcasts ENABLE ROW LEVEL SECURITY;

--
-- Name: funding_rounds funding_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY funding_read ON public.funding_rounds FOR SELECT USING (public.can_see_startup(startup_id));


--
-- Name: funding_rounds; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.funding_rounds ENABLE ROW LEVEL SECURITY;

--
-- Name: funding_rounds funding_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY funding_select_own ON public.funding_rounds FOR SELECT TO authenticated USING ((public.is_admin() OR (startup_id = public.current_startup_id())));


--
-- Name: funding_rounds funding_staff; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY funding_staff ON public.funding_rounds USING (public.is_staff());


--
-- Name: investor_deal_triggers; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_deal_triggers ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_interest; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_interest ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_notifications; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_passes; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_passes ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_portal_access; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_portal_access ENABLE ROW LEVEL SECURITY;

--
-- Name: investor_thesis; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investor_thesis ENABLE ROW LEVEL SECURITY;

--
-- Name: investors; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.investors ENABLE ROW LEVEL SECURITY;

--
-- Name: investors investors_admin_only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY investors_admin_only ON public.investors FOR SELECT TO authenticated USING (public.is_admin());


--
-- Name: investors investors_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY investors_read ON public.investors FOR SELECT USING ((public.is_admin() OR (public.current_app_role() = 'deals_desk'::public.user_role) OR ((public.current_app_role() = 'angel_desk'::public.user_role) AND (type = ANY (ARRAY['angel'::public.investor_type, 'angel_network'::public.investor_type, 'syndicate'::public.investor_type, 'micro_vc'::public.investor_type]))) OR ((public.current_app_role() = 'investor'::public.user_role) AND (id = public.current_investor_id()))));


--
-- Name: investors investors_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY investors_write ON public.investors USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: mail_log; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.mail_log ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_log mail_log_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY mail_log_read ON public.mail_log FOR SELECT USING (
CASE
    WHEN (startup_id IS NULL) THEN public.is_staff()
    ELSE public.can_see_startup(startup_id)
END);


--
-- Name: mail_log mail_log_staff; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY mail_log_staff ON public.mail_log USING (public.is_staff());


--
-- Name: matches; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;

--
-- Name: matches matches_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY matches_read ON public.matches FOR SELECT USING (public.can_see_startup(startup_id));


--
-- Name: matches matches_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY matches_select_own ON public.matches FOR SELECT TO authenticated USING ((public.is_admin() OR (startup_id = public.current_startup_id())));


--
-- Name: matches matches_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY matches_write ON public.matches USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: meeting_conclusions; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.meeting_conclusions ENABLE ROW LEVEL SECURITY;

--
-- Name: meetings; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;

--
-- Name: meetings meetings_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY meetings_read ON public.meetings FOR SELECT USING (public.can_see_startup(startup_id));


--
-- Name: meetings meetings_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY meetings_select_own ON public.meetings FOR SELECT TO authenticated USING ((public.is_admin() OR (startup_id = public.current_startup_id())));


--
-- Name: meetings meetings_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY meetings_write ON public.meetings USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: name_alias; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.name_alias ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.outreach ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach outreach_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY outreach_read ON public.outreach FOR SELECT USING (public.is_admin());


--
-- Name: outreach outreach_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY outreach_write ON public.outreach USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: app_users own_row; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY own_row ON public.app_users FOR SELECT USING ((id = auth.uid()));


--
-- Name: pipeline_deals; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.pipeline_deals ENABLE ROW LEVEL SECURITY;

--
-- Name: pipeline_sync_runs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.pipeline_sync_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: portal_activity; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.portal_activity ENABLE ROW LEVEL SECURITY;

--
-- Name: portal_meetings; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.portal_meetings ENABLE ROW LEVEL SECURITY;

--
-- Name: replies; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.replies ENABLE ROW LEVEL SECURITY;

--
-- Name: replies replies_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY replies_read ON public.replies FOR SELECT USING ((public.is_admin() OR (public.current_app_role() = ANY (ARRAY['deals_desk'::public.user_role, 'angel_desk'::public.user_role]))));


--
-- Name: replies replies_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY replies_write ON public.replies USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: shares; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.shares ENABLE ROW LEVEL SECURITY;

--
-- Name: shares shares_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY shares_read ON public.shares FOR SELECT USING (public.can_see_startup(startup_id));


--
-- Name: shares shares_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY shares_write ON public.shares USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: startup_branding; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_branding ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_contacts; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_contacts ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_decks; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_decks ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_financial_months; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_financial_months ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_financial_years; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_financial_years ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_match_profile; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_match_profile ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_mis_files; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_mis_files ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_profile_prefill; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_profile_prefill ENABLE ROW LEVEL SECURITY;

--
-- Name: startup_profiles; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startup_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: startups; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.startups ENABLE ROW LEVEL SECURITY;

--
-- Name: startups startups_read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY startups_read ON public.startups FOR SELECT USING ((public.is_admin() OR ((public.current_app_role() = 'deals_desk'::public.user_role) AND (bucket = ANY (ARRAY['HOT10'::public.bucket, 'C'::public.bucket]))) OR ((public.current_app_role() = 'angel_desk'::public.user_role) AND (bucket = ANY (ARRAY['A'::public.bucket, 'B'::public.bucket]))) OR ((public.current_app_role() = 'founder'::public.user_role) AND (id = public.current_startup_id()))));


--
-- Name: startups startups_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY startups_select_own ON public.startups FOR SELECT TO authenticated USING ((public.is_admin() OR (id = public.current_startup_id())));


--
-- Name: startups startups_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY startups_write ON public.startups USING (public.is_staff()) WITH CHECK (public.is_staff());


--
-- Name: task_heartbeat; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.task_heartbeat ENABLE ROW LEVEL SECURITY;

--
-- Name: task_heartbeat task_heartbeat_staff; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY task_heartbeat_staff ON public.task_heartbeat USING (public.is_staff());


--
-- Name: weekly_reports; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.weekly_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION can_see_startup(sid bigint); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.can_see_startup(sid bigint) TO anon;
GRANT ALL ON FUNCTION public.can_see_startup(sid bigint) TO authenticated;
GRANT ALL ON FUNCTION public.can_see_startup(sid bigint) TO service_role;


--
-- Name: FUNCTION classify_replies(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.classify_replies() TO anon;
GRANT ALL ON FUNCTION public.classify_replies() TO authenticated;
GRANT ALL ON FUNCTION public.classify_replies() TO service_role;


--
-- Name: FUNCTION clean_counterparty(title text, drop_name text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.clean_counterparty(title text, drop_name text) TO anon;
GRANT ALL ON FUNCTION public.clean_counterparty(title text, drop_name text) TO authenticated;
GRANT ALL ON FUNCTION public.clean_counterparty(title text, drop_name text) TO service_role;


--
-- Name: FUNCTION clean_snippet(raw text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.clean_snippet(raw text) TO anon;
GRANT ALL ON FUNCTION public.clean_snippet(raw text) TO authenticated;
GRANT ALL ON FUNCTION public.clean_snippet(raw text) TO service_role;


--
-- Name: FUNCTION current_app_role(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.current_app_role() TO anon;
GRANT ALL ON FUNCTION public.current_app_role() TO authenticated;
GRANT ALL ON FUNCTION public.current_app_role() TO service_role;


--
-- Name: FUNCTION current_investor_id(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.current_investor_id() TO anon;
GRANT ALL ON FUNCTION public.current_investor_id() TO authenticated;
GRANT ALL ON FUNCTION public.current_investor_id() TO service_role;


--
-- Name: FUNCTION current_startup_id(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.current_startup_id() TO anon;
GRANT ALL ON FUNCTION public.current_startup_id() TO authenticated;
GRANT ALL ON FUNCTION public.current_startup_id() TO service_role;


--
-- Name: FUNCTION dedupe_meetings(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.dedupe_meetings() TO anon;
GRANT ALL ON FUNCTION public.dedupe_meetings() TO authenticated;
GRANT ALL ON FUNCTION public.dedupe_meetings() TO service_role;


--
-- Name: FUNCTION digest_replies(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.digest_replies() TO anon;
GRANT ALL ON FUNCTION public.digest_replies() TO authenticated;
GRANT ALL ON FUNCTION public.digest_replies() TO service_role;


--
-- Name: FUNCTION grant_portal_access_from_pipeline(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.grant_portal_access_from_pipeline() FROM PUBLIC;
GRANT ALL ON FUNCTION public.grant_portal_access_from_pipeline() TO service_role;


--
-- Name: FUNCTION is_admin(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_admin() TO anon;
GRANT ALL ON FUNCTION public.is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.is_admin() TO service_role;


--
-- Name: FUNCTION is_staff(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_staff() TO anon;
GRANT ALL ON FUNCTION public.is_staff() TO authenticated;
GRANT ALL ON FUNCTION public.is_staff() TO service_role;


--
-- Name: FUNCTION link_meeting_conclusions(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.link_meeting_conclusions() FROM PUBLIC;
GRANT ALL ON FUNCTION public.link_meeting_conclusions() TO service_role;


--
-- Name: FUNCTION portal_norm(t text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.portal_norm(t text) TO anon;
GRANT ALL ON FUNCTION public.portal_norm(t text) TO authenticated;
GRANT ALL ON FUNCTION public.portal_norm(t text) TO service_role;


--
-- Name: FUNCTION prune_ai_raw_output(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.prune_ai_raw_output() TO anon;
GRANT ALL ON FUNCTION public.prune_ai_raw_output() TO authenticated;
GRANT ALL ON FUNCTION public.prune_ai_raw_output() TO service_role;


--
-- Name: FUNCTION resolve_mail(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.resolve_mail() TO anon;
GRANT ALL ON FUNCTION public.resolve_mail() TO authenticated;
GRANT ALL ON FUNCTION public.resolve_mail() TO service_role;


--
-- Name: FUNCTION resolve_meetings(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.resolve_meetings() TO anon;
GRANT ALL ON FUNCTION public.resolve_meetings() TO authenticated;
GRANT ALL ON FUNCTION public.resolve_meetings() TO service_role;


--
-- Name: FUNCTION tidy_label(s text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.tidy_label(s text) TO anon;
GRANT ALL ON FUNCTION public.tidy_label(s text) TO authenticated;
GRANT ALL ON FUNCTION public.tidy_label(s text) TO service_role;


--
-- Name: FUNCTION touch_updated_at(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.touch_updated_at() TO anon;
GRANT ALL ON FUNCTION public.touch_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.touch_updated_at() TO service_role;


--
-- Name: FUNCTION weekly_reports_touch_updated_at(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.weekly_reports_touch_updated_at() TO anon;
GRANT ALL ON FUNCTION public.weekly_reports_touch_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.weekly_reports_touch_updated_at() TO service_role;


--
-- Name: TABLE ai_log; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.ai_log TO anon;
GRANT ALL ON TABLE public.ai_log TO authenticated;
GRANT ALL ON TABLE public.ai_log TO service_role;


--
-- Name: SEQUENCE ai_log_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.ai_log_id_seq TO anon;
GRANT ALL ON SEQUENCE public.ai_log_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ai_log_id_seq TO service_role;


--
-- Name: TABLE ai_runs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.ai_runs TO anon;
GRANT ALL ON TABLE public.ai_runs TO authenticated;
GRANT ALL ON TABLE public.ai_runs TO service_role;


--
-- Name: SEQUENCE ai_runs_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.ai_runs_id_seq TO anon;
GRANT ALL ON SEQUENCE public.ai_runs_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ai_runs_id_seq TO service_role;


--
-- Name: TABLE announcement_dismissals; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.announcement_dismissals TO service_role;


--
-- Name: TABLE announcements; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.announcements TO service_role;


--
-- Name: SEQUENCE announcements_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.announcements_id_seq TO anon;
GRANT ALL ON SEQUENCE public.announcements_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.announcements_id_seq TO service_role;


--
-- Name: TABLE app_users; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.app_users TO authenticated;
GRANT ALL ON TABLE public.app_users TO service_role;


--
-- Name: TABLE cal_events; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.cal_events TO anon;
GRANT ALL ON TABLE public.cal_events TO authenticated;
GRANT ALL ON TABLE public.cal_events TO service_role;


--
-- Name: TABLE chat_messages; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.chat_messages TO anon;
GRANT ALL ON TABLE public.chat_messages TO authenticated;
GRANT ALL ON TABLE public.chat_messages TO service_role;


--
-- Name: SEQUENCE chat_messages_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.chat_messages_id_seq TO anon;
GRANT ALL ON SEQUENCE public.chat_messages_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.chat_messages_id_seq TO service_role;


--
-- Name: TABLE chat_threads; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.chat_threads TO anon;
GRANT ALL ON TABLE public.chat_threads TO authenticated;
GRANT ALL ON TABLE public.chat_threads TO service_role;


--
-- Name: SEQUENCE chat_threads_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.chat_threads_id_seq TO anon;
GRANT ALL ON SEQUENCE public.chat_threads_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.chat_threads_id_seq TO service_role;


--
-- Name: TABLE contact_sync_runs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.contact_sync_runs TO service_role;


--
-- Name: SEQUENCE contact_sync_runs_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.contact_sync_runs_id_seq TO anon;
GRANT ALL ON SEQUENCE public.contact_sync_runs_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.contact_sync_runs_id_seq TO service_role;


--
-- Name: TABLE docs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.docs TO authenticated;
GRANT ALL ON TABLE public.docs TO service_role;


--
-- Name: SEQUENCE docs_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.docs_id_seq TO anon;
GRANT ALL ON SEQUENCE public.docs_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.docs_id_seq TO service_role;


--
-- Name: TABLE email_broadcast_recipients; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.email_broadcast_recipients TO service_role;


--
-- Name: SEQUENCE email_broadcast_recipients_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.email_broadcast_recipients_id_seq TO anon;
GRANT ALL ON SEQUENCE public.email_broadcast_recipients_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.email_broadcast_recipients_id_seq TO service_role;


--
-- Name: TABLE email_broadcasts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.email_broadcasts TO service_role;


--
-- Name: SEQUENCE email_broadcasts_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.email_broadcasts_id_seq TO anon;
GRANT ALL ON SEQUENCE public.email_broadcasts_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.email_broadcasts_id_seq TO service_role;


--
-- Name: TABLE funding_rounds; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.funding_rounds TO authenticated;
GRANT ALL ON TABLE public.funding_rounds TO service_role;


--
-- Name: SEQUENCE funding_rounds_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.funding_rounds_id_seq TO anon;
GRANT ALL ON SEQUENCE public.funding_rounds_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.funding_rounds_id_seq TO service_role;


--
-- Name: TABLE investor_deal_triggers; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investor_deal_triggers TO anon;
GRANT ALL ON TABLE public.investor_deal_triggers TO authenticated;
GRANT ALL ON TABLE public.investor_deal_triggers TO service_role;


--
-- Name: SEQUENCE investor_deal_triggers_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.investor_deal_triggers_id_seq TO anon;
GRANT ALL ON SEQUENCE public.investor_deal_triggers_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.investor_deal_triggers_id_seq TO service_role;


--
-- Name: TABLE investor_interest; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investor_interest TO anon;
GRANT ALL ON TABLE public.investor_interest TO authenticated;
GRANT ALL ON TABLE public.investor_interest TO service_role;


--
-- Name: SEQUENCE investor_interest_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.investor_interest_id_seq TO anon;
GRANT ALL ON SEQUENCE public.investor_interest_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.investor_interest_id_seq TO service_role;


--
-- Name: TABLE investor_notifications; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investor_notifications TO anon;
GRANT ALL ON TABLE public.investor_notifications TO authenticated;
GRANT ALL ON TABLE public.investor_notifications TO service_role;


--
-- Name: SEQUENCE investor_notifications_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.investor_notifications_id_seq TO anon;
GRANT ALL ON SEQUENCE public.investor_notifications_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.investor_notifications_id_seq TO service_role;


--
-- Name: TABLE investor_passes; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investor_passes TO anon;
GRANT ALL ON TABLE public.investor_passes TO authenticated;
GRANT ALL ON TABLE public.investor_passes TO service_role;


--
-- Name: SEQUENCE investor_passes_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.investor_passes_id_seq TO anon;
GRANT ALL ON SEQUENCE public.investor_passes_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.investor_passes_id_seq TO service_role;


--
-- Name: TABLE investor_portal_access; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investor_portal_access TO anon;
GRANT ALL ON TABLE public.investor_portal_access TO authenticated;
GRANT ALL ON TABLE public.investor_portal_access TO service_role;


--
-- Name: TABLE investor_thesis; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investor_thesis TO anon;
GRANT ALL ON TABLE public.investor_thesis TO authenticated;
GRANT ALL ON TABLE public.investor_thesis TO service_role;


--
-- Name: TABLE investors; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investors TO authenticated;
GRANT ALL ON TABLE public.investors TO service_role;


--
-- Name: SEQUENCE investors_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.investors_id_seq TO anon;
GRANT ALL ON SEQUENCE public.investors_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.investors_id_seq TO service_role;


--
-- Name: TABLE investors_usable; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.investors_usable TO service_role;


--
-- Name: TABLE mail_log; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.mail_log TO service_role;


--
-- Name: TABLE matches; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.matches TO authenticated;
GRANT ALL ON TABLE public.matches TO service_role;


--
-- Name: SEQUENCE matches_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.matches_id_seq TO anon;
GRANT ALL ON SEQUENCE public.matches_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.matches_id_seq TO service_role;


--
-- Name: TABLE meeting_conclusions; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.meeting_conclusions TO anon;
GRANT ALL ON TABLE public.meeting_conclusions TO authenticated;
GRANT ALL ON TABLE public.meeting_conclusions TO service_role;


--
-- Name: TABLE meetings; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.meetings TO authenticated;
GRANT ALL ON TABLE public.meetings TO service_role;


--
-- Name: SEQUENCE meetings_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.meetings_id_seq TO anon;
GRANT ALL ON SEQUENCE public.meetings_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.meetings_id_seq TO service_role;


--
-- Name: TABLE name_alias; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.name_alias TO service_role;


--
-- Name: TABLE outreach; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.outreach TO service_role;


--
-- Name: SEQUENCE outreach_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.outreach_id_seq TO anon;
GRANT ALL ON SEQUENCE public.outreach_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.outreach_id_seq TO service_role;


--
-- Name: TABLE pipeline_deals; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.pipeline_deals TO service_role;


--
-- Name: TABLE pipeline_sync_runs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.pipeline_sync_runs TO service_role;


--
-- Name: SEQUENCE pipeline_sync_runs_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.pipeline_sync_runs_id_seq TO anon;
GRANT ALL ON SEQUENCE public.pipeline_sync_runs_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.pipeline_sync_runs_id_seq TO service_role;


--
-- Name: TABLE portal_activity; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.portal_activity TO anon;
GRANT ALL ON TABLE public.portal_activity TO authenticated;
GRANT ALL ON TABLE public.portal_activity TO service_role;


--
-- Name: SEQUENCE portal_activity_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.portal_activity_id_seq TO anon;
GRANT ALL ON SEQUENCE public.portal_activity_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.portal_activity_id_seq TO service_role;


--
-- Name: TABLE startups; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startups TO authenticated;
GRANT ALL ON TABLE public.startups TO service_role;


--
-- Name: TABLE portal_engagements; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.portal_engagements TO service_role;


--
-- Name: TABLE portal_engaged_unresolved; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.portal_engaged_unresolved TO service_role;


--
-- Name: TABLE portal_meetings; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.portal_meetings TO anon;
GRANT ALL ON TABLE public.portal_meetings TO authenticated;
GRANT ALL ON TABLE public.portal_meetings TO service_role;


--
-- Name: SEQUENCE portal_meetings_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.portal_meetings_id_seq TO anon;
GRANT ALL ON SEQUENCE public.portal_meetings_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.portal_meetings_id_seq TO service_role;


--
-- Name: TABLE replies; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.replies TO service_role;


--
-- Name: SEQUENCE replies_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.replies_id_seq TO anon;
GRANT ALL ON SEQUENCE public.replies_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.replies_id_seq TO service_role;


--
-- Name: TABLE shares; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.shares TO service_role;


--
-- Name: SEQUENCE shares_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.shares_id_seq TO anon;
GRANT ALL ON SEQUENCE public.shares_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.shares_id_seq TO service_role;


--
-- Name: TABLE startup_branding; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_branding TO service_role;


--
-- Name: TABLE startup_contacts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_contacts TO service_role;


--
-- Name: SEQUENCE startup_contacts_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.startup_contacts_id_seq TO anon;
GRANT ALL ON SEQUENCE public.startup_contacts_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.startup_contacts_id_seq TO service_role;


--
-- Name: TABLE startup_decks; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_decks TO service_role;


--
-- Name: TABLE startup_financial_months; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_financial_months TO service_role;


--
-- Name: TABLE startup_financial_years; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_financial_years TO service_role;


--
-- Name: TABLE startup_match_profile; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_match_profile TO service_role;


--
-- Name: TABLE startup_mis_files; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_mis_files TO service_role;


--
-- Name: SEQUENCE startup_mis_files_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.startup_mis_files_id_seq TO anon;
GRANT ALL ON SEQUENCE public.startup_mis_files_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.startup_mis_files_id_seq TO service_role;


--
-- Name: TABLE startup_profile_prefill; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_profile_prefill TO service_role;


--
-- Name: TABLE startup_profiles; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.startup_profiles TO service_role;


--
-- Name: SEQUENCE startups_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.startups_id_seq TO anon;
GRANT ALL ON SEQUENCE public.startups_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.startups_id_seq TO service_role;


--
-- Name: TABLE task_heartbeat; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.task_heartbeat TO anon;
GRANT ALL ON TABLE public.task_heartbeat TO authenticated;
GRANT ALL ON TABLE public.task_heartbeat TO service_role;


--
-- Name: TABLE v_changes_7d; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_changes_7d TO service_role;


--
-- Name: TABLE v_investor_cohorts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_investor_cohorts TO service_role;


--
-- Name: TABLE v_investor_email; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_investor_email TO service_role;


--
-- Name: TABLE v_investor_domain; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_investor_domain TO service_role;


--
-- Name: TABLE v_investor_key; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_investor_key TO service_role;


--
-- Name: TABLE v_owed_replies; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_owed_replies TO service_role;


--
-- Name: TABLE v_recent_replies; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_recent_replies TO service_role;


--
-- Name: TABLE v_silent_startups; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_silent_startups TO service_role;


--
-- Name: TABLE v_startup_funnel; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_startup_funnel TO service_role;


--
-- Name: TABLE v_startup_board; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_startup_board TO service_role;


--
-- Name: TABLE v_startup_key; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_startup_key TO service_role;


--
-- Name: TABLE v_today; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_today TO service_role;


--
-- Name: TABLE v_upcoming_meetings; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.v_upcoming_meetings TO service_role;


--
-- Name: TABLE weekly_reports; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.weekly_reports TO service_role;


--
-- Name: SEQUENCE weekly_reports_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.weekly_reports_id_seq TO anon;
GRANT ALL ON SEQUENCE public.weekly_reports_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.weekly_reports_id_seq TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--


