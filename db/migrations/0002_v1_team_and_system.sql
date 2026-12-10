-- 0002 v1 foundation: team, mailboxes, per-admin permissions, settings, run logs and the audit log.
-- Design: docs/architecture/DB-SCHEMA-DESIGN.md §5.3 modules A and I, DELIVERY-PHASES.md §7.4.
--
-- Phase 1 rule for every v1 migration: additive only. No existing table, column, function or policy
-- is changed or removed, so the sheet sync jobs, n8n and today's portals keep working unchanged.
-- New tables are empty until the Phase 2 loader fills them, and only the team can read them.

set local search_path = public;

-- ---------- Shared trigger helpers ----------

-- Who made a change: the signed-in user, else what a service sets with
-- `set local app.actor = 'agent:sender_a'`, else the API role (service_role), else the login.
-- Reads the session's role setting, not current_user, so it is right inside security-definer triggers.
create function public.current_actor() returns text
  language sql stable
  set search_path = public
as $$
  select coalesce('user:' || auth.uid()::text,
                  nullif(current_setting('app.actor', true), ''),
                  'db:' || nullif(nullif(current_setting('role', true), ''), 'none'),
                  'db:' || session_user)
$$;

-- Writes one audit_log row per real change. An update that changes nothing but bookkeeping
-- columns is not logged, so a sync that rewrites the same values adds no noise.
create function public.audit_row() returns trigger
  language plpgsql security definer
  set search_path = public
as $$
declare
  skip constant text[] := array['updated_at','synced_at','version'];
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  key_col text := coalesce(tg_argv[0], 'id');
begin
  if tg_op = 'UPDATE' and (o - skip) = (n - skip) then
    return new;
  end if;
  insert into audit_log (table_name, row_id, op, changed_by, old_row, new_row)
  values (tg_table_name, coalesce(n, o) ->> key_col, lower(tg_op), current_actor(), o, n);
  return coalesce(new, old);
end $$;

-- Raises version on every real change, for "someone else changed this" checks in the CRM.
create function public.bump_version() returns trigger
  language plpgsql
  set search_path = public
as $$
begin
  if (to_jsonb(old) - array['updated_at','synced_at','version'])
     is distinct from (to_jsonb(new) - array['updated_at','synced_at','version']) then
    new.version := old.version + 1;
    if to_jsonb(new) ? 'updated_at' then
      new := jsonb_populate_record(new, jsonb_build_object('updated_at', now()));
    end if;
  end if;
  return new;
end $$;

-- ---------- I. System ----------

create table public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  row_id      text not null,
  op          text not null check (op in ('insert','update','delete')),
  changed_by  text,
  changed_at  timestamptz not null default now(),
  old_row     jsonb,
  new_row     jsonb
);
create index audit_row on public.audit_log (table_name, row_id, changed_at desc);

-- The audit log can only grow: no one edits or deletes a row, the service role included.
create function public.audit_log_append_only() returns trigger
  language plpgsql
as $$ begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_log_no_change before update or delete on public.audit_log
  for each row execute function public.audit_log_append_only();

create table public.app_config (                -- replaces the CONFIG tab
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);
-- global_pause starts false here; CONFIG!B19 in the sheet stays the real switch until Phase 6.
insert into public.app_config (key, value, description) values
  ('global_pause',             'false', 'Stops every send. Replaces CONFIG!B19 (live from Phase 6)'),
  ('fx_usd_inr',               '100',   'INR per USD used to store money in INR crore (sign-off 9 Dec 2026)'),
  ('send_window',              '{"days": [1,2,3,4,5], "start": "09:30", "end": "18:30", "tz": "Asia/Kolkata"}',
                                        'When senders may send'),
  ('followup_gaps_days',       '[7, 14, 21]', 'Days after the first email for FU1, FU2, FU3'),
  ('safe_ceiling_per_mailbox', '120',   'Daily cap above which controls.caps_above_safe is needed');

create table public.automation_runs (           -- RUN LOG + pipeline_sync_runs + contact_sync_runs + ai_runs
  id                bigint generated always as identity primary key,
  workflow          text not null,
  n8n_execution_id  text,
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  ok                boolean,
  counts            jsonb not null default '{}',
  error             text
);
create index automation_runs_recent on public.automation_runs (workflow, started_at desc);

create table public.automation_errors (         -- ERROR LOG
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  workflow  text,
  node      text,
  message   text,
  context   jsonb,
  resolved_at timestamptz
);
create index automation_errors_recent on public.automation_errors (at desc);

-- ---------- A. Team, mailboxes and permissions ----------

create table public.team_members (              -- replaces the 5 ways of naming a team member
  id              smallint generated always as identity primary key,
  display_name    text not null unique,
  user_id         uuid unique references public.app_users(id),  -- null until they have a login
  active          boolean not null default true,
  is_super_admin  boolean not null default false,
  created_at      timestamptz not null default now()
);
create unique index one_super_admin on public.team_members (is_super_admin) where is_super_admin;

