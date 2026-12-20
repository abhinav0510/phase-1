-- CRM edits land in the sheet copy in the sheet's own text (0011). Run after ci_seed.sql.
-- Made-up rows only; rolled back at the end.

begin;

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'CHECK FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
create function pg_temp.must_fail(sql text, want text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'CHECK FAILED: expected "%" from: %', want, sql;
exception when others then
  if sqlerrm like 'CHECK FAILED%' or sqlerrm not like want || '%' then
    raise exception 'CHECK FAILED: wanted "%", got "%" from: %', want, sqlerrm, sql;
  end if;
end $$;
create function pg_temp.cell(t text, r int, c text) returns text language sql as $$
  select cells ->> c from sheet.rows where tab = t and row_no = r $$;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000b2', 'editor2@example.test');
insert into public.app_users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-0000000000b2', 'editor2@example.test', 'Copy Editor', 'owner');
insert into public.team_members (display_name, user_id, is_super_admin) values
  ('Copy Editor', '00000000-0000-4000-8000-0000000000b2', false),
  ('Test Owner Long Name', null, false);
insert into migration.team_alias (alias, team_member_id) select 'tol', id from team_members where display_name = 'Test Owner Long Name';
insert into public.team_permissions (member_id, permission_key)
  select id, p from public.team_members, unnest(array['records.edit','controls.caps','controls.pause']) p
   where display_name = 'Copy Editor';
insert into public.deals (deal_code, startup_id, investor_id, status)
  select 'D90001', (select id from startups where name = 'Test Startup One'), (select id from investors where name = 'Test Fund One'), 'active';
update app_config set value = 'true' where key = 'crm_editing';

create temp table t as select
  '00000000-0000-4000-8000-0000000000b2'::uuid ed,
  (select id from startups where name = 'Test Startup One') sid,
  (select id from startups where name = 'Test Startup Two') sid2,
  (select id from investors where name = 'Test Fund One') iid,
  (select id from investors where name = 'Test Fund Two') iid2;

-- 1. Before the shift (no copy loaded) edits work and touch nothing else.
select crm_update_deal((select ed from t), 'D90001', 1, '{"notes": "before"}');
select pg_temp.check((select count(*) from sheet.changes) = 0, 'no copy loaded: nothing written to it');

-- 2. A made-up copy.
insert into sheet.tabs (name, headers) values
  ('CONFIG',            array['setting','value','note']),
  ('STARTUPS',          array['startup','owner','active','pause_reason','deck_link','memo_html','brief_html','brief_noraise_html']),
  ('INVESTORS',         array['investor','contact_person','do_not_contact']),
  ('INVESTOR_CRITERIA', array['investor','status']),
  ('PIPELINE',          array['deal_id','startup','next_action','next_due','pause','notes']);
insert into sheet.rows (tab, row_no, cells) values
  ('CONFIG', 2, '{"setting":"GLOBAL_PAUSE"}'),
  ('CONFIG', 3, '{"setting":"DAILY_NEW_SENDS","value":"25"}'),
  ('CONFIG', 4, '{"setting":"OWNER_A","value":"TOL"}'),
  ('STARTUPS', 2, '{"startup":"Test Startup One","owner":"Someone","active":"Yes"}'),
  ('INVESTORS', 2, '{"investor":"Test Fund One","contact_person":"A Person"}'),
  ('INVESTORS', 3, '{"investor":"test  fund two","do_not_contact":"Yes - opted out"}'),
  ('INVESTOR_CRITERIA', 2, '{"investor":"Test Fund One","status":"STOP"}'),
  ('INVESTOR_CRITERIA', 3, '{"investor":"test  fund two","status":"DNC"}'),
  ('PIPELINE', 2, '{"deal_id":"D90001","startup":"Test Startup One","next_action":"Initial","notes":"PRIORITY"}');

-- 3. Settings → CONFIG.
select crm_set_setting((select ed from t), 'global_pause', 'true', null);
select pg_temp.check(pg_temp.cell('CONFIG', 2, 'value') = 'Yes', 'pause on writes GLOBAL_PAUSE');
select crm_set_setting((select ed from t), 'global_pause', 'false', null);
select pg_temp.check(pg_temp.cell('CONFIG', 2, 'value') is null, 'pause off clears GLOBAL_PAUSE');
select crm_set_setting((select ed from t), 'daily_new_sends_per_mailbox', '30', null);
select pg_temp.check(pg_temp.cell('CONFIG', 3, 'value') = '30', 'cap written as plain text');
select crm_set_setting((select ed from t), 'followup_gaps_days', '[3, 7, 12]', null);
select pg_temp.check((select string_agg(cells ->> 'setting' || '=' || (cells ->> 'value'), ' ' order by row_no)
                        from sheet.rows where tab = 'CONFIG' and cells ->> 'setting' like 'FU%') = 'FU1_DAYS=3 FU2_DAYS=4 FU3_DAYS=5',
  'gaps become FU1/FU2/FU3 day steps (rows added when missing)');
select crm_set_setting((select ed from t), 'manual_startups', '["Alpha", "Beta"]', null);
select pg_temp.check((select cells ->> 'value' from sheet.rows where tab = 'CONFIG' and cells ->> 'setting' = 'MANUAL_STARTUPS') = 'Alpha, Beta',
  'lists written comma-separated');
select crm_set_setting((select ed from t), 'match_cap_owner_day', '20', null);
select pg_temp.check(not exists (select 1 from sheet.rows where tab = 'CONFIG' and cells ->> 'setting' ilike '%cap%'),
  'settings WF1 hard-codes add no CONFIG row');

-- 4. Startups → STARTUPS.
select crm_update_startup((select ed from t), (select sid from t), 1,
  jsonb_build_object('lifecycle_status', 'paused', 'pause_reason', 'Founder asked', 'bucket', 'A',
                     'owner_id', (select id from team_members where display_name = 'Test Owner Long Name')));
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'active') = 'No' and pg_temp.cell('STARTUPS', 2, 'pause_reason') = 'Founder asked',
  'pausing writes active No and the reason');
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'owner') = 'TOL', 'owner written as the sheet spells it (CONFIG OWNER_x)');
select crm_update_startup((select ed from t), (select sid from t), 2, '{"lifecycle_status": "active"}');
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'active') = 'Yes' and pg_temp.cell('STARTUPS', 2, 'pause_reason') is null,
  'resuming writes Yes and clears the reason');
