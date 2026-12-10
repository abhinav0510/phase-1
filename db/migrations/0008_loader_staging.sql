-- Phase 2: the places the sheet loader works in (DELIVERY-PHASES §4, migration runbook §3).
--
--   staging    raw copies of the sheet, one row per sheet row, never edited
--   migration  what happened to every row (loaded / merged / quarantined / excluded), the review
--              list, the check results, and the rules the team can edit (status words, name spellings)
--
-- Neither schema is reachable by the portals, n8n or PostgREST: only the database owner and the
-- loader use them. Additive only; nothing existing changes except two new nullable columns that
-- let a re-run skip rows whose sheet values have not changed.

create schema if not exists staging;
create schema if not exists migration;
revoke all on schema staging, migration from public, anon, authenticated, service_role;

-- ---------- staging ----------

create table staging.snapshots (
  id          text primary key,                 -- e.g. 20261209T120000Z
  sheet_id    text not null,
  taken_at    timestamptz not null,
  sha256      text not null,                    -- of the snapshot file kept on the server
  tabs        jsonb not null,                   -- {tab: {rows, headers}}
  loaded_at   timestamptz not null default now()
);

create table staging.raw_rows (
  snapshot_id  text not null references staging.snapshots(id) on delete cascade,
  tab          text not null,
  sheet_row    int  not null,                   -- row number as people see it (header = 1)
  cells        jsonb not null,                  -- header -> value as shown in the sheet
  raw          jsonb not null,                  -- header -> underlying value (numbers, serial dates)
  row_hash     text not null,
  primary key (snapshot_id, tab, sheet_row)
);

-- ---------- migration ----------

create table migration.runs (
  id           bigint generated always as identity primary key,
  snapshot_id  text not null references staging.snapshots(id) on delete cascade,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  ok           boolean
);

-- Every sheet row ends in exactly one bucket (runbook rule R4).
create table migration.row_outcomes (
  snapshot_id  text not null references staging.snapshots(id) on delete cascade,
  tab          text not null,
  sheet_row    int  not null,
  outcome      text not null check (outcome in ('loaded','merged','quarantined','excluded')),
  target       text,                            -- e.g. 'deal D00123', 'merged into D00456'
  primary key (snapshot_id, tab, sheet_row)
);

-- The review list. 'quarantine' rows were not loaded; 'warning' rows were loaded with a gap.
create table migration.issues (
  id           bigint generated always as identity primary key,
  snapshot_id  text not null references staging.snapshots(id) on delete cascade,
  tab          text not null,
  sheet_row    int,
  severity     text not null check (severity in ('quarantine','warning')),
  rule         text not null,                   -- short code, e.g. investor_not_found
  detail       text,
  value        text,
  resolved_at  timestamptz
);
create index issues_snapshot on migration.issues (snapshot_id, severity, rule);

create table migration.checks (
  snapshot_id  text not null references staging.snapshots(id) on delete cascade,
  name         text not null,
  passed       boolean not null,
  detail       text,
  checked_at   timestamptz not null default now(),
  primary key (snapshot_id, name)
);

-- legacy key -> new id, per tab
create table migration.id_map (
  tab          text not null,
  legacy_key   text not null,
  entity       text not null,
  new_id       bigint not null,
  snapshot_id  text not null,
  primary key (tab, legacy_key)
);

-- Other spellings of a team member's name, decided by the team (no names are kept in the repo).
create table migration.team_alias (
  alias           text primary key,             -- lower-case spelling as found in the sheet
  team_member_id  smallint not null references public.team_members(id)
);

-- How an investor_response is read. First matching pattern (lowest priority number) wins.
-- A response that matches nothing is quarantined, never guessed (runbook §3.2).
create table migration.response_rules (
  priority    int primary key,
  pattern     text not null,                    -- case-insensitive regular expression
  status      text check (status in ('replied','interested','meeting','passed','bounced')),
  reply_kind  text not null                     -- stored on the reply event; out_of_office is not a reply
);
insert into migration.response_rules (priority, pattern, status, reply_kind) values
  (10, '^\s*(bounced|undeliverable|delivery fail)',                                   'bounced',    'bounce'),
  (20, '^\s*(out of office|auto-?reply)',                                             null,         'out_of_office'),
  (30, '^\s*opted out',                                                               'passed',     'opted_out'),
  (40, '^\s*(passed|pass\M|not interested|declined|no fit|not a fit)',                'passed',     'pass'),
  (41, '^[^"]{0,60}\mpassed on\M',                                                    'passed',     'pass'),
  (50, '^\s*(meeting confirmed|meeting scheduled|meeting booked|meeting held|meeting rescheduled|asked to reschedule|meeting\s*$|met\M|positive\s*/\s*meeting)',
                                                                                      'meeting',    'meeting'),
  (60, '^\s*(asked for .*(call|meeting|calendly|booking link)|meeting requested|wants to meet|phone call requested)',
                                                                                      'interested', 'meeting_request'),
  (70, '^\s*(interested|intrested|committed|documents requested|deck requested|info requested|asked for\M)',
                                                                                      'interested', 'interested'),
  (80, '^\s*(asked questions|questions\M|engaged|reviewing|under evaluation|evaluated|will revert|shared thesis|referred|looped in|acknowledged|forwarded|introducing|form submitted|one deal at a time|re-route|wait and watch|asked\M)',
                                                                                      'replied',    'reply'),
  (85, '^\s*wrong (contact|id|person)',                                               'replied',    'wrong_contact'),
  (90, '^\s*other\s*[—-]\s*needs review',                                             'replied',    'needs_review');

-- Lets a re-run skip rows whose sheet values are unchanged (no new version, no audit noise).
alter table public.deals             add column import_hash text;
alter table public.investor_criteria add column import_hash text;

-- A re-run must not add the same history twice: events made by the loader carry a key.
create unique index deal_events_legacy_key on public.deal_events ((payload ->> 'legacy_key'))
  where payload ? 'legacy_key';

revoke all on all tables in schema staging, migration from public, anon, authenticated, service_role;
