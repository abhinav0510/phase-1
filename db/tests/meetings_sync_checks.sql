-- Checks 0019: new calendar events become meetings, and our own addresses never pick the investor. Rolls back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;

insert into startups (id, name) overriding system value values (880000001, 'Zzdemo Startup One');
insert into investors (id, name, email, cc_email) overriding system value values
  (880000001, 'Zzdemo Capital', 'partner@zzdemo-capital.test', null),
  (880000002, 'Zzother Ventures', 'hello@zzother.test', 'teammate@sidanaventures.com');
insert into cal_events (ical_uid, summary, start_at, status, attendees) values
  ('t-soon', 'Zzdemo Startup One <> call', now() + interval '1 day', 'confirmed', 'teammate@sidanaventures.com,partner@zzdemo-capital.test'),
  ('t-team', 'Weekly desk review', now() + interval '1 day', 'confirmed', 'teammate@sidanaventures.com,someone@zzunknown.test'),
  ('t-old', 'Zzdemo Startup One <> call', now() - interval '60 days', 'confirmed', 'partner@zzdemo-capital.test');

select resolve_meetings();
select pg_temp.check((select startup_id = 880000001 and investor_id = 880000001 and in_book and held is null from meetings where ical_uid = 't-soon'),
                     'a new event becomes a meeting with its startup and investor');
select pg_temp.check(not exists (select 1 from meetings where ical_uid = 't-team'), 'a teammate''s address does not make an investor meeting');
select pg_temp.check(not exists (select 1 from meetings where investor_id = 880000002), 'no meeting for the investor with a teammate in CC');
select pg_temp.check((select count(*) = 1 from v_investor_email where investor_id = 880000002), 'that investor''s own address still counts');
select pg_temp.check(not exists (select 1 from meetings where ical_uid = 't-old'), 'old events are left alone');

update cal_events set start_at = now() + interval '3 days' where ical_uid = 't-soon';
select resolve_meetings();
select pg_temp.check((select count(*) = 1 and min(scheduled_at) > now() + interval '2 days' from meetings where ical_uid = 't-soon'),
                     'a moved event moves its meeting');
update cal_events set status = 'cancelled' where ical_uid = 't-soon';
select resolve_meetings();
select pg_temp.check((select held is false from meetings where ical_uid = 't-soon'), 'a cancelled event marks its meeting as not held');
select pg_temp.check((select 'statement_timeout=60s' = any(proconfig) from pg_proc where oid = 'public.resolve_meetings'::regproc), 'the API allows it 60 seconds');
rollback;
