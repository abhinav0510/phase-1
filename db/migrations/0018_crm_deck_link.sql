-- The CRM can change a startup's pitch deck link.
--
-- The link lives in three places, and one save changes them all:
--   * STARTUPS deck_link in the sheet copy: the master, read by WF2 and by the hourly deck sync;
--   * startup_decks: what the portals show (the hourly sync would copy it anyway);
--   * the ready-made email text in STARTUPS (memo and briefs), where the link is typed in. WF2 sends
--     that text as it is, so leaving it would keep sending the old deck.
-- If the email text has no deck link we can recognise, the save still goes through and the answer says
-- so (email_text_differs), for the person to check.

-- The Google file id in a Drive or Docs link, the way the deck sync reads it.
create function public.google_file_id(p_link text) returns text
  language sql immutable as $$
  select coalesce(
    substring(p_link from '(?:drive|docs)\.google\.com/(?:file|presentation|document|spreadsheets)/d/([A-Za-z0-9_-]{10,})'),
    substring(p_link from 'drive\.google\.com/(?:open|uc)\?(?:[^#]*&)?id=([A-Za-z0-9_-]{10,})'))
$$;

-- Replaces a deck link inside HTML: the link as typed (never the start of a longer link), and any other
-- Google link to the same file. p_new never has quotes, spaces or backslashes (checked by the caller).
create function sheet.swap_link(p_html text, p_old text, p_file_id text, p_new text) returns text
  language plpgsql immutable as $$
declare
  o text := p_html;
  esc constant text := '([][!-/:-@\\^_`{-~])';    -- punctuation, escaped so it is matched as written
  ends constant text := '(?![A-Za-z0-9_/?=%#~+-]|&amp;|&[A-Za-z0-9_]+=|[.:,;@!][A-Za-z0-9])';
  new_html constant text := replace(p_new, '&', '&amp;');
begin
  if coalesce(p_old, '') <> '' then
    o := regexp_replace(o, regexp_replace(replace(p_old, '&', '&amp;'), esc, '\\\1', 'g') || ends, new_html, 'g');
    if position('&' in p_old) > 0 then
      o := regexp_replace(o, regexp_replace(p_old, esc, '\\\1', 'g') || ends, new_html, 'g');
    end if;
  end if;
  if length(p_file_id) >= 10 then
    o := regexp_replace(o, 'https?://(?:drive|docs)\.google\.com/[^\s"''<>]*' || regexp_replace(p_file_id, esc, '\\\1', 'g') || '[^\s"''<>]*',
                        new_html, 'g');
  end if;
  return o;
end $$;
revoke all on function sheet.swap_link(text, text, text, text) from public, anon, authenticated;

-- Called by crm_update_startup only, after it has checked the person and locked the startup.
create function public.crm_set_deck_link(p_id bigint, p_name text, p_link text) returns jsonb
  language plpgsql
  set search_path = public
as $$
declare
  link constant text := btrim(coalesce(p_link, ''));
  new_id constant text := google_file_id(link);
  had startup_decks;
  old_link text; old_id text;
  row_ sheet.rows;
  vals jsonb; k text; t text;
  r int; n int := 0; differs boolean := false;
