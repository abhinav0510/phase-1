-- 0028: a CRM save that changes a startup's stage sets its portal status straight away.
--
-- The portal status (live / blocked) was only set by the hourly SYNC-BOOK workflow, from the
-- STARTUPS "active" cell: Yes -> live, No -> blocked. A CRM save writes that cell at once (Yes only
-- for active, see sheet.mirror_startup in 0011), so a startup made active showed "blocked in
-- portal" for up to an hour. The save now sets the same status itself; SYNC-BOOK then agrees.
-- Only a change of stage touches the status. Otherwise the function is as in 0018.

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
    -- The portal status, as SYNC-BOOK sets it from the active cell this save writes (Yes only for active).
    status           = case when p_changes ? 'lifecycle_status' and p_changes ->> 'lifecycle_status' is distinct from s.lifecycle_status
                            then (case when p_changes ->> 'lifecycle_status' = 'active' then 'live' else 'blocked' end)::startup_status
                            else s.status end,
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
