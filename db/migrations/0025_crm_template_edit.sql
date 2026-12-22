-- 0025: the team edits the email templates in the CRM (Settings → Email templates).
--
-- The sender (WF2) reads the subject and text of each template from the database copy of the
-- TEMPLATES tab on every run, so a save writes that copy and public.email_templates (what the CRM
-- shows) together. The next email uses the new text.
--
-- A wrong template stops sending or leaks an anonymous deal, so the save refuses:
--   * a {{field}} the sender doesn't fill (WF2 then stops that send), or a field written any other
--     way than {{Name}} (e.g. "{{ StartupName }}" is not filled either);
--   * a first email without {{MemoBody}} (the startup's write-up);
--   * the startup's name or deck in an anonymous (COLD_) template;
--   * a changed subject on an anonymous template: the sender always uses each startup's own
--     anonymous subject line there, so a change would do nothing;
--   * a blank subject or text.
-- Templates WF2 doesn't send (ONBOARDING_INTRO) may only use the fields they already use.
--
-- New permission templates.edit, given to everyone who may already change the sending settings
-- (controls.caps). The super admin has every permission.

insert into public.permissions (key, label, description) values
  ('templates.edit', 'Edit email templates', 'Change the subject and text of the emails the workflows send')
on conflict (key) do nothing;

insert into public.team_permissions (member_id, permission_key)
  select member_id, 'templates.edit' from public.team_permissions where permission_key = 'controls.caps'
on conflict (member_id, permission_key) do nothing;

create or replace function public.crm_set_template(uid uuid, p_key text, p_version int, p_subject text, p_body text)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  -- What WF2 fills (its tokens list), and the templates it sends.
  wf2_fields constant text[] := array['InvestorName','ContactPerson','StartupName','Sector','FundraiseAmount','Revenue',
    'Highlight1','Highlight2','Highlight3','DeckLink','SenderName','WhyLine','BlindSubject','BlindHook','BlindShort',
    'DeckLine','MemoBody'];
  wf2_templates constant text[] := array['INITIAL','INITIAL_ROUTING','FU1','FU2','FU3',
    'COLD_INITIAL','COLD_THREAD_INITIAL','COLD_FU1','COLD_FU2','COLD_FU3'];
  first_emails constant text[] := array['INITIAL','INITIAL_ROUTING','COLD_INITIAL','COLD_THREAD_INITIAL'];
  cur email_templates;
  anon boolean := p_key like 'COLD\_%';
  subj text := btrim(replace(coalesce(p_subject, ''), E'\r\n', E'\n'));
  body text := rtrim(replace(coalesce(p_body, ''), E'\r\n', E'\n'));
  allowed text[];
  used text[];
  bad text;
  r int;
  n int := 0;
begin
  perform crm_edit_begin(uid, 'templates.edit');
  select * into cur from email_templates where key = p_key for update;
  if not found then raise exception 'not_found: template %', p_key; end if;
  if cur.version <> p_version then perform crm_conflict('email_templates', p_key); end if;

  if anon then subj := btrim(coalesce(cur.subject, '')); end if;   -- the subject box is locked on screen
  if btrim(body) = '' then raise exception 'invalid: the email text cannot be empty'; end if;
  if subj = '' then raise exception 'invalid: the subject cannot be empty'; end if;
  if length(body) > 20000 then raise exception 'invalid: keep the email text under 20,000 characters'; end if;
  if length(subj) > 300 then raise exception 'invalid: keep the subject under 300 characters'; end if;
  if body ~* '<\s*(script|iframe|object|embed|form)\y' then
    raise exception 'invalid: the email text cannot contain scripts, frames or forms';
  end if;

  -- Every {{…}} must be one the sender fills, written exactly {{Name}}; no stray braces.
  allowed := case when p_key = any (wf2_templates) then wf2_fields
                  else array(select distinct m[1] from regexp_matches(coalesce(cur.subject, '') || ' ' || coalesce(cur.body_html, ''),
                                                                     '\{\{([A-Za-z0-9_]+)\}\}', 'g') m) end;
  select m[1] into bad from regexp_matches(subj || E'\n' || body, '\{\{([^}]*)\}\}', 'g') m
   where not (m[1] = any (allowed)) limit 1;
  if bad is not null then
    raise exception 'invalid: {{%}} is not a field the sender fills; use one of %', bad,
      (select string_agg('{{' || a || '}}', ', ') from unnest(allowed) a);
  end if;
  if regexp_replace(subj || E'\n' || body, '\{\{[A-Za-z0-9_]+\}\}', '', 'g') ~ '\{\{|\}\}' then
    raise exception 'invalid: a field is not closed; write fields as {{Name}}';
  end if;
  used := array(select distinct m[1] from regexp_matches(subj || E'\n' || body, '\{\{([A-Za-z0-9_]+)\}\}', 'g') m);
  if p_key = any (first_emails) and not ('MemoBody' = any (used)) then
    raise exception 'invalid: a first email must keep {{MemoBody}}, where the startup''s write-up goes';
  end if;
  if anon then
    select u into bad from unnest(used) u where u in ('StartupName', 'DeckLink', 'DeckLine') limit 1;
    if bad is not null then
      raise exception 'invalid: an anonymous email cannot use {{%}}; it must not name the startup or share the deck', bad;
    end if;
  end if;

  -- The copy the sender reads.
  if sheet.loaded('TEMPLATES') then
    for r in select * from sheet.rows_named('TEMPLATES', 'template_id', p_key) loop
      n := n + 1;
      perform sheet.put_row('TEMPLATES', r, jsonb_build_object('subject', subj, 'body', body), sheet.crm_actor());
    end loop;
    if n = 0 then
      raise exception 'not_in_sheet: % is not in the TEMPLATES tab, so the workflows would not see this change', p_key
        using errcode = 'P0001';
    end if;
  end if;

  update email_templates set subject = subj, body_html = body, updated_at = now()
   where key = p_key
  returning * into cur;
  return to_jsonb(cur);
end $$;

revoke all on function public.crm_set_template(uuid, text, int, text, text) from public, anon, authenticated;
grant execute on function public.crm_set_template(uuid, text, int, text, text) to service_role;
