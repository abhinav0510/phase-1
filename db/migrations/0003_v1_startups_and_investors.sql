-- 0003 v1 startups and investors (design §5.3 modules B and C).
--
-- startups, investors, startup_contacts and startup_match_profile already exist and are filled by the
-- sheet sync jobs. Here they only gain new, optional columns; nothing existing changes. Where the
-- design's column clashes with today's (startups.status is an enum the syncs write), the v1 value goes
-- in a new column (lifecycle_status) and the old one is retired in Phase 2 when the loader takes over.
-- Stricter rules on these four tables (unique emails, startup_id as key) also wait for Phase 2,
-- because today's rows would fail them before the data is cleaned.

set local search_path = public;

-- ---------- B. Startups ----------

alter table public.startups
  add column owner_id             smallint references public.team_members(id),
  add column desk                 text,
  add column mailbox_id           smallint references public.mailboxes(id),
  add column raise_inr_cr         numeric(12,3),
  add column recommended_raise_cr numeric(12,3),
  add column original_amounts     jsonb not null default '{}',
  add column send_day             smallint check (send_day between 1 and 5),
  add column lifecycle_status     text check (lifecycle_status in ('onboarding','active','paused','closed')),
  add column pause_reason         text,
  add column onboarded_by         smallint references public.team_members(id),
  add column onboarded_at         timestamptz,
  add column version              int not null default 1;
comment on column public.startups.lifecycle_status is
  'v1 status (onboarding|active|paused|closed). Replaces the status enum in Phase 2.';
comment on column public.startups.original_amounts is
  '{field: {amount, currency}} when a figure was not given in INR; *_inr_cr hold the converted value.';

create table public.startup_aliases (           -- other spellings of a startup's name (replaces name_alias)
  alias       text primary key,
  startup_id  bigint not null references public.startups(id) on delete cascade
);
create index startup_aliases_startup on public.startup_aliases (startup_id);

alter table public.startup_contacts
  add column phone       text,
  add column poc_phone   text,
  add column location    text,
  add column call_remark text,
  add column is_primary  boolean not null default false;

alter table public.startup_match_profile
  add column revenue_basis     text,
  add column women             boolean,
  add column jain_sensitive    boolean,
  add column review_flags      text,
  add column reviewer_decision text,
  add column reviewer_notes    text,
  add column version           int not null default 1,
  add column updated_at        timestamptz not null default now();

create table public.startup_pitch (             -- the email copy now spread across STARTUPS columns
  startup_id             bigint primary key references public.startups(id) on delete cascade,
  highlights             text[] not null default '{}',
  memo_body              text,
  memo_html              text,
  brief_html             text,
  brief_noraise_html     text,
  blind_subject          text,
  blind_subject_noraise  text,
  blind_hook             text,
  blind_short            text,
  blind_html             text,
  blind_noraise_html     text,
  version                int not null default 1,
  updated_at             timestamptz not null default now()
);

create table public.startup_documents (         -- startup_decks + startup_mis_files + the documents sheet
  id                 bigint generated always as identity primary key,
  startup_id         bigint not null references public.startups(id) on delete cascade,
  kind               text not null check (kind in ('deck','mis','one_pager','financials','cap_table','other')),
  url                text,
  storage_path       text unique,
  drive_file_id      text,
  is_current         boolean not null default true,
  last_requested_at  timestamptz,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  check (url is not null or storage_path is not null or drive_file_id is not null)
);
create index startup_documents_startup on public.startup_documents (startup_id, kind) where is_current;

-- ---------- C. Investors ----------

alter table public.investors
  add column cold      boolean not null default false,
  add column why_line  text,
  add column version   int not null default 1;

