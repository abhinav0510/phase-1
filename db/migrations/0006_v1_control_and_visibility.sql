-- 0006 v1 Control Center and founder visibility (design §5.3 modules K and L, DELIVERY-PHASES §7.1–7.2).
--
-- The tables exist from now on, but nothing reads them until their screens and the n8n switch land
-- (Phases 3–6). Until then the sheet's CONFIG tab and n8n's own switches stay in charge.

set local search_path = public;

-- ---------- K. Control Center ----------

create table public.workflow_controls (          -- one row per automation; every send function checks it
  workflow       text primary key,               -- 'sender_a', 'followups', 'reply_reader', 'matcher', ...
  label          text,
  enabled        boolean not null default true,
  paused_reason  text,
  batch_size     int check (batch_size > 0),
  schedule_note  text,
  updated_by     smallint references public.team_members(id),
  updated_at     timestamptz not null default now()
);

create table public.send_limits (                -- raise or lower deal sharing; the most specific row wins
  id               bigint generated always as identity primary key,
  scope            text not null check (scope in ('global','startup','mailbox','sender')),
  scope_id         text,                         -- startup id, mailbox id or workflow name; null for global
  daily_total_cap  int check (daily_total_cap >= 0),
  daily_new_cap    int check (daily_new_cap >= 0),
  paused           boolean not null default false,
  valid_from       date not null default current_date,
  valid_to         date,
  updated_by       smallint references public.team_members(id),
  updated_at       timestamptz not null default now(),
  unique nulls not distinct (scope, scope_id, valid_from),
  check ((scope = 'global') = (scope_id is null)),
  check (valid_to is null or valid_to >= valid_from)
);

-- Caps above the safe ceiling need their own permission.
-- Not security definer: it must see the caller's role to tell the app from a service.
create function public.check_send_limit() returns trigger
  language plpgsql
  set search_path = public