begin
  if link !~ '^https?://[!-~]+$' or link ~ '["''<>`\\]' or length(link) > 500 then
    raise exception 'invalid: the deck link must be one web address starting with http:// or https://';
  end if;
  if link ~* '.https?://' then
    raise exception 'invalid: that is two links joined together; clear the box and paste one link';
  end if;
  select * into had from startup_decks where startup_id = p_id for update;
  old_link := had.deck_link;

  if sheet.loaded('STARTUPS') then
    for r in select * from sheet.rows_named('STARTUPS', 'startup', p_name) loop
      n := n + 1;
      select * into row_ from sheet.rows where tab = 'STARTUPS' and row_no = r for update;
      old_link := btrim(coalesce(row_.cells ->> 'deck_link', ''));
      -- The sync's file id (it follows short links) belongs to the old link only if that has not changed since.
      old_id := coalesce(google_file_id(old_link), case when had.deck_link = old_link then had.drive_file_id end);
      vals := jsonb_build_object('deck_link', link);
      foreach k in array array['memo_html', 'brief_html', 'brief_noraise_html'] loop
        t := row_.cells ->> k;
        continue when coalesce(btrim(t), '') = '';
        t := sheet.swap_link(t, old_link, old_id, link);
        vals := vals || jsonb_build_object(k, t);
        -- Briefs always carry the deck; a memo often has none, and the template adds the link itself.
        differs := differs or (k <> 'memo_html' and position(replace(link, '&', '&amp;') in t) = 0);
      end loop;
      perform sheet.put_row('STARTUPS', r, vals, sheet.crm_actor());
    end loop;
    if n = 0 then
      raise exception 'not_in_sheet: % is not in the STARTUPS tab, so the workflows would not see this change', p_name
        using errcode = 'P0001';
    end if;
  end if;

  -- For a short link the hourly sync fills in where it leads.
  insert into startup_decks as d (startup_id, sheet_name, deck_link, resolved_url, drive_file_id, link_kind, synced_at)
  values (p_id, p_name, link, case when new_id is not null then link end, new_id,
          case when new_id is not null then 'google' else 'external' end, now())
  on conflict (startup_id) do update set
    deck_link = excluded.deck_link, resolved_url = excluded.resolved_url, drive_file_id = excluded.drive_file_id,
    link_kind = excluded.link_kind, synced_at = excluded.synced_at
   where d.deck_link is distinct from excluded.deck_link;

  if link is distinct from nullif(old_link, '') then
    insert into audit_log (table_name, row_id, op, changed_by, old_row, new_row)
    values ('startups', p_id::text, 'update', current_actor(),
            jsonb_build_object('deck_link', nullif(old_link, '')), jsonb_build_object('deck_link', link));
  end if;
  return jsonb_build_object('changed', link is distinct from nullif(old_link, ''), 'email_text_differs', differs);
end $$;
revoke all on function public.google_file_id(text) from public, anon, authenticated;
revoke all on function public.crm_set_deck_link(bigint, text, text) from public, anon, authenticated, service_role;

-- As in 0009, plus deck_link.
create or replace function public.crm_update_startup(uid uuid, p_id bigint, p_version int, p_changes jsonb)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  allowed constant text[] := array['lifecycle_status','pause_reason','bucket','owner_id','notes','deck_link'];
  bad text;
  cur startups;
  owner team_members;
  deck jsonb;
begin
  perform crm_edit_begin(uid, 'records.edit');
  select k into bad from jsonb_object_keys(p_changes) k where k <> all (allowed) limit 1;
  if bad is not null then raise exception 'not_editable: % cannot be changed in the CRM', bad; end if;

  select * into cur from startups where id = p_id for update;
  if not found then raise exception 'not_found: startup %', p_id; end if;
  if cur.version <> p_version then perform crm_conflict('startups', p_id::text); end if;

  if p_changes ? 'owner_id' and p_changes ->> 'owner_id' is not null then
    select * into owner from team_members where id = (p_changes ->> 'owner_id')::smallint and active;
    if not found then raise exception 'invalid: that owner is not an active team member'; end if;
  end if;
  if p_changes ->> 'lifecycle_status' = 'paused' and nullif(btrim(coalesce(p_changes ->> 'pause_reason', cur.pause_reason, '')), '') is null then
    raise exception 'invalid: give a reason when pausing a startup';
  end if;

  if p_changes ? 'deck_link' then
    deck := crm_set_deck_link(cur.id, cur.name, p_changes ->> 'deck_link');
  end if;

  update startups s set
    lifecycle_status = case when p_changes ? 'lifecycle_status' then p_changes ->> 'lifecycle_status' else s.lifecycle_status end,
    pause_reason     = case when p_changes ? 'pause_reason' then nullif(btrim(p_changes ->> 'pause_reason'), '')
                            when p_changes ->> 'lifecycle_status' = 'active' then null else s.pause_reason end,
    bucket           = case when p_changes ? 'bucket' then (p_changes ->> 'bucket')::bucket else s.bucket end,
    owner_id         = case when p_changes ? 'owner_id' then (p_changes ->> 'owner_id')::smallint else s.owner_id end,
    owner_name       = case when p_changes ? 'owner_id' then owner.display_name else s.owner_name end,
    notes            = case when p_changes ? 'notes' then nullif(p_changes ->> 'notes', '') else s.notes end,
    -- The link is not a column here, so the version is raised by hand; with other changes the trigger does it.
    version          = s.version + case when coalesce((deck ->> 'changed')::boolean, false) then 1 else 0 end
  where s.id = p_id
  returning * into cur;
  return to_jsonb(cur) || jsonb_build_object('email_text_differs', coalesce((deck ->> 'email_text_differs')::boolean, false));
end $$;