create table public.investor_contacts (         -- the person; email and cc move off the deal row
  id            bigint generated always as identity primary key,
  investor_id   bigint not null references public.investors(id) on delete cascade,
  name          text,
  email         text not null,
  cc_emails     text[] not null default '{}',
  linkedin_url  text,
  is_primary    boolean not null default false,
  status        text not null default 'active' check (status in ('active','bounced','left','do_not_contact')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index investor_contacts_email on public.investor_contacts (lower(email));
create index investor_contacts_investor on public.investor_contacts (investor_id);

create table public.investor_criteria (         -- one thesis per firm; team, agents and portal edit this
  investor_id             bigint primary key references public.investors(id) on delete cascade,
  sector_mode             text,
  sectors_in              text[] not null default '{}',
  sectors_excluded        text[] not null default '{}',
  models_in               text[] not null default '{}',
  models_excluded         text[] not null default '{}',
  stage_min               text,
  stage_max               text,
  cheque_min_cr           numeric(10,2),
  cheque_max_cr           numeric(10,2),
  lead_max_cr             numeric(10,2),
  round_max_cr            numeric(10,2),
  arr_min_cr              numeric(10,2),
  arr_min_strict          boolean,
  revenue_required        boolean,
  original_amounts        jsonb not null default '{}',
  women_only              boolean,
  excludes_jain_sensitive boolean,
  geography_scope         text,
  thesis_summary          text,
  evidence                text,
  sources                 text,
  confidence              text check (confidence in ('LOW','MEDIUM','HIGH')),
  conflicts               text,
  status                  text,
  confirmed               text,
  review_reason           text,
  reviewer_decision       text,
  reviewer_notes          text,
  source                  text check (source in ('team','agent','investor_portal','import')),
  version                 int not null default 1,
  updated_by              uuid,
  updated_at              timestamptz not null default now(),
  check (cheque_min_cr is null or cheque_max_cr is null or cheque_min_cr <= cheque_max_cr)
);

create table public.investor_criteria_history ( -- replaces THESIS SNAPSHOT; written by trigger
  investor_id  bigint not null references public.investors(id) on delete cascade,
  version      int not null,
  snapshot     jsonb not null,
  changed_by   text,
  changed_at   timestamptz not null default now(),
  primary key (investor_id, version)
);

create function public.snapshot_criteria() returns trigger
  language plpgsql security definer
  set search_path = public
as $$
begin
  insert into investor_criteria_history (investor_id, version, snapshot, changed_by)
  values (new.investor_id, new.version, to_jsonb(new), current_actor())
  on conflict (investor_id, version) do nothing;
  return new;
end $$;

create table public.email_suppressions (        -- BOUNCES + do-not-contact, by address
  email       text primary key check (email = lower(email)),
  reason      text not null check (reason in ('bounced','do_not_contact','unsubscribed','invalid')),
  source      text,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);

-- ---------- Triggers on the new tables ----------
-- (The four existing tables get audit and version triggers in Phase 2, when the loader writes them.)
create trigger touch before update on public.investor_contacts
  for each row execute function public.touch_updated_at();
create trigger version before update on public.startup_pitch
  for each row execute function public.bump_version();
create trigger version before update on public.investor_criteria
  for each row execute function public.bump_version();
create trigger snapshot after insert or update on public.investor_criteria
  for each row execute function public.snapshot_criteria();

create trigger audit after insert or update or delete on public.startup_aliases
  for each row execute function public.audit_row('alias');
create trigger audit after insert or update or delete on public.startup_pitch
  for each row execute function public.audit_row('startup_id');
create trigger audit after insert or update or delete on public.startup_documents
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.investor_contacts
  for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.investor_criteria
  for each row execute function public.audit_row('investor_id');
create trigger audit after insert or update or delete on public.email_suppressions
  for each row execute function public.audit_row('email');

-- ---------- Access rules ----------
-- Team reads everything; edits from the CRM need records.edit (switched on in Phase 7).
-- Founder and investor access to these tables is added in Phase 3, when their screens move.
alter table public.startup_aliases            enable row level security;
alter table public.startup_pitch              enable row level security;
alter table public.startup_documents          enable row level security;
alter table public.investor_contacts          enable row level security;
alter table public.investor_criteria          enable row level security;
alter table public.investor_criteria_history  enable row level security;
alter table public.email_suppressions         enable row level security;

create policy team_read on public.startup_aliases           for select to authenticated using (is_staff());
create policy team_read on public.startup_pitch             for select to authenticated using (is_staff());
create policy team_read on public.startup_documents         for select to authenticated using (is_staff());
create policy team_read on public.investor_contacts         for select to authenticated using (is_staff());
create policy team_read on public.investor_criteria         for select to authenticated using (is_staff());
create policy team_read on public.investor_criteria_history for select to authenticated using (is_staff());
create policy team_read on public.email_suppressions        for select to authenticated using (is_staff());

create policy team_edit on public.startup_aliases   for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.startup_pitch     for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.startup_documents for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.investor_contacts for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.investor_criteria for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
create policy team_edit on public.email_suppressions for all to authenticated
  using (has_permission('records.edit')) with check (has_permission('records.edit'));