as $$
declare ceiling int := (select (value #>> '{}')::int from app_config where key = 'safe_ceiling_per_mailbox');
begin
  if current_user in ('anon', 'authenticated')
     and greatest(coalesce(new.daily_total_cap, 0), coalesce(new.daily_new_cap, 0)) > coalesce(ceiling, 0)
     and not has_permission('controls.caps_above_safe') then
    raise exception 'caps above % need the controls.caps_above_safe permission', ceiling;
  end if;
  new.updated_by := coalesce(current_member_id(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
create trigger check_cap before insert or update on public.send_limits
  for each row execute function public.check_send_limit();

-- ---------- L. Founder visibility ----------

create table public.visibility_sections (        -- the things that can be shown or hidden
  key          text primary key,
  label        text not null,
  description  text
);
insert into public.visibility_sections (key, label, description) values
  ('investor_names',  'Investor names',   'Names of the people a deal was shared with'),
  ('firm_names',      'Firm names',       'Names of the investor firms'),
  ('stages',          'Deal stages',      'Where each deal stands: shared, replied, meeting, passed'),
  ('counts',          'Counts',           'Totals on the dashboard'),
  ('meeting_details', 'Meeting details',  'Time, attendees and notes of meetings'),
  ('email_content',   'Email content',    'The text of emails sent to investors'),
  ('documents',       'Documents',        'Documents investors asked for or received'),
  ('match_reasons',   'Match reasons',    'Why an investor was matched to the startup');

create table public.visibility_template (        -- the default for every founder
  section_key  text primary key references public.visibility_sections(key),
  visible      boolean not null default true,
  updated_by   smallint references public.team_members(id),
  updated_at   timestamptz not null default now()
);
-- Agreed default (sign-off decision 4, 9 Dec 2026): everything visible except email text and match reasons.
insert into public.visibility_template (section_key, visible)
select key, key not in ('email_content','match_reasons') from public.visibility_sections;

create table public.startup_visibility (         -- per-founder override; no row = use the template
  startup_id   bigint not null references public.startups(id) on delete cascade,
  section_key  text not null references public.visibility_sections(key),
  visible      boolean not null,
  updated_by   smallint references public.team_members(id),
  updated_at   timestamptz not null default now(),
  primary key (startup_id, section_key)
);

create table public.founder_hidden_items (       -- hide one deal, investor, meeting or document from one founder
  startup_id  bigint not null references public.startups(id) on delete cascade,
  item_type   text not null check (item_type in ('deal','investor','meeting','document')),
  item_id     bigint not null,
  reason      text,
  hidden_by   smallint references public.team_members(id),
  hidden_at   timestamptz not null default now(),
  primary key (startup_id, item_type, item_id)
);

-- Can this startup's founder see a section? The per-startup override wins over the template;
-- an unknown section is hidden. Used by access rules and every founder screen function (Phase 3).
create function public.founder_can_see(sid bigint, section text) returns boolean
  language sql stable security definer
  set search_path = public
as $$
  select coalesce(
    (select visible from startup_visibility where startup_id = sid and section_key = section),
    (select visible from visibility_template where section_key = section),
    false)
$$;

-- Is one item hidden from this startup's founder?
create function public.founder_item_hidden(sid bigint, kind text, item bigint) returns boolean
  language sql stable security definer
  set search_path = public
as $$
  select exists (select 1 from founder_hidden_items
                 where startup_id = sid and item_type = kind and item_id = item)
$$;

-- "Who changed what, old → new" for the Control Center history.
create view public.control_changes with (security_invoker = true) as
  select a.changed_at, a.changed_by, a.table_name, a.row_id, a.op,
         (select jsonb_object_agg(k, jsonb_build_object('from', a.old_row -> k, 'to', a.new_row -> k))
            from jsonb_object_keys(coalesce(a.new_row, a.old_row)) k
           where (a.old_row -> k) is distinct from (a.new_row -> k)
             and k not in ('updated_at','updated_by')) as changes
    from public.audit_log a
   where a.table_name in ('app_config','workflow_controls','send_limits','mailboxes',
                          'visibility_template','startup_visibility','founder_hidden_items','team_permissions');

-- ---------- Triggers ----------
create trigger audit after insert or update or delete on public.workflow_controls
  for each row execute function public.audit_row('workflow');
create trigger audit after insert or update or delete on public.send_limits
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.visibility_template
  for each row execute function public.audit_row('section_key');
create trigger audit after insert or update or delete on public.startup_visibility
  for each row execute function public.audit_row('startup_id');
create trigger audit after insert or update or delete on public.founder_hidden_items
  for each row execute function public.audit_row('startup_id');

-- ---------- Access rules ----------
alter table public.workflow_controls     enable row level security;
alter table public.send_limits           enable row level security;
alter table public.visibility_sections   enable row level security;
alter table public.visibility_template   enable row level security;
alter table public.startup_visibility    enable row level security;
alter table public.founder_hidden_items  enable row level security;

create policy team_read on public.workflow_controls    for select to authenticated using (is_staff());
create policy team_read on public.send_limits          for select to authenticated using (is_staff());
create policy team_read on public.visibility_sections  for select to authenticated using (is_staff());
create policy team_read on public.visibility_template  for select to authenticated using (is_staff());
create policy team_read on public.startup_visibility   for select to authenticated using (is_staff());
create policy team_read on public.founder_hidden_items for select to authenticated using (is_staff());

create policy pause_controls on public.workflow_controls for update to authenticated
  using (has_permission('controls.pause')) with check (has_permission('controls.pause'));
create policy cap_controls on public.send_limits for all to authenticated
  using (has_permission('controls.caps')) with check (has_permission('controls.caps'));
create policy visibility_manage on public.visibility_template for update to authenticated
  using (has_permission('visibility.manage')) with check (has_permission('visibility.manage'));
create policy visibility_manage on public.startup_visibility for all to authenticated
  using (has_permission('visibility.manage')) with check (has_permission('visibility.manage'));
create policy visibility_manage on public.founder_hidden_items for all to authenticated
  using (has_permission('visibility.manage')) with check (has_permission('visibility.manage'));
