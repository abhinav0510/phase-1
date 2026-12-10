-- 0004 v1 matching, deals and meetings (design §5.3 modules D, E and F).
--
-- deals replaces PIPELINE, pipeline_deals, shares and replies: one row per startup × investor firm,
-- with every email in deal_messages (also the send outbox) and every change in deal_events.
-- matches, meetings and mail_log already exist; they only gain new, optional columns here.

set local search_path = public;

-- ---------- D. Matching ----------

alter table public.matches
  add column sector_fit        boolean,
  add column reason            text,
  add column criteria_version  int,
  add column profile_version   int,
  add column computed_at       timestamptz;

create table public.rematch_queue (             -- filled by triggers when a thesis or profile changes
  entity_type  text not null check (entity_type in ('investor','startup')),
  entity_id    bigint not null,
  reason       text,
  queued_at    timestamptz not null default now(),
  primary key (entity_type, entity_id)
);

-- ---------- E. Deals ----------

create table public.deals (
  id                bigint generated always as identity primary key,
  deal_code         text not null unique,                 -- keeps the sheet's 'D01087' ids
  startup_id        bigint not null references public.startups(id),
  investor_id       bigint not null references public.investors(id),
  contact_id        bigint references public.investor_contacts(id),
  owner_id          smallint references public.team_members(id),
  match_type        text,
  channel           text check (channel in ('email','linkedin','intro','portal','other')),
  mailbox_id        smallint references public.mailboxes(id),
  thread_id         text,
  status            text not null default 'planned' check (status in
                      ('planned','deferred','active','replied','interested','meeting','passed','bounced','closed')),
  current_stage     text,
  response_kind     text,
  response_text     text,
  pass_reason       text,
  committed_cr      numeric(12,3),
  original_amounts  jsonb not null default '{}',
  is_paused         boolean not null default false,
  pause_reason      text,
  next_action       text,
  next_due          date,
  notes             text,
  first_shared_at   timestamptz,
  last_contact_at   timestamptz,
  version           int not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
-- One live deal per firm per startup: a firm can't get two first emails for the same startup.
create unique index deals_one_live_per_firm on public.deals (startup_id, investor_id)
  where status not in ('closed','passed','bounced');
create index deals_due on public.deals (next_due) where not is_paused and status in ('planned','active');
create index deals_investor on public.deals (investor_id);
create index deals_owner on public.deals (owner_id);
create index deals_thread on public.deals (thread_id) where thread_id is not null;

create table public.deal_messages (             -- every email on a deal; also the send outbox
  id               bigint generated always as identity primary key,
  deal_id          bigint not null references public.deals(id) on delete cascade,
  step             text not null check (step in ('initial','fu1','fu2','fu3','reply','manual')),
  scheduled_for    date,
  status           text not null default 'queued' check (status in
                     ('queued','held','claimed','sent','failed','skipped','cancelled')),
  held_by          smallint references public.team_members(id),
  hold_reason      text,
  idempotency_key  text not null unique,          -- e.g. '<deal_id>:fu1', so nothing is sent twice
  claimed_at       timestamptz,
  claimed_by       text,
  sent_at          timestamptz,
  mailbox_id       smallint references public.mailboxes(id),
  gmail_id         text unique,
  message_id       text,
  thread_id        text,
  error            text,
  created_at       timestamptz not null default now()
);
create index deal_messages_due on public.deal_messages (scheduled_for) where status = 'queued';
create index deal_messages_deal on public.deal_messages (deal_id);

create table public.deal_events (               -- append-only timeline of a deal; pushed live to screens
  id                   bigint generated always as identity primary key,
  deal_id              bigint not null references public.deals(id) on delete cascade,
  startup_id           bigint not null,          -- copied from the deal for access rules and feeds
  investor_id          bigint not null,
  at                   timestamptz not null default now(),
  kind                 text not null check (kind in
                         ('shared','followup_sent','reply','interested','passed','meeting_booked','meeting_held',
                          'doc_requested','doc_sent','bounced','paused','resumed','status_changed','note')),
  actor                text not null default public.current_actor(),
  visible_to_founder   boolean not null default false,
  visible_to_investor  boolean not null default false,
  payload              jsonb not null default '{}'
);
create index deal_events_feed on public.deal_events (startup_id, at desc);
create index deal_events_deal on public.deal_events (deal_id, at desc);
create index deal_events_investor on public.deal_events (investor_id, at desc);

-- deal_events copies startup and investor from its deal, so they can never disagree.
create function public.deal_events_fill() returns trigger
  language plpgsql
  set search_path = public
as $$
begin
  select startup_id, investor_id into new.startup_id, new.investor_id from deals where id = new.deal_id;
  return new;
end $$;
create trigger fill before insert on public.deal_events
  for each row execute function public.deal_events_fill();

create function public.deal_events_append_only() returns trigger
  language plpgsql
as $$ begin raise exception 'deal_events is append-only: add a new event instead'; end $$;
create trigger no_change before update or delete on public.deal_events
  for each row when (pg_trigger_depth() = 0)
  execute function public.deal_events_append_only();

-- ---------- F. Meetings ----------
-- meetings absorbs portal_meetings in Phase 2. Today's columns stay; held (boolean) is replaced by
-- status, and the new values are filled by the loader.

alter table public.meetings
  add column deal_id            bigint references public.deals(id),
  add column status             text check (status in ('proposed','scheduled','held','cancelled','no_show')),
  add column duration_min       int default 30,
  add column calendar_event_id  text,
  add column created_by         uuid,
  add column updated_at         timestamptz not null default now();
create index meetings_deal on public.meetings (deal_id) where deal_id is not null;

create table public.meeting_notes (             -- replaces meeting_conclusions, linked by id
  ff_id         text primary key,                -- Fireflies transcript id
  meeting_id    bigint references public.meetings(id) on delete set null,
  title         text,
  overview      text,
  action_items  text,
  ff_url        text,
  synced_at     timestamptz not null default now()
);
create index meeting_notes_meeting on public.meeting_notes (meeting_id);

-- ---------- H. mail_log gains its deal ----------
alter table public.mail_log add column deal_id bigint references public.deals(id);
create index mail_log_deal on public.mail_log (deal_id) where deal_id is not null;

-- ---------- Triggers ----------
create trigger version before update on public.deals
  for each row execute function public.bump_version();
create trigger audit after insert or update or delete on public.deals
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.deal_messages
  for each row execute function public.audit_row();

-- ---------- Access rules ----------
-- Team reads everything. Founders and investors get their rows in Phase 3, filtered by
-- founder_can_see() (0006), when their screens move to these tables.
alter table public.rematch_queue   enable row level security;
alter table public.deals           enable row level security;
alter table public.deal_messages   enable row level security;
alter table public.deal_events     enable row level security;
alter table public.meeting_notes   enable row level security;

create policy team_read on public.rematch_queue  for select to authenticated using (is_staff());
create policy team_read on public.deals          for select to authenticated using (is_staff());
create policy team_read on public.deal_messages  for select to authenticated using (is_staff());
create policy team_read on public.deal_events    for select to authenticated using (is_staff());
create policy team_read on public.meeting_notes  for select to authenticated using (is_staff());

create policy team_edit on public.deals for update to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy queue_manage on public.deal_messages for update to authenticated
  using (has_permission('queue.manage')) with check (has_permission('queue.manage'));
create policy team_note on public.deal_events for insert to authenticated
  with check (is_staff() and kind = 'note');
create policy matching_run on public.rematch_queue for insert to authenticated
  with check (has_permission('matching.run'));

-- Live updates for the CRM board and founder dashboard (design §5.5).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.deal_events;
  end if;
end $$;
