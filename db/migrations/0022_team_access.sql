-- 0022 Team access: the super admin, and anyone they give "Manage team" (admins.manage), adds team
-- logins and chooses what each person may change. With no permissions a person can only view.
--
-- The app's server calls these with the signed-in person's id (like the CRM edit functions); each
-- checks admins.manage, records the change as theirs in the history, and refuses changes that would
-- lock the team out. The super admin keeps every permission and is changed only by a migration.

-- The shared start: allowed, and the change recorded as theirs. Returns their team member id.
create function public.team_access_begin(uid uuid) returns smallint
  language plpgsql
  set search_path = public
as $$
declare me smallint;
begin
  if uid is null or not has_permission_for(uid, 'admins.manage') then
    raise exception 'not_allowed: you need the admins.manage permission to manage team access' using errcode = '42501';
  end if;
  select id into me from team_members where user_id = uid;
  perform set_config('app.actor', 'user:' || uid::text, true);
  return me;
end $$;

-- Replace one person's permissions with exactly this list (empty = view only).
create function public.team_set_permissions(uid uuid, p_member int, p_perms text[]) returns void
  language plpgsql
  set search_path = public
as $$
declare
  me smallint := team_access_begin(uid);
  m team_members;
  wanted text[] := coalesce(p_perms, '{}');
  bad text;
begin
  select * into m from team_members where id = p_member for update;
  if not found then raise exception 'not_found: this team member no longer exists'; end if;
  if m.is_super_admin then raise exception 'invalid: the super admin always has every permission'; end if;
  if m.id = me and not ('admins.manage' = any (wanted)) then
    raise exception 'invalid: you cannot take away your own permission to manage the team';
  end if;
  select k into bad from unnest(wanted) k where not exists (select 1 from permissions p where p.key = k) limit 1;
  if bad is not null then raise exception 'invalid: there is no permission called %', bad; end if;

  delete from team_permissions where member_id = p_member and not (permission_key = any (wanted));
  insert into team_permissions (member_id, permission_key, granted_by)
    select p_member, k, me from unnest(wanted) k
  on conflict (member_id, permission_key) do nothing;
end $$;

-- Give a new team login its team record: a new team member, or an existing one that has no login
-- yet (people who already own startups or mailboxes). Then set their permissions.
create function public.team_add_member(uid uuid, p_user uuid, p_name text, p_link int, p_perms text[]) returns smallint
  language plpgsql
  set search_path = public
as $$
declare
  me smallint := team_access_begin(uid);
  m team_members;
  new_id smallint;
  name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if not exists (select 1 from app_users where id = p_user and role in ('owner', 'ops', 'deals_desk', 'angel_desk')) then
    raise exception 'invalid: this login is not a team login';
  end if;
  if exists (select 1 from team_members where user_id = p_user) then
    raise exception 'invalid: this login already belongs to someone on the team';
  end if;

  if p_link is not null then
    select * into m from team_members where id = p_link for update;
    if not found then raise exception 'not_found: this team member no longer exists'; end if;
    if m.user_id is not null then raise exception 'invalid: % already has a login', m.display_name; end if;
    update team_members set user_id = p_user, active = true where id = p_link;
    new_id := p_link;
  else
    if name is null or length(name) > 80 then raise exception 'invalid: give the person a name (up to 80 characters)'; end if;
    if exists (select 1 from team_members where lower(display_name) = lower(name)) then
      raise exception 'invalid: there is already a team member called %; pick them under "Link to" instead', name;
    end if;
    insert into team_members (display_name, user_id) values (name, p_user) returning id into new_id;
  end if;

  perform team_set_permissions(uid, new_id, p_perms);
  return new_id;
end $$;

-- Switch a person's login off (they can no longer sign in) or back on.
create function public.team_set_active(uid uuid, p_member int, p_active boolean) returns void
  language plpgsql
  set search_path = public
as $$
declare
  me smallint := team_access_begin(uid);
  m team_members;
begin
  select * into m from team_members where id = p_member for update;
  if not found then raise exception 'not_found: this team member no longer exists'; end if;
  if m.is_super_admin then raise exception 'invalid: the super admin cannot be switched off'; end if;
  if m.id = me then raise exception 'invalid: you cannot switch off your own login'; end if;
  update team_members set active = coalesce(p_active, false) where id = p_member;
  if m.user_id is not null then
    update app_users set active = coalesce(p_active, false) where id = m.user_id;
  end if;
end $$;

revoke all on function public.team_access_begin(uuid) from public, anon, authenticated;
revoke all on function public.team_set_permissions(uuid, int, text[]) from public, anon, authenticated;
revoke all on function public.team_add_member(uuid, uuid, text, int, text[]) from public, anon, authenticated;
revoke all on function public.team_set_active(uuid, int, boolean) from public, anon, authenticated;
grant execute on function public.team_set_permissions(uuid, int, text[]) to service_role;
grant execute on function public.team_add_member(uuid, uuid, text, int, text[]) to service_role;
grant execute on function public.team_set_active(uuid, int, boolean) to service_role;
