-- Editing the email templates in the CRM (0025). Run after ci_seed.sql.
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
create function pg_temp.v(k text) returns int language sql as $$ select version from email_templates where key = k $$;
create function pg_temp.cell(r int, c text) returns text language sql as $$
  select cells ->> c from sheet.rows where tab = 'TEMPLATES' and row_no = r $$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'tpl-editor@example.test'),
  ('00000000-0000-4000-8000-0000000000c2', 'tpl-viewer@example.test');
insert into public.app_users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-0000000000c1', 'tpl-editor@example.test', 'Template Editor', 'owner'),
  ('00000000-0000-4000-8000-0000000000c2', 'tpl-viewer@example.test', 'Template Viewer', 'owner');
insert into public.team_members (display_name, user_id, is_super_admin) values
  ('Template Editor', '00000000-0000-4000-8000-0000000000c1', false),
  ('Template Viewer', '00000000-0000-4000-8000-0000000000c2', false);
insert into public.team_permissions (member_id, permission_key)
  select id, 'templates.edit' from team_members where display_name = 'Template Editor';
update app_config set value = 'true' where key = 'crm_editing';

create temp table t as select '00000000-0000-4000-8000-0000000000c1'::uuid ed, '00000000-0000-4000-8000-0000000000c2'::uuid viewer;

-- 0. The permission exists and is in the catalogue.
select pg_temp.check(exists (select 1 from permissions where key = 'templates.edit'), 'templates.edit is a permission');

insert into email_templates (key, subject, body_html) values
  ('INITIAL', '{{StartupName}} | {{Sector}}', E'Hi {{ContactPerson}},\n\n{{MemoBody}}\n{{DeckLine}}'),
  ('COLD_INITIAL', '{{BlindSubject}}', E'Hi {{ContactPerson}},\n\n{{MemoBody}}'),
  ('FU1', 'Following up on {{StartupName}}', 'Hi {{ContactPerson}}'),
  ('ONBOARDING_INTRO', 'Hello {{Firm}}', '<p>Hi {{FirstName}}</p>')
on conflict (key) do update set subject = excluded.subject, body_html = excluded.body_html;

-- 1. Before the shift (no copy loaded) a save changes the CRM's table only.
select crm_set_template((select ed from t), 'FU1', pg_temp.v('FU1'), 'Re: {{StartupName}}', E'Hi {{ContactPerson}},\r\nAny news?  ');
select pg_temp.check((select subject = 'Re: {{StartupName}}' and body_html = E'Hi {{ContactPerson}},\nAny news?' from email_templates where key = 'FU1'),
  'saved, with Windows line ends and trailing spaces tidied');
select pg_temp.check((select count(*) from sheet.changes) = 0, 'no copy loaded: nothing written to it');

-- 2. A made-up copy.
insert into sheet.tabs (name, headers) values ('TEMPLATES', array['template_id','subject','body','active']);
insert into sheet.rows (tab, row_no, cells) values
  ('TEMPLATES', 2, '{"template_id":"INITIAL","subject":"{{StartupName}} | {{Sector}}","body":"old","active":"Yes"}'),
  ('TEMPLATES', 3, '{"template_id":"COLD_INITIAL","subject":"{{BlindSubject}}","body":"old cold","active":"Yes"}'),
  ('TEMPLATES', 4, '{"template_id":"ONBOARDING_INTRO","subject":"Hello {{Firm}}","body":"<p>Hi {{FirstName}}</p>","active":"Yes"}');

select crm_set_template((select ed from t), 'INITIAL', pg_temp.v('INITIAL'), '{{StartupName}} | Raising {{FundraiseAmount}}',
  E'Hi {{ContactPerson}},\n\n{{WhyLine}}\n\n{{MemoBody}}\n{{DeckLine}}\nThanks');
select pg_temp.check(pg_temp.cell(2, 'subject') = '{{StartupName}} | Raising {{FundraiseAmount}}', 'the subject reaches the copy the sender reads');
select pg_temp.check(pg_temp.cell(2, 'body') like '%{{WhyLine}}%Thanks', 'the text reaches the copy');
select pg_temp.check(pg_temp.cell(2, 'active') = 'Yes', 'other cells are left alone');
select pg_temp.check((select updated_by from sheet.rows where tab = 'TEMPLATES' and row_no = 2) = 'crm:user:00000000-0000-4000-8000-0000000000c1', 'the copy records who changed it');
select pg_temp.check((select body_html like '%Thanks' from email_templates where key = 'INITIAL'), 'the CRM table has it too');
select pg_temp.check(exists (select 1 from audit_log where table_name = 'email_templates' and row_id = 'INITIAL' and op = 'update'
                             and changed_by = 'user:00000000-0000-4000-8000-0000000000c1'), 'the change is in the history');

