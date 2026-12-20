-- Two jobs rewrote rows that had not changed, and every rewrite is kept in the backups' change log
-- (about 0.6 GB a day for a database whose real changes are a few MB):
--   * the 15-minute deals sync saved all pipeline_deals rows just to refresh synced_at, because it
--     removed old rows by that stamp;
--   * digest_replies() cleared the 'other' and 'invite' labels on every run and set them again.
-- Both now write only what differs. synced_at on pipeline_deals means "last changed".

-- Saves one batch of rows from the deals sync. Returns how many were new or different.
create function public.sync_pipeline_rows(p_rows jsonb) returns integer
  language plpgsql
  set search_path = public
as $$
declare n integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows must be a list of rows' using errcode = '22023';
  end if;
  -- Unchanged rows are left out here, not by a WHERE on the update: that would still lock, and so
  -- write, every row.
  insert into pipeline_deals as t
  select s.* from jsonb_populate_recordset(null::pipeline_deals, p_rows) s
   where not exists (select 1 from pipeline_deals o
                      where o.deal_id = s.deal_id
                        and to_jsonb(o) - 'synced_at' = to_jsonb(s) - 'synced_at')
  on conflict (deal_id) do update set
    row_no = excluded.row_no, startup = excluded.startup, owner = excluded.owner,
    investor = excluded.investor, investor_domains = excluded.investor_domains,
    match_type = excluded.match_type, deal_shared = excluded.deal_shared,
    date_shared = excluded.date_shared, channel = excluded.channel, thread_id = excluded.thread_id,
    fu1_date = excluded.fu1_date, fu2_date = excluded.fu2_date, fu3_date = excluded.fu3_date,
    last_contact = excluded.last_contact, next_action = excluded.next_action,
    investor_response = excluded.investor_response, pass_reason = excluded.pass_reason,
    meeting_scheduled = excluded.meeting_scheduled, meeting_date = excluded.meeting_date,
    meetings_held = excluded.meetings_held, meeting_outcome = excluded.meeting_outcome,
    deal_status = excluded.deal_status, pause = excluded.pause,
    current_stage = excluded.current_stage, synced_at = excluded.synced_at;
  get diagnostics n = row_count;
  return n;
end $$;

-- Removes the deals that are no longer in the list the sync just read, and returns their ids.
-- p_started is when that sync began: rows saved by a later one are left alone.
create function public.prune_pipeline_rows(p_ids text[], p_started timestamptz) returns setof text
  language plpgsql
  set search_path = public
as $$
declare total integer; gone integer;
begin
  if p_ids is null or p_started is null or cardinality(p_ids) = 0 then
    raise exception 'nothing to compare with; no deals removed' using errcode = '22023';
  end if;
  select count(*), count(*) filter (where i.id is null and d.synced_at < p_started) into total, gone
    from pipeline_deals d left join (select distinct unnest(p_ids) id) i on i.id = d.deal_id;
  if gone * 2 > total then
    raise exception 'refused to remove % of % deals; the list looks incomplete', gone, total using errcode = 'P0001';
  end if;
  return query
    delete from pipeline_deals d
     where d.synced_at < p_started
       and not exists (select 1 from unnest(p_ids) i(id) where i.id = d.deal_id)
    returning d.deal_id;
end $$;

revoke all on function public.sync_pipeline_rows(jsonb) from public, anon, authenticated;
revoke all on function public.prune_pipeline_rows(text[], timestamptz) from public, anon, authenticated;
grant execute on function public.sync_pipeline_rows(jsonb) to service_role;
grant execute on function public.prune_pipeline_rows(text[], timestamptz) to service_role;

-- Same rules and the same counts as before. 'other', 'invite' and unlabelled replies are decided
-- again on every run, so an improved rule still takes effect.
create or replace function public.digest_replies() returns jsonb
  language plpgsql
as $function$
declare r jsonb; n int;
begin
  update mail_log set reply_gist = clean_snippet(snippet)
   where direction = 'in' and snippet is not null
     and reply_gist is distinct from clean_snippet(snippet);
  get diagnostics n = row_count;

  with decided as materialized (
    select gmail_id, reply_kind as was, case
      -- Calendar traffic first. An accepted invite is not somebody waiting on a
      -- reply, and counting it as one was inflating "who is waiting on us" with
      -- Google Meet boilerplate.
      when coalesce(subject,'') ~* '^\s*(accepted|declined|tentative|invitation|updated invitation|cancelled event|canceled event)\s*:'
        or coalesce(reply_gist,'') ~* '(join with google meet|invitation from google calendar|view your event at|this event has been (cancell?ed|updated)|has (accepted|declined) this invitation|event name\s+\d+\s+minute)'
        then 'invite'
      when coalesce(reply_gist,'') = '' then null
      when reply_gist ~* '(not a fit|not the right fit|do(es)? ?n.?t fit|doesn.?t fit|we.{0,6}ll pass|we pass\M|passing on|take a pass|not interested|unable to (proceed|participate|invest)|not able to (participate|proceed)|cannot participate|unfortunately we|not for us|outside (our|the) (scope|mandate|thesis|focus)|do(es)? ?n.?t (look at|invest in)|not our (sector|space|thesis|focus)|too early for us|too late for us|we (are )?declin|regret (that|to)|will not be (able|proceeding)|decided (not to|to pass))'
        then 'pass'
      when reply_gist ~* '(interested|keen to|happy to (connect|chat|meet|discuss|review)|glad to (reconnect|connect)|let us (connect|discuss)|let.s (connect|discuss|schedule|set up)|please share|share the (mis|deck|deta|data|financ)|data ?room|send (us |me )?the deck|set up a call|schedule a call|book a (call|slot)|would love to|can we (set up|schedule)|connect us to)'
        then 'interested'
      else 'other' end as kind
      from mail_log
     where direction = 'in' and investor_id is not null
       and (reply_kind is null or reply_kind in ('other', 'invite'))
  ), saved as (
    update mail_log m set reply_kind = d.kind
      from decided d
     where m.gmail_id = d.gmail_id and d.kind is distinct from d.was
    returning 1
  )
  select jsonb_build_object('gists', n,
           'invite', count(*) filter (where kind = 'invite'), 'pass', count(*) filter (where kind = 'pass'),
           'interested', count(*) filter (where kind = 'interested'), 'other', count(*) filter (where kind = 'other'))
    into r from decided;
  return r;
end $function$;