select crm_update_startup((select ed from t), (select sid from t), 3, '{"notes": "database only"}');
select pg_temp.check((select count(*) from sheet.changes where tab = 'STARTUPS') = 2, 'a notes-only edit does not touch the copy');
select pg_temp.must_fail(format($q$select crm_update_startup(%L, %s, 1, '{"lifecycle_status": "paused", "pause_reason": "x"}')$q$,
  (select ed from t), (select sid2 from t)), 'not_in_sheet');
select pg_temp.check((select lifecycle_status is distinct from 'paused' from startups where id = (select sid2 from t)),
  'a refused edit leaves the database unchanged');

-- 4b. The pitch deck link: the sheet copy, the portals' copy and the email text change together.
create function pg_temp.deck(p_version int, p_link text) returns jsonb language sql as $$
  select crm_update_startup((select ed from t), (select sid from t), p_version, jsonb_build_object('deck_link', p_link)) $$;
delete from startup_decks where startup_id = (select sid from t);
insert into startup_decks (startup_id, sheet_name, deck_link, resolved_url, drive_file_id, link_kind)
  select sid, 'Test Startup One', 'https://short.test/old', 'https://drive.google.com/file/d/OLDFILEID_123-4/view', 'OLDFILEID_123-4', 'google' from t;
update sheet.rows set cells = cells || jsonb_build_object(
  'deck_link', 'https://short.test/old',
  'memo_html', '<p>No deck here. <a href="https://short.test/older">Other</a> <a href="https://short.test/old.pdf">File</a></p>',
  'brief_html', '<a href="https://short.test/old">https://short.test/old</a>. Copy: https://drive.google.com/file/d/OLDFILEID_123-4/view?usp=sharing&amp;x=1',
  'brief_noraise_html', 'Deck: https://short.test/old&nbsp;<br>https://short.test/old.')
 where tab = 'STARTUPS' and row_no = 2;
select pg_temp.check((pg_temp.deck(4, '  https://drive.google.com/file/d/NEWFILEID_567-8/view?a=1&b=2 ') ->> 'email_text_differs') = 'false', 'deck link saved');
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'deck_link') = 'https://drive.google.com/file/d/NEWFILEID_567-8/view?a=1&b=2', 'deck link in the copy, trimmed');
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'brief_html') = replace('<a href="N">N</a>. Copy: N', 'N', 'https://drive.google.com/file/d/NEWFILEID_567-8/view?a=1&amp;b=2'),
  'brief: the typed link and the long link to the same file are replaced');
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'brief_noraise_html') = replace('Deck: N&nbsp;<br>N.', 'N', 'https://drive.google.com/file/d/NEWFILEID_567-8/view?a=1&amp;b=2'),
  'brief: text around the link is kept');
select pg_temp.check(pg_temp.cell('STARTUPS', 2, 'memo_html') like '%short.test/older"%short.test/old.pdf"%', 'longer links that start the same are left alone');
select pg_temp.check((select deck_link like '%NEWFILEID%' and resolved_url = deck_link and drive_file_id = 'NEWFILEID_567-8' and link_kind = 'google'
                        from startup_decks where startup_id = (select sid from t)), 'the portals'' copy changed too');
select pg_temp.check((select version from startups where id = (select sid from t)) = 5, 'a deck-only change raises the version');
select pg_temp.check((select count(*) = 1 and bool_and(changed_by = 'user:' || (select ed from t) and old_row ->> 'deck_link' = 'https://short.test/old')
                        from audit_log where table_name = 'startups' and new_row ->> 'deck_link' like '%NEWFILEID%' and new_row ->> 'name' is null), 'one history entry, with the person and the old link');
