-- Checks for 0007 (shared number functions) against fixed sample data with numbers worked out by
-- hand from docs/architecture/METRIC-DICTIONARY.md. One transaction, rolled back.
--
--   psql "$REHEARSAL_URL" -X -v ON_ERROR_STOP=1 -f db/tests/v1_shared_numbers_checks.sql
--
-- Sample: one startup (a real founder's, so access can be tested) and five new investor firms.
--
--   Deal  Status    Last contact  First email  Reply                    Meetings
--   A     meeting   5 days ago    sent         interested               held 20 days ago; scheduled in 3 days
--   B     replied   90 days ago   sent         out-of-office only       held 10 days ago
--   C     passed    2 days ago    sent         real reply, then passed  -
--   D     planned   -             not sent     -                        -
--   E     active    1 day ago     sent         -                        held 30 and 15 days ago; scheduled in 7 days
--
--   Expected for the startup (team view):
--     investors shared with 4 (A B C E)    active deals 2 (A E; B is older than 60 days)
--     replies 2 (A C; B's out-of-office does not count)
--     scheduled meetings 2 (A, E upcoming)  meetings held 4 (A, B, E, E)
--     second meetings 3 (A upcoming, E's second held, E upcoming)

\set QUIET on
begin;
set local client_min_messages = notice;

create temp table fx (k text primary key, id bigint);
grant select on fx to authenticated;

do $$
declare
  sid bigint; fid uuid; other uuid; mid smallint; did bigint; iid bigint; n text;
  spec record;
begin
  select a.startup_id, a.id into sid, fid from app_users a
   where a.role = 'founder' and a.startup_id is not null and a.active order by a.created_at limit 1;
  if sid is null then raise exception 'no founder login with a startup in this copy'; end if;
  select a.id into other from app_users a
   where a.role = 'founder' and a.startup_id is distinct from sid and a.active order by a.created_at limit 1;
  insert into fx values ('startup', sid);
  insert into team_members (display_name) values ('zz Owner') returning id into mid;
  insert into fx values ('owner', mid);
  create temp table fx_users as select fid as founder, other as other_founder,
    (select id from app_users where role = 'owner' and active order by created_at limit 1) as team;
  grant select on fx_users to authenticated;

  for spec in select * from (values
      ('A', 'meeting',  5,    true,  'interested'),
      ('B', 'replied',  90,   true,  'out_of_office'),
      ('C', 'passed',   2,    true,  'pass'),
      ('D', 'planned',  null, false, null),
      ('E', 'active',   1,    true,  null)) v(k, st, ago, sent, reply)
  loop
    n := 'zz Firm ' || spec.k;
    insert into investors (name) values (n) returning id into iid;
    insert into deals (deal_code, startup_id, investor_id, owner_id, status, first_shared_at, last_contact_at, next_due)
    values ('ZZ-' || spec.k, sid, iid, mid, spec.st,
            case when spec.sent then now() - make_interval(days => coalesce(spec.ago, 0)) end,
            case when spec.ago is not null then now() - make_interval(days => spec.ago) end,
            case when spec.k = 'D' then ist_today() - 1 end)
    returning id into did;
    insert into fx values ('inv_' || spec.k, iid), ('deal_' || spec.k, did);
    if spec.sent then
      insert into deal_messages (deal_id, step, status, sent_at, idempotency_key)
      values (did, 'initial', 'sent', now(), did || ':initial');
    else
      insert into deal_messages (deal_id, step, status, scheduled_for, idempotency_key)
      values (did, 'initial', 'queued', ist_today() + 1, did || ':initial');
    end if;
    if spec.reply is not null then
      insert into deal_events (deal_id, startup_id, investor_id, kind, payload)
      values (did, 0, 0, 'reply', jsonb_build_object('reply_kind', spec.reply));
    end if;
    if spec.k = 'C' then
      insert into deal_events (deal_id, startup_id, investor_id, kind) values (did, 0, 0, 'passed');
    end if;
  end loop;

  insert into meetings (startup_id, investor_id, deal_id, scheduled_at, status) values
    (sid, (select id from fx where k = 'inv_A'), (select id from fx where k = 'deal_A'), now() - interval '20 days', 'held'),
    (sid, (select id from fx where k = 'inv_A'), (select id from fx where k = 'deal_A'), now() + interval '3 days',  'scheduled'),
    (sid, (select id from fx where k = 'inv_B'), (select id from fx where k = 'deal_B'), now() - interval '10 days', 'held'),
    (sid, (select id from fx where k = 'inv_E'), (select id from fx where k = 'deal_E'), now() - interval '30 days', 'held'),
    (sid, (select id from fx where k = 'inv_E'), (select id from fx where k = 'deal_E'), now() - interval '15 days', 'held'),
    (sid, (select id from fx where k = 'inv_E'), (select id from fx where k = 'deal_E'), now() + interval '7 days',  'scheduled');
end $$;

create function pg_temp.expect(label text, got jsonb, want jsonb) returns void language plpgsql as $$
declare k text;
begin
  for k in select jsonb_object_keys(want) loop
    if (got -> k) is distinct from (want -> k) then
      raise exception '% — % is %, expected %', label, k, got -> k, want -> k;
    end if;
  end loop;
end $$;

-- 1. Team view: every number from the table above.
do $$
declare sid bigint := (select id from fx where k = 'startup');
begin
  perform pg_temp.expect('team view', startup_summary(sid),
    '{"investors_shared_with":4,"active_deals":2,"replies":2,"scheduled_meetings":2,"meetings_held":4,"second_meetings":3}');
  raise notice 'ok  1  startup_summary (team): shared 4, active 2, replies 2, scheduled 2, held 4, second 3';
end $$;

-- 2. startup_meetings agrees with the summary and marks the right meetings.
do $$
declare sid bigint := (select id from fx where k = 'startup'); n int;
begin
  select count(*) into n from startup_meetings(sid);
  if n <> 6 then raise exception 'expected 6 meetings, got %', n; end if;
  select count(*) into n from startup_meetings(sid) where is_second and status = 'held';
  if n <> 1 then raise exception 'expected 1 held second meeting (E), got %', n; end if;
  if exists (select 1 from startup_meetings(sid) where investor_id = (select id from fx where k = 'inv_B') and is_second) then
    raise exception 'B''s only meeting was counted as a second meeting';
  end if;
  raise notice 'ok  2  startup_meetings: 6 meetings, second meetings marked correctly, a first meeting is not second';
end $$;

-- 3. Founder view: defaults hide nothing that is counted; then hiding firm E changes every number.
do $$
declare sid bigint := (select id from fx where k = 'startup');
begin
  perform pg_temp.expect('founder view (defaults)', startup_summary(sid, 'founder'),
    '{"view":"founder","investors_shared_with":4,"active_deals":2,"replies":2,"scheduled_meetings":2,"meetings_held":4,"second_meetings":3}');
  insert into founder_hidden_items (startup_id, item_type, item_id) values (sid, 'investor', (select id from fx where k = 'inv_E'));
  perform pg_temp.expect('founder view (E hidden)', startup_summary(sid, 'founder'),
    '{"investors_shared_with":3,"active_deals":1,"replies":2,"scheduled_meetings":1,"meetings_held":2,"second_meetings":1}');
  perform pg_temp.expect('team view (E hidden from founder only)', startup_summary(sid),
    '{"investors_shared_with":4,"second_meetings":3}');
  raise notice 'ok  3  founder view: hiding one firm removes it from every founder number, not the team''s';
end $$;

-- 4. Hidden sections: counts and firm names.
do $$
declare sid bigint := (select id from fx where k = 'startup'); s jsonb;
begin
  insert into startup_visibility (startup_id, section_key, visible) values (sid, 'counts', false), (sid, 'firm_names', false);
  s := startup_summary(sid, 'founder');
  if s ->> 'counts_hidden' is distinct from 'true' or s ? 'active_deals' then
    raise exception 'counts should be hidden, got %', s;
  end if;
  if exists (select 1 from startup_meetings(sid, 'founder') where investor_name is not null) then
    raise exception 'firm names shown although hidden';
  end if;
  if not exists (select 1 from startup_meetings(sid) where investor_name is not null) then
    raise exception 'team view lost firm names';
  end if;
  delete from startup_visibility where startup_id = sid;
  delete from founder_hidden_items where startup_id = sid;
  raise notice 'ok  4  hidden sections: counts and firm names never leave the database for the founder';
end $$;

-- 5. investor_summary for firm E.
do $$
begin
  perform pg_temp.expect('investor E', investor_summary((select id from fx where k = 'inv_E')),
    '{"startups_shared":1,"active_deals":1,"replies":0,"scheduled_meetings":1,"meetings_held":2,"second_meetings":2}');
  raise notice 'ok  5  investor_summary: firm E has 2 held, 1 upcoming, 2 second meetings';
end $$;

-- 6. deal_board: days since contact, overdue, next email due.
do $$
declare r record;
begin
  select * into r from deal_board() where deal_code = 'ZZ-A';
  if r.days_since_contact <> 5 or not r.is_active or not r.replied then raise exception 'deal A row wrong: %', r; end if;
  select * into r from deal_board() where deal_code = 'ZZ-D';
  if r.days_overdue <> 1 or r.next_message_step <> 'initial' or r.next_message_on <> ist_today() + 1 then
    raise exception 'deal D row wrong: %', r;
  end if;
  if (select count(*) from deal_board(only_active => true) where deal_code like 'ZZ-%') <> 2 then
    raise exception 'only_active should return A and E';
  end if;
  raise notice 'ok  6  deal_board: 5 days since contact, 1 day overdue, next email shown, active filter';
end $$;

-- 7. daily_report: today's figures for the owner.
do $$
declare r record;
begin
  select * into r from daily_report() where owner_id = (select id from fx where k = 'owner');
  if (r.first_emails, r.followups, r.replies, r.passes, r.meetings_booked, r.meetings_held)
     is distinct from (4, 0, 2, 1, 0, 0) then
    raise exception 'daily report wrong: %', r;
  end if;
  raise notice 'ok  7  daily_report: 4 first emails, 2 replies (out-of-office excluded), 1 pass';
end $$;

-- 8. Changing the rule in one place changes every screen: an old reply becomes recent.
do $$
declare sid bigint := (select id from fx where k = 'startup');
begin
  update deals set last_contact_at = now() - interval '1 day' where deal_code = 'ZZ-B';
  perform pg_temp.expect('after B contact', startup_summary(sid), '{"active_deals":3}');
  if (select count(*) from deal_board(only_active => true) where deal_code like 'ZZ-%') <> 3 then
    raise exception 'deal_board disagrees with startup_summary';
  end if;
  if (investor_summary((select id from fx where k = 'inv_B')) ->> 'active_deals')::int <> 1 then
    raise exception 'investor_summary disagrees with startup_summary';
  end if;
  raise notice 'ok  8  the same active-deal rule is used by summary, board and investor view';
end $$;

-- 9–11. Who may call: a founder gets only their own startup and always the founder view.
-- Browsers cannot call these since 0029. Put the right back inside this rolled-back transaction,
-- so the rules inside the functions stay tested as the second line of defence.
grant all on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', founder, 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', founder::text, true)  -- older auth.uid() reads only this
  from fx_users \gset
do $$
declare sid bigint := (select id from fx where k = 'startup'); s jsonb; other_sid bigint;
begin
  s := startup_summary(sid, 'team');
  if s ->> 'view' <> 'founder' then raise exception 'a founder got the % view', s ->> 'view'; end if;
  select id into other_sid from startups where id <> sid order by id limit 1;
  begin
    perform startup_summary(other_sid);
    raise exception 'a founder read another startup';
  exception when insufficient_privilege then null;
  end;
  begin
    perform deal_board();
    raise exception 'a founder read the deal board';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok  9  a founder: own startup only, always the founder view, no deal board';
end $$;

reset role;
set local role anon;
do $$
begin
  perform startup_summary((select id from fx where k = 'startup'));
  raise exception 'an anonymous visitor could call startup_summary';
exception when insufficient_privilege then
  raise notice 'ok 10  anonymous visitors cannot call the functions';
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', team, 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', team::text, true)  -- older auth.uid() reads only this
  from fx_users \gset
do $$
declare s jsonb;
begin
  s := startup_summary((select id from fx where k = 'startup'), 'founder');
  if s ->> 'view' <> 'founder' then raise exception 'team "View as founder" did not give the founder view'; end if;
  perform deal_board();
  raise notice 'ok 11  the team can read the board and use "View as founder"';
end $$;

reset role;
rollback;
