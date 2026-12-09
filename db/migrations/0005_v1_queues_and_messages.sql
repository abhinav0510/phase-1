-- 0005 v1 work queues and messages (design §5.3 modules C, G and H).
--
-- Work queues replace DEAL_OPS, FOLLOWUP_DIARY, THESIS_ASK, ONBOARDING and LI_OUTREACH.
-- Messages add email templates and one notifications table for founders, investors and the team.

set local search_path = public;

-- ---------- C. Agent-suggested thesis changes (the team approves before they apply) ----------

create table public.thesis_change_proposals (
  id               bigint generated always as identity primary key,
  investor_id      bigint not null references public.investors(id) on delete cascade,
  source           text not null check (source in ('agent','research','reply','meeting')),
  changes          jsonb not null,               -- {field: {from, to}}
  evidence         text,
  evidence_url     text,
  deal_event_id    bigint references public.deal_events(id),
  confidence       text check (confidence in ('LOW','MEDIUM','HIGH')),
  status           text not null default 'pending'
                     check (status in ('pending','applied','rejected','superseded')),
  decided_by       smallint references public.team_members(id),
  decided_at       timestamptz,
  applied_version  int,
  created_at       timestamptz not null default now()
);
create index thesis_change_proposals_pending on public.thesis_change_proposals (investor_id)
  where status = 'pending';

-- ---------- G. Work queues ----------

create table public.doc_requests (              -- DEAL_OPS document requests + docs
  id             bigint generated always as identity primary key,
  deal_id        bigint references public.deals(id),
  startup_id     bigint not null references public.startups(id),
  investor_id    bigint references public.investors(id),
  kind           text,
  item           text not null,
  asked_on       date,
  status         text not null default 'open' check (status in ('open','chasing','sent','closed','cancelled')),
  chases         int not null default 0,
  last_chase_at  timestamptz,
  sent_on        date,
  evidence       text,
  notes          text,
  mailbox_id     smallint references public.mailboxes(id),
  thread_id      text,
  created_at     timestamptz not null default now()
);
create index doc_requests_open on public.doc_requests (startup_id) where status in ('open','chasing');

create table public.deal_triggers (             -- DEAL_OPS "tell investor X when startup Y hits Z"
  id               bigint generated always as identity primary key,
  deal_id          bigint references public.deals(id),
  startup_id       bigint not null references public.startups(id),
  investor_id      bigint not null references public.investors(id),
  metric           text not null check (metric in ('stage','arr_cr','raise_cr','lead','date','other')),
  threshold_num    numeric,
  threshold_date   date,
  threshold_stage  text,
  status           text not null default 'watching' check (status in ('watching','ready','sent','cancelled')),
  evidence         text,
  created_at       timestamptz not null default now(),
  fired_at         timestamptz
);
create index deal_triggers_watching on public.deal_triggers (startup_id) where status = 'watching';

create table public.followups (                 -- FOLLOWUP_DIARY
  id           bigint generated always as identity primary key,
  due_date     date not null,
  scope        text,
  kind         text,
  deal_id      bigint references public.deals(id),
  startup_id   bigint references public.startups(id),
  investor_id  bigint references public.investors(id),
  contact_id   bigint references public.investor_contacts(id),
  mailbox_id   smallint references public.mailboxes(id),
  thread_id    text,
  what_to_ask  text,
  context      text,
  status       text not null default 'open' check (status in ('open','done','cancelled')),
  created_at   timestamptz not null default now(),
  done_at      timestamptz,
  done_note    text
);
create index followups_due on public.followups (due_date) where status = 'open';

create table public.thesis_asks (               -- THESIS_ASK: "has your thesis changed?"
  id           bigint generated always as identity primary key,
  investor_id  bigint not null references public.investors(id),
  owner_id     smallint references public.team_members(id),
  mailbox_id   smallint references public.mailboxes(id),
  thread_id    text,
  body         text,
  status       text not null default 'queued' check (status in ('queued','sent','answered','skipped','failed')),
  send_after   date,
  sent_at      timestamptz,
  gmail_id     text unique,
  note         text,
  created_at   timestamptz not null default now()
);

create table public.thesis_ask_deals (          -- replaces the comma list deals_named
  ask_id      bigint not null references public.thesis_asks(id) on delete cascade,
  startup_id  bigint not null references public.startups(id),
  primary key (ask_id, startup_id)
);

