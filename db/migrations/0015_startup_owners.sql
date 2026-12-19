-- Who can own a startup. Some team members only sign in to the CRM: they have no sending mailbox, so a
-- startup given to them would never be shared. They are marked owns_startups = false, and the CRM's two
-- functions (edit a startup, onboard a startup) are refused if they try to make one an owner.
-- Additive: every existing team member stays an owner, and loader and workflow writes are not checked.

alter table public.team_members add column owns_startups boolean not null default true;
comment on column public.team_members.owns_startups is 'Can be picked as a startup''s owner (has a sending mailbox)';

create function public.check_startup_owner() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from team_members where id = new.owner_id and not owns_startups) then
    raise exception 'invalid: that person has no sending mailbox, so they cannot own a startup';
  end if;
  return new;
end $$;
revoke all on function public.check_startup_owner() from public, anon, authenticated;

-- crm_edit_begin sets app.crm_edit for the CRM's own changes only.
create trigger owner_can_own_insert before insert on public.startups
  for each row when (current_setting('app.crm_edit', true) = 'on' and new.owner_id is not null)
  execute function public.check_startup_owner();
create trigger owner_can_own_update before update on public.startups
  for each row when (current_setting('app.crm_edit', true) = 'on' and new.owner_id is not null
                     and new.owner_id is distinct from old.owner_id)
  execute function public.check_startup_owner();