select pg_temp.check((pg_temp.deck(5, 'https://short.test/next') ->> 'email_text_differs') = 'false'
                     and pg_temp.cell('STARTUPS', 2, 'brief_html') = replace('<a href="N">N</a>. Copy: N', 'N', 'https://short.test/next'), 'a link with & is found again and replaced');
select pg_temp.check((select resolved_url is null and drive_file_id is null and link_kind = 'external' from startup_decks where startup_id = (select sid from t)),
  'a short link waits for the hourly sync');
update sheet.rows set cells = cells || '{"brief_html": "Deck: https://elsewhere.test/a"}' where tab = 'STARTUPS' and row_no = 2;
select pg_temp.check((pg_temp.deck(6, 'https://short.test/last') ->> 'email_text_differs') = 'true', 'email text with another link is reported');
select pg_temp.must_fail('select pg_temp.deck(6, ''https://short.test/x'')', 'conflict');
select pg_temp.must_fail(format('select pg_temp.deck(7, %L)', v), 'invalid')
  from unnest(array['', 'drive.google.com/x', 'javascript:alert(1)', 'https://a.test/x" onclick="y', 'https://a.test/two words', 'https://a.test/<b>', 'https://a.test/oldhttps://a.test/new']) v;
select pg_temp.must_fail(format($q$select crm_update_startup(%L, %s, 1, '{"deck_link": "https://short.test/x"}')$q$,
  (select ed from t), (select sid2 from t)), 'not_in_sheet');
select pg_temp.check(not exists (select 1 from startup_decks where startup_id = (select sid2 from t) and deck_link = 'https://short.test/x'), 'a refused deck change saves nothing');
select pg_temp.check(not has_function_privilege('service_role', 'crm_set_deck_link(bigint,text,text)', 'execute')
                     and not has_function_privilege('anon', 'crm_update_startup(uuid,bigint,int,jsonb)', 'execute'), 'the deck change only runs through crm_update_startup');

-- 5. Investors → INVESTORS and INVESTOR_CRITERIA.
select crm_update_investor((select ed from t), (select iid from t), 1, '{"do_not_contact": true, "contact_person": "B Person"}');
select pg_temp.check(pg_temp.cell('INVESTORS', 2, 'do_not_contact') = 'Yes' and pg_temp.cell('INVESTORS', 2, 'contact_person') = 'B Person',
  'do not contact and contact person written');
select crm_update_investor((select ed from t), (select iid from t), 2, '{"status": "paused"}');
select pg_temp.check(pg_temp.cell('INVESTOR_CRITERIA', 2, 'status') = 'STOP', 'paused keeps STOP (already means paused)');
select crm_update_investor((select ed from t), (select iid from t), 3, '{"status": "active"}');
select pg_temp.check(pg_temp.cell('INVESTOR_CRITERIA', 2, 'status') = 'ACTIVE', 'active writes ACTIVE');
update investors set do_not_contact = true, status = 'do_not_contact' where id = (select iid2 from t);
select pg_temp.must_fail(format($q$select crm_update_investor(%L, %s, %s, '{"do_not_contact": false}')$q$,
  (select ed from t), (select iid2 from t), (select version from investors where id = (select iid2 from t))), 'invalid');
select crm_update_investor((select ed from t), (select iid2 from t), (select version from investors where id = (select iid2 from t)),
  '{"do_not_contact": false, "status": "pending"}');
select pg_temp.check(pg_temp.cell('INVESTORS', 3, 'do_not_contact') is null and pg_temp.cell('INVESTOR_CRITERIA', 3, 'status') = 'PENDING',
  'name matched ignoring case and spaces; DNC lifted in both tabs');

-- 6. Deals → PIPELINE.
select crm_update_deal((select ed from t), 'D90001', 2,
  '{"next_action": "Follow-up 1", "next_due": "2027-01-05", "is_paused": true, "pause_reason": "Founder travelling"}');
select pg_temp.check(pg_temp.cell('PIPELINE', 2, 'next_action') = 'Follow-up 1' and pg_temp.cell('PIPELINE', 2, 'next_due') = '2027-01-05'
                     and pg_temp.cell('PIPELINE', 2, 'pause') = 'Yes' and pg_temp.cell('PIPELINE', 2, 'notes') = 'PRIORITY',
  'deal plan written in the sheet''s text; notes untouched');
select crm_update_deal((select ed from t), 'D90001', 3, '{"is_paused": false, "next_due": ""}');
select pg_temp.check(pg_temp.cell('PIPELINE', 2, 'pause') is null and pg_temp.cell('PIPELINE', 2, 'next_due') is null, 'unpause and clear date');
select pg_temp.check((select bool_and(actor like 'crm:user:%') from sheet.changes), 'every copy change names the CRM user');

select 'CRM to sheet copy checks passed' as result;
rollback;