-- 3. Refused changes.
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''{{MemoBody}}'')', (select viewer from t), pg_temp.v('INITIAL')), 'not_allowed:');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''{{MemoBody}}'')', (select ed from t), pg_temp.v('INITIAL') - 1), 'conflict:');
select pg_temp.must_fail(format('select crm_set_template(%L, ''NOPE'', 1, ''x'', ''y'')', (select ed from t)), 'not_found:');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''Hi {{Startup}} {{MemoBody}}'')', (select ed from t), pg_temp.v('INITIAL')), 'invalid: {{Startup}} is not a field');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''Hi {{ StartupName }} {{MemoBody}}'')', (select ed from t), pg_temp.v('INITIAL')), 'invalid: {{ StartupName }} is not a field');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''Hi {{StartupName} {{MemoBody}}'')', (select ed from t), pg_temp.v('INITIAL')), 'invalid:');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''Hi {{StartupName}}'')', (select ed from t), pg_temp.v('INITIAL')), 'invalid: a first email must keep {{MemoBody}}');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''  '', ''{{MemoBody}}'')', (select ed from t), pg_temp.v('INITIAL')), 'invalid: the subject cannot be empty');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', '' '')', (select ed from t), pg_temp.v('INITIAL')), 'invalid: the email text cannot be empty');
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''{{MemoBody}}<script>x</script>'')', (select ed from t), pg_temp.v('INITIAL')), 'invalid: the email text cannot contain scripts');
select pg_temp.must_fail(format('select crm_set_template(%L, ''COLD_INITIAL'', %s, ''x'', ''About {{StartupName}} {{MemoBody}}'')', (select ed from t), pg_temp.v('COLD_INITIAL')), 'invalid: an anonymous email cannot use {{StartupName}}');
select pg_temp.must_fail(format('select crm_set_template(%L, ''COLD_INITIAL'', %s, ''x'', ''{{MemoBody}} {{DeckLine}}'')', (select ed from t), pg_temp.v('COLD_INITIAL')), 'invalid: an anonymous email cannot use {{DeckLine}}');
select pg_temp.must_fail(format('select crm_set_template(%L, ''ONBOARDING_INTRO'', %s, ''Hello {{Firm}}'', ''Hi {{StartupName}}'')', (select ed from t), pg_temp.v('ONBOARDING_INTRO')), 'invalid: {{StartupName}} is not a field');
select pg_temp.check(pg_temp.cell(2, 'body') like '%Thanks', 'refused changes wrote nothing');

-- 4. An anonymous template keeps its subject; its text changes.
select crm_set_template((select ed from t), 'COLD_INITIAL', pg_temp.v('COLD_INITIAL'), 'Ignored subject', E'Hello {{ContactPerson}},\n{{MemoBody}}');
select pg_temp.check(pg_temp.cell(3, 'subject') = '{{BlindSubject}}' and pg_temp.cell(3, 'body') like 'Hello%', 'anonymous subject kept, text saved');
select crm_set_template((select ed from t), 'ONBOARDING_INTRO', pg_temp.v('ONBOARDING_INTRO'), 'Hello {{Firm}}!', '<p>Dear {{FirstName}}</p>');
select pg_temp.check(pg_temp.cell(4, 'body') = '<p>Dear {{FirstName}}</p>', 'a template outside WF2 can use its own fields');

-- 5. A template missing from the copy is refused (the sender would never see it).
select pg_temp.must_fail(format('select crm_set_template(%L, ''FU1'', %s, ''x'', ''y'')', (select ed from t), pg_temp.v('FU1')), 'not_in_sheet:');

-- 6. Editing off: refused.
update app_config set value = 'false' where key = 'crm_editing';
select pg_temp.must_fail(format('select crm_set_template(%L, ''INITIAL'', %s, ''x'', ''{{MemoBody}}'')', (select ed from t), pg_temp.v('INITIAL')), 'editing_off:');

-- 7. Only the service role may run it.
select pg_temp.check(not has_function_privilege('authenticated', 'public.crm_set_template(uuid, text, int, text, text)', 'execute'), 'signed-in users cannot run it');
select pg_temp.check(has_function_privilege('service_role', 'public.crm_set_template(uuid, text, int, text, text)', 'execute'), 'the app can run it');

rollback;
\echo CRM template edit checks passed