-- The super-admin flag changes only by migration, never from the app.
create function public.guard_super_admin() returns trigger
  language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (tg_op = 'INSERT' and new.is_super_admin
          or tg_op = 'UPDATE' and new.is_super_admin is distinct from old.is_super_admin
          or tg_op = 'DELETE' and old.is_super_admin) then
    raise exception 'the super admin can only be changed by a migration';
  end if;
  return coalesce(new, old);
end $$;
create trigger team_members_guard before insert or update or delete on public.team_members
  for each row execute function public.guard_super_admin();

create table public.mailboxes (                 -- replaces CONFIG OWNER_*, "MB2…MB6" and local parts
  id               smallint generated always as identity primary key,
  address          text not null unique,
  owner_id         smallint references public.team_members(id),
  provider         text check (provider in ('gmail','hostinger')),
  daily_total_cap  int check (daily_total_cap >= 0),
  daily_new_cap    int check (daily_new_cap >= 0),
  active           boolean not null default true
);

create table public.permissions (               -- the fixed catalogue
  key          text primary key,
  label        text not null,
  description  text
);
insert into public.permissions (key, label, description) values
  ('admins.manage',           'Manage admins',            'Add team members and grant or remove permissions'),
  ('controls.pause',          'Pause and resume',         'Global pause, per-workflow, per-startup and per-mailbox stops'),
  ('controls.caps',           'Change sending limits',    'Raise or lower caps up to the safe ceiling'),
  ('controls.caps_above_safe','Limits above safe ceiling','Set caps above safe_ceiling_per_mailbox'),
  ('queue.manage',            'Manage the send queue',    'Hold, release or cancel queued emails'),
  ('matching.run',            'Run matching',             'Start a rematch for a startup or investor'),
  ('visibility.manage',       'Founder visibility',       'Choose what founders see, per section or per item'),
  ('startups.onboard',        'Onboard startups',         'Create a new startup from the CRM'),
  ('records.edit',            'Edit records',             'Edit startups, investors, deals and theses in the CRM'),
  ('thesis.approve',          'Approve thesis changes',   'Apply or reject agent-suggested thesis changes');

create table public.team_permissions (          -- who may do what
  member_id       smallint not null references public.team_members(id) on delete cascade,
  permission_key  text not null references public.permissions(key),
  granted_by      smallint references public.team_members(id),
  granted_at      timestamptz not null default now(),
  primary key (member_id, permission_key)
);

-- The signed-in user's team member id, or null for founders, investors and services.
create function public.current_member_id() returns smallint
  language sql stable security definer
  set search_path = public
as $$
  select id from team_members where user_id = auth.uid() and active
$$;

-- True for the super admin, otherwise only with a matching grant.
create function public.has_permission(perm text) returns boolean
  language sql stable security definer
  set search_path = public
as $$
  select exists (
    select 1 from team_members tm
    where tm.user_id = auth.uid() and tm.active
      and (tm.is_super_admin
           or exists (select 1 from team_permissions tp
                      where tp.member_id = tm.id and tp.permission_key = perm))
  )
$$;

-- ---------- Audit triggers ----------
create trigger audit after insert or update or delete on public.team_members
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.mailboxes
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.team_permissions
  for each row execute function public.audit_row('member_id');
create trigger audit after insert or update or delete on public.app_config
  for each row execute function public.audit_row('key');

-- ---------- Access rules ----------
-- Services (n8n, the loader) use the service role, which bypasses these.
alter table public.audit_log          enable row level security;
alter table public.app_config         enable row level security;
alter table public.automation_runs    enable row level security;
alter table public.automation_errors  enable row level security;
alter table public.team_members       enable row level security;
alter table public.mailboxes          enable row level security;
alter table public.permissions        enable row level security;
alter table public.team_permissions   enable row level security;

create policy team_read on public.audit_log         for select to authenticated using (is_staff());
create policy team_read on public.app_config        for select to authenticated using (is_staff());
create policy team_read on public.automation_runs   for select to authenticated using (is_staff());
create policy team_read on public.automation_errors for select to authenticated using (is_staff());
create policy team_read on public.team_members      for select to authenticated using (is_staff());
create policy team_read on public.mailboxes         for select to authenticated using (is_staff());
create policy team_read on public.permissions       for select to authenticated using (is_staff());
create policy team_read on public.team_permissions  for select to authenticated using (is_staff());

create policy admins_manage on public.team_members for all to authenticated
  using (has_permission('admins.manage')) with check (has_permission('admins.manage'));
create policy admins_manage on public.team_permissions for all to authenticated
  using (has_permission('admins.manage')) with check (has_permission('admins.manage'));
create policy pause_controls on public.app_config for update to authenticated
  using (has_permission('controls.pause') or has_permission('controls.caps'))
  with check (has_permission('controls.pause') or has_permission('controls.caps'));
create policy mailbox_controls on public.mailboxes for update to authenticated
  using (has_permission('controls.pause') or has_permission('controls.caps'))
  with check (has_permission('controls.pause') or has_permission('controls.caps'));