create table public.prospects (                 -- ONBOARDING + LI_OUTREACH: investors we don't work with yet
  id               bigint generated always as identity primary key,
  channel          text not null check (channel in ('email','linkedin')),
  firm             text not null,
  contact_name     text,
  title            text,
  email            text,
  profile_url      text,
  geo              text,
  entity_type      text,
  tier             text,
  contact_status   text check (contact_status in
                     ('confirmed','derived','verified','not_listed','no_team_page','site_dead','bounced','dnc')),
  stage            text not null default 'queued' check (stage in
                     ('queued','hold','excluded','invited','accepted','sent','fu1_sent','fu2_sent','replied',
                      'meeting_requested','thesis_captured','declined','handed_over','onboarded')),
  research         jsonb not null default '{}',
  ask_fields       text[],
  owner_id         smallint references public.team_members(id),
  mailbox_id       smallint references public.mailboxes(id),
  thread_id        text,
  first_sent_at    timestamptz,
  replied_at       timestamptz,
  next_action      text,
  next_action_due  date,
  investor_id      bigint references public.investors(id),   -- set once onboarded
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index prospects_email on public.prospects (lower(email)) where email is not null;
create unique index prospects_profile on public.prospects (profile_url) where profile_url is not null;

create table public.prospect_messages (         -- prospect emails; same outbox rules as deal_messages
  id               bigint generated always as identity primary key,
  prospect_id      bigint not null references public.prospects(id) on delete cascade,
  step             text not null check (step in ('initial','fu1','fu2','reply','manual')),
  subject          text,
  body_html        text,
  scheduled_for    date,
  status           text not null default 'queued' check (status in
                     ('queued','held','claimed','sent','failed','skipped','cancelled')),
  idempotency_key  text not null unique,
  claimed_at       timestamptz,
  sent_at          timestamptz,
  mailbox_id       smallint references public.mailboxes(id),
  gmail_id         text unique,
  thread_id        text,
  error            text,
  created_at       timestamptz not null default now()
);
create index prospect_messages_due on public.prospect_messages (scheduled_for) where status = 'queued';

-- ---------- H. Messages ----------

create table public.email_templates (           -- TEMPLATES
  key         text primary key,
  subject     text,
  body_html   text,
  notes       text,
  version     int not null default 1,
  updated_at  timestamptz not null default now()
);

create table public.notifications (             -- one bell for everyone; replaces investor_notifications
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.app_users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  link        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  emailed_at  timestamptz
);
create index notifications_unread on public.notifications (user_id, created_at desc) where read_at is null;

-- chat_threads gains its keys. NOT VALID: new rows are checked now; existing rows are checked
-- (VALIDATE CONSTRAINT) in Phase 2 after the data is cleaned.
alter table public.chat_threads
  add constraint chat_threads_startup_fk  foreign key (startup_id)  references public.startups(id)  not valid,
  add constraint chat_threads_investor_fk foreign key (investor_id) references public.investors(id) not valid;

-- ---------- Triggers ----------
create trigger touch before update on public.prospects
  for each row execute function public.touch_updated_at();
create trigger version before update on public.email_templates
  for each row execute function public.bump_version();

create trigger audit after insert or update or delete on public.thesis_change_proposals
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.doc_requests
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.deal_triggers
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.followups
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.thesis_asks
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.prospects
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.email_templates
  for each row execute function public.audit_row('key');

-- ---------- Access rules ----------
alter table public.thesis_change_proposals enable row level security;
alter table public.doc_requests            enable row level security;
alter table public.deal_triggers           enable row level security;
alter table public.followups               enable row level security;
alter table public.thesis_asks             enable row level security;
alter table public.thesis_ask_deals        enable row level security;
alter table public.prospects               enable row level security;
alter table public.prospect_messages       enable row level security;
alter table public.email_templates         enable row level security;
alter table public.notifications           enable row level security;

create policy team_read on public.thesis_change_proposals for select to authenticated using (is_staff());
create policy team_read on public.doc_requests            for select to authenticated using (is_staff());
create policy team_read on public.deal_triggers           for select to authenticated using (is_staff());
create policy team_read on public.followups               for select to authenticated using (is_staff());
create policy team_read on public.thesis_asks             for select to authenticated using (is_staff());
create policy team_read on public.thesis_ask_deals        for select to authenticated using (is_staff());
create policy team_read on public.prospects               for select to authenticated using (is_staff());
create policy team_read on public.prospect_messages       for select to authenticated using (is_staff());
create policy team_read on public.email_templates         for select to authenticated using (is_staff());

create policy thesis_approve on public.thesis_change_proposals for update to authenticated
  using (has_permission('thesis.approve')) with check (has_permission('thesis.approve'));
create policy team_edit on public.doc_requests for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.deal_triggers for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.followups for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.prospects for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy queue_manage on public.prospect_messages for update to authenticated
  using (has_permission('queue.manage')) with check (has_permission('queue.manage'));
create policy team_edit on public.email_templates for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));

-- Everyone sees and marks read only their own notifications.
create policy own_read on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy own_mark_read on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
