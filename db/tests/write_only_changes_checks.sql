-- Checks 0017: the deals sync and the reply sorter write only what changed. Rolls back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.must_fail(q text, what text) returns void language plpgsql as $$
declare failed boolean := false;
begin
  begin execute q; exception when others then failed := true; end;
  if not failed then raise exception 'FAILED, should be refused: %', what; end if;
end $$;

delete from pipeline_deals;
create function pg_temp.batch(at timestamptz, variadic parts text[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('deal_id', split_part(p, ':', 1), 'row_no', 2, 'startup', 'Demo Startup',
    'deal_status', nullif(split_part(p, ':', 2), ''), 'investor_domains', '[]'::jsonb, 'synced_at', at)) from unnest(parts) p $$;

-- 1. Deals sync.
select pg_temp.check(sync_pipeline_rows(pg_temp.batch('2027-01-01 10:00+00', 'T1:open', 'T2:open', 'T3:open', 'T4:')) = 4, 'new deals saved');
select pg_temp.check(sync_pipeline_rows(pg_temp.batch('2027-01-01 10:15+00', 'T1:open', 'T2:open', 'T3:open', 'T4:')) = 0, 'unchanged deals not written');
select pg_temp.check((select bool_and(synced_at = '2027-01-01 10:00+00') from pipeline_deals), 'unchanged deals keep their stamp');
select pg_temp.check((select count(*) from prune_pipeline_rows(array['T1','T2','T3','T4'], '2027-01-01 10:15+00')) = 0
                     and (select count(*) from pipeline_deals) = 4, 'unchanged deals are never removed');
select pg_temp.check(sync_pipeline_rows(pg_temp.batch('2027-01-01 10:30+00', 'T1:', 'T4:passed', 'T5:open')) = 3, 'cleared, filled and new saved');
select pg_temp.check((select deal_status is null from pipeline_deals where deal_id = 'T1')
                     and (select deal_status = 'passed' from pipeline_deals where deal_id = 'T4'), 'values match the sync');
select pg_temp.check((select array_agg(x) from prune_pipeline_rows(array['T1','T2','T4','T5'], '2027-01-01 10:30+00') x) = array['T3'], 'only the missing deal removed');
select pg_temp.check((select count(*) from prune_pipeline_rows(array['T1','T2','T4'], '2027-01-01 10:20+00')) = 0, 'a later sync''s new deal is left alone');
select pg_temp.must_fail($$select prune_pipeline_rows(array['T1'], '2027-01-02')$$, 'removing more than half the deals');
select pg_temp.must_fail($$select prune_pipeline_rows('{}', '2027-01-02')$$, 'an empty list');
select pg_temp.must_fail($$select sync_pipeline_rows('{}')$$, 'a batch that is not a list');
select pg_temp.check(not has_function_privilege('anon', 'sync_pipeline_rows(jsonb)', 'execute')
                     and not has_function_privilege('authenticated', 'prune_pipeline_rows(text[],timestamptz)', 'execute')
                     and has_function_privilege('service_role', 'prune_pipeline_rows(text[],timestamptz)', 'execute'), 'only the server may run them');

-- 2. Reply sorter.
insert into investors (name) values ('Zz Reply Checks Fund');
insert into mail_log (gmail_id, direction, investor_id, subject, snippet)
select 'zz-' || k, 'in', (select id from investors where name = 'Zz Reply Checks Fund'), subj, snip
  from (values ('pass', 'Re: deck', 'Thanks, this is not a fit for us.'), ('int', 'Re: deck', 'We are keen to learn more.'),
               ('inv', 'Accepted: intro call', 'See you there'), ('oth', 'Re: deck', 'Noted, thanks.')) v(k, subj, snip);
select digest_replies();
select pg_temp.check((select string_agg(gmail_id || '=' || coalesce(reply_kind, '-'), ' ' order by gmail_id) from mail_log where gmail_id like 'zz-%')
                     = 'zz-int=interested zz-inv=invite zz-oth=other zz-pass=pass', 'replies sorted');
create temp table before as select gmail_id, ctid as place from mail_log;
select digest_replies();
select pg_temp.check((select bool_and(m.ctid = b.place) from mail_log m join before b using (gmail_id)), 'a second run writes nothing');

select 'Write-only-changes checks passed' as result;
rollback;
