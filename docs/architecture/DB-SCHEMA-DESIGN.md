# Sidana deal desk: database schema design

Draft: 2 December 2026. **Version 1, frozen 9 December 2026** after the client's sign-off
(`DELIVERY-PHASES.md` §8). Later changes are listed in §8 (change notes). None of these tables have been
created yet; the migrations are built from this document in Phase 1.

Companion to `DB-CRM-MIGRATION-AND-DECOUPLING-PLAN.md` (decided there: Supabase stays the
single primary database; the Pilot sheet is retired and deleted after the CRM launch).

> Public repo: this file holds table and column names only. No emails, keys or URLs with tokens.

---

## 1. Summary

- **One database, not two.** Everything lives in the existing Supabase Postgres. "Real time"
  is a delivery feature (Supabase Realtime pushing new rows to the browser), not a second
  database. Today Realtime is switched on for **no** table.
- **Evolve the 44 tables that already exist, don't rebuild.** The founder and investor portals
  already read Supabase live on every page load. The problem is that the same fact is stored
  three or four times (shares, replies, meetings, thesis), names are used as join keys, and the
  deal table is a text copy of the sheet.
- **The deal is split into three tables:** `deals` (one row per startup × investor contact),
  `deal_messages` (every email: initial, FU1–FU3; also the send outbox), and `deal_events`
  (an append-only timeline that feeds the CRM, the portals and Realtime).
- **API calls drop because the copying disappears.** No sheet means no sheet→Supabase sync
  jobs. Senders make 2 database calls per run instead of reading the whole PIPELINE tab.
  Portals make 1 call per page and get pushes for anything live. Numbers in §7.

---

## 2. What exists today (Supabase, read 2 Dec 2026)

| Fact | Value |
|---|---|
| Tables in `public` | 44 (all with RLS on) |
| Views | 16 (`v_owed_replies`, `v_today`, `v_startup_board`, …) |
| Database size | 112 MB (`mail_log` 66 MB, 55,900 rows) |
| Realtime publication | **empty**: no table pushes changes |
| `updated_at` triggers | only `startups`, `investors`, `weekly_reports` |
| Access helpers already written | `current_app_role`, `current_startup_id`, `current_investor_id`, `can_see_startup`, `is_admin`, `is_staff` |
| How the app reads | Every founder page is `force-dynamic`: it queries Supabase on each load. No polling, no Realtime. |

**The same fact stored in several places:**

| Fact | Where it lives today |
|---|---|
| A deal was shared / followed up | `pipeline_deals` (text mirror, 8,763 rows), `shares` (21,627 rows), sheet PIPELINE |
| An investor replied | `pipeline_deals.investor_response`, `replies` (382), `mail_log.reply_kind` |
| A meeting | `meetings` (1,267), `portal_meetings`, `cal_events` (3,646), `meeting_conclusions` (2,015) |
| An investor's thesis | `investors` (criteria columns), `investor_thesis` (portal edits), sheet INVESTOR_CRITERIA, THESIS SNAPSHOT |
| A startup's deck / files | `startup_decks`, `startup_mis_files`, documents sheet |
| A document request | `docs` (3 rows), sheet DEAL_OPS |
| Sync / run logs | `pipeline_sync_runs` (4,378 rows), `contact_sync_runs`, `ai_runs`, sheet RUN LOG |

**Joins by name instead of id:** `pipeline_deals.startup/investor` (text, no FK),
`startup_match_profile` (primary key is `startup_name`), `meetings.startup_name/investor_name`.
**Missing foreign keys:** `chat_threads`, `investor_portal_access`, `investor_interest`,
`portal_meetings`, `investor_thesis` reference startups/investors without constraints.

---

## 3. Review of the proposed structure (the hand-drawn diagram)

The diagram: CRM/Admin panel → "Pilot Sheet db" (tables replicating the sheet) ↔ n8n; Founders
panel and Investors panel each fetch from it every 30 minutes; a separate "Real Time db" holds
chats, meeting fixes, documents sent/requested and thesis updates and feeds both panels; before
deal sharing, the matcher fetches investor thesis only if it changed.

### What it gets right

1. **Separates the operators' side (CRM + n8n) from the portals' side.** Correct instinct: the
   portals should never be able to slow down or break the automation.
2. **Spots that some data must be instant** (chats, meeting confirmations, document requests).
   Founders and investors shouldn't wait 30 minutes to see a chat message.
3. **Fetches thesis only when it changed.** This is exactly the right way to save calls in the
   matcher.

### What's wrong or missing

| # | Issue | Why it matters | Fix in this design |
|---|---|---|---|
| 1 | **Two databases** ("Pilot Sheet db" + "Real Time db") | Meetings, document requests and thesis changes are *core* data: n8n books meetings, agents chase documents, the matcher reads thesis. Splitting them means keeping two databases in sync, and two sources of truth again. | One database. Realtime is switched on per table (`chat_messages`, `notifications`, `deal_events`, `meetings`). |
| 2 | **Portals fetch "all updated data" every 30 minutes** | Copies data into a second place, shows founders data up to 30 minutes old, and costs 96 full fetches a day whether anything changed or not. The portals already read the database live on each page load today. | Portals read the primary directly through RLS (1 call per page); live items arrive by Realtime push. No scheduled copy. |
| 3 | **"Replica of our current excel sheet"** | Copying tabs 1:1 keeps the sheet's problems: names as join keys, `fu1_done/fu1_date/fu2_done…` column groups, investor email repeated on every deal row, computed columns stored as data, backup tabs. | Normalised tables with stable ids (§5); computed values become views. |
| 4 | **n8n reads and writes the database directly (two-way arrows)** | This is the crash risk we designed out: a DB hiccup mid-run can double-send or silently skip. | n8n calls a small set of database functions (`claim_due_sends`, `complete_sends`, …) that check the pause, lock rows and record idempotency keys. |
| 5 | **No access control shown** | Investors must only see startups shared with them; founders only their own startup. | RLS on every portal-visible table, using the helpers that already exist (`current_investor_id`, `can_see_startup`). |
| 6 | **No identity mapping** | Who is a logged-in user, and which startup or investor they belong to. | `app_users` (exists) + `investor_portal_access` (exists), with foreign keys added. |
| 7 | **No send safety** | The pause switch, daily caps, and "never send the same email twice" aren't in the picture. | `app_config` (pause, caps) + `deal_messages` as an outbox with a unique idempotency key. |
| 8 | **No history / audit** | The sheet's PIPELINE_BACKUP tabs exist because there's no history. A database without an audit table loses "who changed what". | `audit_log` filled by triggers; Supabase point-in-time recovery for disasters. |
| 9 | **External sources missing** | Gmail (replies), Google Calendar (meetings), Fireflies (meeting notes) feed the data; they're the real reason some data is "real time". | Ingest jobs write into `mail_log`, `meetings`, `meeting_notes` incrementally (only new items since the last sync token). |
| 10 | **Queues and logs missing** | Follow-up diary, deferred deals, thesis asks, onboarding, LinkedIn outreach, run and error logs all live in the sheet today. | Each becomes a table (§5, §6 mapping). |
| 11 | **Thesis change detection is drawn as a fetch step** | With a database there's nothing to fetch: the matcher reads the current criteria. What's needed is a *signal* that something changed. | A trigger bumps `investor_criteria.version` and queues the investor in `rematch_queue`; the matcher processes only that queue. |
| 12 | **CRM arrow is one-way** | The CRM reads as much as it writes (boards, timelines, reports). | CRM reads and writes through the app's server layer; it gets live updates from `deal_events` by Realtime. |

### Rating

| Dimension | Score /10 | Note |
|---|---|---|
| Separating operators from portals | 7 | Right idea |
| Single source of truth | 3 | Two databases, plus a sheet-shaped copy |
| Freshness | 4 | 30-minute lag on portals; real-time only for some items |
| API-call efficiency | 4 | Thesis delta is good; scheduled full fetches are wasteful |
| Security / access control | 2 | Not addressed |
| Send safety (pause, caps, no double sends) | 2 | Not addressed |
| Completeness of entities | 4 | Queues, logs, templates, suppressions, history missing |
| Schema quality | 3 | "Replica of the sheet" carries the sheet's flaws |
| **Overall** | **4 / 10** | A good first sketch of *who needs what*; not yet a database design. |

---

## 4. The Pilot sheet today

Profiled read-only on 2 Dec 2026: all 22 tabs plus the separate documents sheet. "Rows" are
non-empty data rows. Names, emails and phone numbers are counted, never copied here.

### 4.1 Tabs

| Tab | Rows × cols | Key today | What it really is |
|---|---|---|---|
| PIPELINE | 8,763 × 35 | `deal_id` (unique) | **The fact table.** One row per startup × investor share, with follow-ups, replies and meetings as columns |
| INVESTORS | 383 × 12 | `investor` name (1 duplicate) | Investor master. The "name" is often "Firm - Person" or "Firm (…)": firm and contact mixed in one key |
| INVESTOR_CRITERIA | 380 × 32 | `sheet_row` = row number on INVESTORS (3 already point at the wrong row) | Structured thesis used by the matcher |
| STARTUPS | 114 × 26 | `startup` name (unique) | Startup master **plus 10 columns of pre-rendered email HTML** |
| STARTUP_PROFILE | 110 × 15 | `startup` name | Structured matching attributes (4 startups have none) |
| Founders Info | 133 × 7 | `Startup` name (4 duplicates) | Founder contacts, hand-kept; only 75–80% of names match STARTUPS |
| Documents sheet | 68 × 12 | `startup` name | 7 document-link columns per startup |
| TEMPLATES | 12 × 4 | `template_id` | 11 email templates |
| CONFIG | 25 × 3 | `setting` | Owners, caps, follow-up gaps, **GLOBAL_PAUSE** |
| ONBOARDING | 1,153 × 54 | none (`rank` has duplicates) | Investor-prospect outreach queue + mini-CRM; two overlapping lifecycle columns |
| LI_OUTREACH | 146 × 27 | `profile_url` (77% filled) | LinkedIn prospect queue |
| THESIS_ASK | 38 × 15 | `ask_id` | "Has your thesis changed?" outbound queue |
| DEAL_OPS | 30 × 21 | `req_id` | **Two entities in one tab:** document requests (19) and re-engagement triggers (11) |
| FOLLOWUP_DIARY | 94 × 16 | `entry_id` | Scheduled follow-up tasks |
| BOUNCES | 381 × 14 | none (182 distinct addresses) | Bounce events; links to INVESTORS/ONBOARDING by row number |
| RUN LOG | 293 × 7 | none | One row per sender run with counters |
| ERROR LOG | 4,336 × 8 | none (289 exact duplicates) | Workflow errors; only 3.9% marked resolved; half are `startup-not-found` |
| DEFERRED | **22,541** × 6 | none (1,443 exact duplicates) | Auto-replies the reply detector skipped. ~95% calendar accepts and delivery notices; the same threads re-logged every run |
| THESIS SNAPSHOT | 32 × 4 | `sheet_row` (points at nothing) | One-day dump, rewritten nightly |
| SCREEN_2026-11-02 | 65 × 18 | `Startup` | One-off scoring screen |
| PIPELINE_BACKUP_2026-11-27 (and …b) | 12,260 × 35 each | `deal_id` **not unique** (8,597 distinct) | Double-appended, 99% identical to each other. **Not a usable restore source** |
| READ ME | ~28 lines | — | Stale (says 2,860 pipeline rows, 61 startups, 176 investors) |

### 4.2 How tabs join today

| Join | Match rate | Orphans |
|---|---|---|
| PIPELINE.startup → STARTUPS | 100% | 0 |
| PIPELINE.investor → INVESTORS | 97.6% by name; 97.9% using name **or** email | 184 rows unresolved |
| PIPELINE.email vs INVESTORS.email for the same investor | 536 rows disagree | email drift |
| PIPELINE.owner vs STARTUPS.owner | 2,398 rows disagree | override or drift |
| INVESTOR_CRITERIA → INVESTORS | 100% by name; 377/380 by `sheet_row` | 3 wrong rows |
| Founders Info → STARTUPS | 65% exact, 80% after cleanup | 27 rows; 12 startups have no founder info |
| FOLLOWUP_DIARY.investor → INVESTORS | 83% | 16 rows |
| ERROR LOG.deal_id → PIPELINE | 91% | 381 ids no longer exist (ids were regenerated) |
| DEFERRED.threadId → PIPELINE / ONBOARDING | 102 of 649 threads | **548 threads belong to nothing** |
| ONBOARDING.firm → INVESTORS | 20% (prospects, expected) | 182 ONBOARDING emails already in INVESTORS |

Every join is by name, except four that use **sheet row numbers** (`sheet_row`,
`criteria_row`, `investors_row`, `onboarding_row`), which break whenever a tab is sorted.

### 4.3 Data-quality problems the migration must clean

1. **No stable keys** (above). The investor "key" mixes firm and person.
2. **Duplicates:** 72 startup × investor pairs repeat in PIPELINE (74 extra rows); 106 firms
   repeat in ONBOARDING; 1,732 exact duplicate log rows (ERROR LOG + DEFERRED).
3. **Unnormalised values:** booleans spelt Yes/yes/YES/TRUE/Y (deal_shared has 4 spellings,
   meeting_scheduled 5); channel Email/email/EMAIL; confidence MED vs MEDIUM; geography India/INDIA,
   US/USA; bounce HARD/hard.
4. **Five ways to name a team member:** first names (with two spellings of one), a full name vs.
   another name for the same sender slot, mailbox local parts, full mailbox addresses, and
   mailbox numbers 2–6. → one `team_members` + `mailboxes` table (§5.3).
5. **Free text used as status:** `deal_status` has 46 values (~35 one-offs with dates inside);
   `investor_response` and `match_type` are a category prefix plus a sentence; `next_action`
   mixes a state (DROPPED/HOLD/PAUSED) with a to-do.
6. **Mixed formats:** money in INR Cr, US$M, US$K, "Undisclosed" in one column; stage as free text
   in STARTUPS/INVESTORS but as codes in CRITERIA/PROFILE; dates and datetimes mixed in 5 tabs.
7. **Wide repeated columns:** `fu1/fu2/fu3 _done/_date`; `meeting_*` (under 1% filled);
   `highlight_1..3`; 7 document-link columns; comma lists in `sectors_in`, `models_in`,
   `sector_codes`, `deals_named`.
8. **Misplaced values:** Gmail ids in `fu3_done`/`fu2_date`; 54 RFC822 Message-IDs in `thread_id`;
   URLs in ONBOARDING `ask_fields`; subjects in THESIS_ASK `deal_in_thread`.
9. **Dead columns:** `committed_cr`, `days_since_contact`, `days_overdue`, both
   `reviewer_decision` columns: 0% filled.
10. **Copied data drifting:** see 4.2; also `active` differs between STARTUPS and STARTUP_PROFILE
    for 11 startups, and 27 bounced addresses are still live in INVESTORS.
11. **Contradictory state:** 1,483 PIPELINE rows both shared and paused; 28 shared with no date;
    ONBOARDING status=SENT with stage=QUEUED on 113 rows.

---

## 5. Target schema

### 5.1 Rules the schema follows

1. **Stable ids, never names, as keys.** Every table joins on `startup_id` / `investor_id` /
   `contact_id` / `deal_id`. Names are attributes. Free-text names coming from emails or agents
   are resolved once through `startup_aliases` / `investor_contacts.email`.
2. **One home per fact.** Each row in §2's "same fact in several places" table gets exactly one table.
3. **Wide repeated columns become rows.** `fu1_done, fu1_date … fu3_date` → rows in
   `deal_messages`; `highlight_1..3` → an array; `blind_*`/`memo_*`/`brief_*` → one content row.
4. **Computed values are views, not columns** (`days_since_contact`, `days_overdue`, funnel counts).
5. **History is automatic.** A generic trigger writes every insert/update/delete on core tables to
   `audit_log`; `updated_at` and `version` are maintained by triggers.
6. **Keep existing table names where the meaning doesn't change** (`startups`, `investors`,
   `meetings`, `mail_log`, `app_users`, `chat_*`), so the portal code keeps working.
7. **n8n never writes tables directly.** It calls `SECURITY DEFINER` functions (§7.2) that check
   the pause, lock rows, and record idempotency keys.

### 5.2 Modules at a glance

```mermaid
erDiagram
  startups ||--o{ startup_contacts : has
  startups ||--|| startup_match_profile : "matched on"
  startups ||--|| startup_pitch : "emails use"
  startups ||--o{ startup_documents : has
  startups ||--o{ startup_aliases : "known as"
  investors ||--o{ investor_contacts : employs
  investors ||--|| investor_criteria : "thesis"
  investor_criteria ||--o{ investor_criteria_history : versions
  startups ||--o{ matches : ""
  investors ||--o{ matches : ""
  startups ||--o{ deals : ""
  investors ||--o{ deals : ""
  investor_contacts ||--o{ deals : "emailed"
  deals ||--o{ deal_messages : "emails (outbox)"
  deals ||--o{ deal_events : timeline
  deals ||--o{ meetings : ""
  meetings ||--o{ meeting_notes : ""
  deals ||--o{ doc_requests : ""
  deals ||--o{ followups : ""
  deals ||--o{ mail_log : "thread"
  investors ||--o| investor_portal_access : "portal"
  startups ||--o{ chat_threads : ""
  investors ||--o{ chat_threads : ""
  chat_threads ||--o{ chat_messages : ""
  app_users }o--o| startups : "founder of"
  app_users }o--o| investors : "investor at"
```

| Module | Tables | Replaces |
|---|---|---|
| **A. Identity & team** | `app_users`, `investor_portal_access`, `team_members`, `mailboxes`, `permissions`, `team_permissions` | CONFIG owners, 5 team-naming schemes, the single admin role |
| **B. Startups** | `startups`, `startup_contacts`, `startup_aliases`, `startup_match_profile`, `startup_pitch`, `startup_documents`, `startup_profiles`*, `startup_financial_*`* | STARTUPS, STARTUP_PROFILE, Founders Info, documents sheet, `startup_decks`, `startup_mis_files`, `name_alias` |
| **C. Investors** | `investors`, `investor_contacts`, `investor_criteria`, `investor_criteria_history`, `thesis_change_proposals`, `email_suppressions` | INVESTORS, INVESTOR_CRITERIA, THESIS SNAPSHOT, BOUNCES, `investor_thesis` |
| **D. Matching** | `matches`, `rematch_queue` | engine output, the "fetch thesis only if changed" step |
| **E. Deals** | `deals`, `deal_messages`, `deal_events` | PIPELINE, DEFERRED, `pipeline_deals`, `shares`, `replies` |
| **F. Meetings** | `meetings`, `meeting_notes`, `cal_events` (staging) | `portal_meetings`, `meeting_conclusions` |
| **G. Work queues** | `doc_requests`, `deal_triggers`, `followups`, `thesis_asks`, `thesis_ask_deals`, `prospects`, `prospect_messages` | DEAL_OPS, `docs`, FOLLOWUP_DIARY, THESIS_ASK, ONBOARDING, LI_OUTREACH |
| **H. Communication** | `mail_log`, `email_templates`, `chat_threads`, `chat_messages`, `notifications` | TEMPLATES, `investor_notifications` |
| **I. System** | `app_config`, `automation_runs`, `automation_errors`, `audit_log`, `task_heartbeat` | CONFIG, RUN LOG, ERROR LOG, PIPELINE_BACKUP tabs, `pipeline_sync_runs`, `contact_sync_runs`, `ai_runs` |
| **K. Control Center** | `workflow_controls`, `send_limits`, `control_changes` (view on `audit_log`) | CONFIG cells, manual workflow on/off in n8n |
| **L. Founder visibility** | `visibility_sections`, `visibility_template`, `startup_visibility`, `founder_hidden_items` | (new) |
| **J. Portal & reports** | `investor_interest`, `investor_passes`, `investor_deal_triggers`, `portal_activity`, `weekly_reports`, `announcements`* , `email_broadcasts`* | (exist, keep) |

\* unchanged from today.

### 5.3 Core tables (DDL sketch)

Design-level SQL, not a migration. Types and constraints are the point; RLS policies are in §5.4.

```sql
-- ---------- B. Startups ----------
create table startups (                       -- exists; add/standardise these columns
  id               bigint generated always as identity primary key,
  name             text not null unique,
  owner_id         smallint references team_members(id), -- replaces free-text owner
  desk             text,
  mailbox_id       smallint references mailboxes(id),     -- which sender mailbox shares it
  sector           text, stage text,
  raise_inr_cr     numeric, recommended_raise_cr numeric,
  original_amounts jsonb not null default '{}',           -- {field: {amount, currency}} when not entered in INR
  revenue_note     text,
  send_day         smallint,                              -- 1–5 weekday
  status           text not null default 'active'         -- onboarding | active | paused | closed
                   check (status in ('onboarding','active','paused','closed')),
  pause_reason     text,
  onboarded_by     smallint references team_members(id), onboarded_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table startup_aliases (alias text primary key, startup_id bigint not null references startups(id));
create table startup_contacts (               -- Founders Info
  id bigint generated always as identity primary key,
  startup_id bigint not null references startups(id) on delete cascade,
  name text, email text, phone text, poc_phone text, location text, call_remark text,
  is_primary boolean default false, unique (startup_id, email)
);
create table startup_match_profile (          -- STARTUP_PROFILE; key moves from name to id
  startup_id bigint primary key references startups(id) on delete cascade,
  sector_codes text[] not null default '{}', business_model text, stage_code text,
  raise_cr numeric, arr_cr numeric, revenue_basis text, women boolean, jain_sensitive boolean,
  geography text, confirmed text, review_flags text, reviewer_decision text, reviewer_notes text,
  version int not null default 1, updated_at timestamptz default now()
);
create table startup_pitch (                  -- the email content now spread across STARTUPS columns
  startup_id bigint primary key references startups(id) on delete cascade,
  highlights text[] not null default '{}',              -- highlight_1..3
  memo_body text, memo_html text, brief_html text, brief_noraise_html text,
  blind_subject text, blind_subject_noraise text, blind_hook text, blind_short text,
  blind_html text, blind_noraise_html text,
  updated_at timestamptz default now()
);
create table startup_documents (              -- startup_decks + startup_mis_files + documents sheet
  id bigint generated always as identity primary key,
  startup_id bigint not null references startups(id) on delete cascade,
  kind text not null check (kind in ('deck','mis','one_pager','financials','cap_table','other')),
  url text, storage_path text unique, drive_file_id text,
  is_current boolean not null default true,
  last_requested_at timestamptz,                         -- replaces last_mis_asked
  created_by uuid, created_at timestamptz default now()
);

-- ---------- C. Investors ----------
create table investors (                      -- exists: the FIRM
  id bigint generated always as identity primary key,
  name text not null unique,
  type text, status text, geography text,
  do_not_contact boolean not null default false, cold boolean not null default false,
  why_line text, last_contacted_on date, contacted_by text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table investor_contacts (              -- the PERSON; email and cc move off the deal row
  id bigint generated always as identity primary key,
  investor_id bigint not null references investors(id) on delete cascade,
  name text, email text not null unique, cc_emails text[] not null default '{}',
  linkedin_url text, is_primary boolean default false,
  status text not null default 'active' check (status in ('active','bounced','left','do_not_contact'))
);
create table investor_criteria (              -- ONE thesis per firm (team, agents and portal all edit this)
  investor_id bigint primary key references investors(id) on delete cascade,
  sector_mode text, sectors_in text[], sectors_excluded text[], models_in text[], models_excluded text[],
  stage_min text, stage_max text,
  cheque_min_cr numeric, cheque_max_cr numeric, lead_max_cr numeric, round_max_cr numeric,
  arr_min_cr numeric, arr_min_strict boolean, revenue_required boolean,
  original_amounts jsonb not null default '{}',          -- cheque/round sizes as stated, if not in INR
  women_only boolean, excludes_jain_sensitive boolean, geography_scope text,
  thesis_summary text, evidence text, sources text, confidence text, conflicts text,
  status text, confirmed text, review_reason text, reviewer_decision text, reviewer_notes text,
  source text check (source in ('team','agent','investor_portal','import')),
  version int not null default 1,
  updated_by uuid, updated_at timestamptz default now()
);
create table investor_criteria_history (      -- replaces THESIS SNAPSHOT; written by trigger
  investor_id bigint references investors(id), version int, snapshot jsonb, changed_by uuid,
  changed_at timestamptz default now(), primary key (investor_id, version)
);
create table thesis_change_proposals (        -- agent/research suggestions; team approves before applying
  id bigint generated always as identity primary key,
  investor_id bigint not null references investors(id),
  source text not null check (source in ('agent','research','reply','meeting')),
  changes jsonb not null,                                -- {field: {from, to}}
  evidence text, evidence_url text, deal_event_id bigint, confidence text,
  status text not null default 'pending' check (status in ('pending','applied','rejected','superseded')),
  decided_by smallint references team_members(id), decided_at timestamptz,
  applied_version int, created_at timestamptz default now()
);
-- Portal (investor) and team edits apply directly to investor_criteria; only agent/research go through here.
create table email_suppressions (             -- BOUNCES + do-not-contact at address level
  email text primary key,
  reason text not null check (reason in ('bounced','do_not_contact','unsubscribed','invalid')),
  source text, first_seen timestamptz default now(), last_seen timestamptz default now()
);

-- ---------- D. Matching ----------
create table matches (                        -- exists (stale 1 Oct snapshot) → becomes live
  id bigint generated always as identity primary key,
  startup_id bigint not null references startups(id), investor_id bigint not null references investors(id),
  score numeric, stage_fit boolean, cheque_fit boolean, sector_fit boolean,
  state text not null check (state in ('candidate','queued','shared','excluded')),
  reason text, criteria_version int, profile_version int, computed_at timestamptz default now(),
  unique (startup_id, investor_id)
);
create table rematch_queue (                  -- filled by triggers when thesis or profile changes
  entity_type text check (entity_type in ('investor','startup')), entity_id bigint,
  reason text, queued_at timestamptz default now(), primary key (entity_type, entity_id)
);

-- ---------- E. Deals (replaces PIPELINE) ----------
create table deals (
  id bigint generated always as identity primary key,
  deal_code text not null unique,                        -- keeps 'D01087' style ids
  startup_id bigint not null references startups(id),
  investor_id bigint not null references investors(id),  -- the firm (dedupe level)
  contact_id bigint references investor_contacts(id),   -- the person emailed
  owner_id smallint references team_members(id),        -- per-deal owner (PIPELINE.owner)
  match_type text, channel text, mailbox_id smallint references mailboxes(id), thread_id text,
  status text not null default 'planned' check (status in
    ('planned','deferred','active','replied','interested','meeting','passed','bounced','closed')),
  current_stage text,
  response_kind text, response_text text, pass_reason text, committed_cr numeric,
  original_amounts jsonb not null default '{}',          -- committed amount as stated, if not in INR
  is_paused boolean not null default false, pause_reason text,
  next_action text, next_due date, notes text,           -- DEFERRED tab is NOT migrated (auto-reply noise, §6)
  first_shared_at timestamptz, last_contact_at timestamptz,
  version int not null default 1,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
-- one live first-outreach per firm per startup (fixes "a firm got two first emails")
create unique index deals_one_live_per_firm on deals (startup_id, investor_id)
  where status not in ('closed','passed','bounced');
create index deals_due on deals (next_due) where not is_paused and status in ('planned','active');

create table deal_messages (                  -- every email on a deal; ALSO the send outbox
  id bigint generated always as identity primary key,
  deal_id bigint not null references deals(id) on delete cascade,
  step text not null check (step in ('initial','fu1','fu2','fu3','reply','manual')),
  scheduled_for date,
  status text not null default 'queued' check (status in
    ('queued','held','claimed','sent','failed','skipped','cancelled')), -- held/cancelled: Control Center
  held_by smallint references team_members(id), hold_reason text,
  idempotency_key text not null unique,                  -- e.g. deal_id:step  → can't send twice
  claimed_at timestamptz, claimed_by text,               -- which sender run holds it
  sent_at timestamptz, mailbox text, gmail_id text unique, message_id text, thread_id text,
  error text
);
create table deal_events (                    -- append-only timeline; Realtime-published
  id bigint generated always as identity primary key,
  deal_id bigint not null references deals(id) on delete cascade,
  startup_id bigint not null, investor_id bigint not null,   -- denormalised for RLS + portal feeds
  at timestamptz not null default now(),
  kind text not null,          -- shared | followup_sent | reply | interested | passed | meeting_booked
                               -- meeting_held | doc_requested | doc_sent | paused | resumed | note
  actor text not null,         -- 'user:<uuid>' | 'agent:<name>' | 'system:<workflow>'
  visible_to_founder boolean not null default false,
  visible_to_investor boolean not null default false,
  payload jsonb not null default '{}'
);
create index deal_events_feed on deal_events (startup_id, at desc);

-- ---------- F. Meetings ----------
create table meetings (                       -- exists; absorbs portal_meetings
  id bigint generated always as identity primary key,
  deal_id bigint references deals(id),
  startup_id bigint not null references startups(id), investor_id bigint not null references investors(id),
  scheduled_at timestamptz not null, duration_min int default 30,
  status text not null check (status in ('proposed','scheduled','held','cancelled','no_show')),
  is_second boolean default false,
  source text check (source in ('agent','portal','calendar','manual')),
  meet_link text, calendar_event_id text, ical_uid text unique, fireflies_id text,
  created_by uuid, created_at timestamptz default now(), updated_at timestamptz default now()
);
create table meeting_notes (                  -- meeting_conclusions, linked by id not by guess
  ff_id text primary key, meeting_id bigint references meetings(id),
  title text, overview text, action_items text, ff_url text, synced_at timestamptz default now()
);

-- ---------- G. Work queues ----------
create table doc_requests (                   -- DEAL_OPS + docs
  id bigint generated always as identity primary key,
  deal_id bigint references deals(id), startup_id bigint not null references startups(id),
  investor_id bigint references investors(id),
  kind text, item text not null, asked_on date,
  status text not null check (status in ('open','chasing','sent','closed','cancelled')),
  chases int not null default 0, last_chase_at timestamptz, sent_on date,
  evidence text, condition text, metric text, ready boolean, notes text,
  mailbox text, thread_id text
);
create table followups (                      -- FOLLOWUP_DIARY
  id bigint generated always as identity primary key,
  due_date date not null, scope text, kind text,
  deal_id bigint references deals(id), startup_id bigint references startups(id),
  investor_id bigint references investors(id), contact_id bigint references investor_contacts(id),
  mailbox text, thread_id text, what_to_ask text, context text,
  status text not null default 'open' check (status in ('open','done','cancelled')),
  created_at timestamptz default now(), done_at timestamptz, done_note text
);
create index followups_due on followups (due_date) where status = 'open';
-- DEAL_OPS is two things. Doc requests → doc_requests (above, drop condition/metric/ready).
-- Re-engagement triggers ("tell investor X when startup Y hits metric Z") → their own table:
create table deal_triggers (
  id bigint generated always as identity primary key,
  deal_id bigint references deals(id), startup_id bigint not null references startups(id),
  investor_id bigint not null references investors(id),
  metric text not null check (metric in ('stage','arr_cr','raise_cr','lead','date','other')),
  threshold_num numeric, threshold_date date, threshold_stage text,   -- one typed column per kind
  status text not null default 'watching' check (status in ('watching','ready','sent','cancelled')),
  evidence text, created_at timestamptz default now(), fired_at timestamptz
);
create table thesis_asks (                    -- THESIS_ASK
  id bigint generated always as identity primary key,
  investor_id bigint not null references investors(id),   -- replaces firm + criteria_row
  owner_id smallint references team_members(id), mailbox_id smallint references mailboxes(id),
  thread_id text, body text,
  status text not null check (status in ('queued','sent','answered','skipped','failed')),
  send_after date, sent_at timestamptz, gmail_id text unique, note text,
  created_at timestamptz default now()
);
create table thesis_ask_deals (               -- replaces the comma list deals_named
  ask_id bigint references thesis_asks(id), startup_id bigint references startups(id),
  primary key (ask_id, startup_id)
);
create table prospects (                      -- ONBOARDING + LI_OUTREACH: investors we don't work with yet
  id bigint generated always as identity primary key,
  channel text not null check (channel in ('email','linkedin')),
  firm text not null, contact_name text, title text, email text, profile_url text,
  geo text, entity_type text, tier text,
  contact_status text check (contact_status in
    ('confirmed','derived','verified','not_listed','no_team_page','site_dead','bounced','dnc')),
  stage text not null check (stage in                       -- ONE lifecycle (replaces status + stage)
    ('queued','hold','excluded','invited','accepted','sent','fu1_sent','fu2_sent','replied',
     'meeting_requested','thesis_captured','declined','handed_over','onboarded')),
  research jsonb not null default '{}',   -- positioning, portfolio, recent_deal, bio, *_on_file, evidence_urls
  ask_fields text[],                      -- sector / stage / cheque
  owner_id smallint references team_members(id), mailbox_id smallint references mailboxes(id),
  thread_id text, first_sent_at timestamptz, replied_at timestamptz,
  next_action text, next_action_due date,
  investor_id bigint references investors(id),   -- set when onboarded (replaces added_to_investors)
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create unique index prospects_email on prospects (lower(email)) where email is not null;
create unique index prospects_profile on prospects (profile_url) where profile_url is not null;
-- Prospect emails (subject, body, FU1/FU2) go in deal_messages-style rows: prospect_messages
-- (prospect_id, kind, idempotency_key unique, status, sent_at, gmail_id). Same outbox rules.
-- The ONBOARDING "cold deal" block (cold_deal, deal_id …) is just a deals row with match_type 'cold'.

-- ---------- A. Team (missing from today's database) ----------
create table team_members (                   -- replaces 5 naming schemes (§4.3 item 4)
  id smallint generated always as identity primary key,
  display_name text not null unique, user_id uuid references app_users(id), active boolean default true
);
create table mailboxes (                      -- replaces CONFIG OWNER_*, "MB2…MB6", local parts
  id smallint generated always as identity primary key,
  address text not null unique, owner_id smallint references team_members(id),
  provider text check (provider in ('gmail','hostinger')),
  daily_total_cap int, daily_new_cap int, active boolean default true
);
-- Every "mailbox text" / "owner text" column above becomes mailbox_id / owner_id.
-- team_members.user_id may stay null: an owner can be added before they have a login (onboarding, §7.5
-- of DELIVERY-PHASES); the login is linked when their account is created.

-- Per-admin permissions (DELIVERY-PHASES §7.4). Replaces the single admin/owner roles.
create table permissions (                    -- the catalogue; fixed list, seeded by migration
  key text primary key,                                 -- 'admins.manage','controls.pause','controls.caps',
  label text not null, description text                 -- 'controls.caps_above_safe','queue.manage','matching.run',
);                                                      -- 'visibility.manage','startups.onboard','records.edit','thesis.approve'
create table team_permissions (               -- who may do what
  member_id smallint references team_members(id) on delete cascade,
  permission_key text references permissions(key),
  granted_by smallint references team_members(id), granted_at timestamptz default now(),
  primary key (member_id, permission_key)
);
alter table team_members add column is_super_admin boolean not null default false;
create unique index one_super_admin on team_members (is_super_admin) where is_super_admin;
-- has_permission(key): true for the super admin, otherwise a team_permissions row for the signed-in
-- user's team member. Used by RLS on every Control Center / visibility / CRM-edit table and checked
-- inside every function that changes them. Only holders of admins.manage can write team_permissions;
-- nobody can remove the super admin's flag except by a migration. Grants are audited by trigger.

-- Onboarding (DELIVERY-PHASES §7.5): onboard_startup(payload jsonb) returns startup_id.
-- One transaction: startups (status 'onboarding', owner_id, onboarded_by/at) + startup_contacts +
-- startup_match_profile + startup_pitch + startup_documents; refuses a name or alias that already
-- exists; queues the startup in rematch_queue. Needs has_permission('startups.onboard').
-- Deal sharing starts only when the team sets status 'active'.

-- ---------- H. Communication ----------
-- mail_log: exists (55,900 rows). Add deal_id references deals(id); keep gmail_id as the key.
create table email_templates (                -- TEMPLATES
  key text primary key, subject text, body_html text, notes text, updated_at timestamptz default now()
);
create table notifications (                  -- investor_notifications + founder notices; Realtime
  id bigint generated always as identity primary key,
  user_id uuid not null references app_users(id),
  kind text not null, title text not null, body text, link text,
  created_at timestamptz default now(), read_at timestamptz, emailed_at timestamptz
);
-- chat_threads / chat_messages: exist; add foreign keys to startups/investors. Realtime on chat_messages.

-- ---------- I. System ----------
create table app_config (                     -- CONFIG; holds global_pause, caps, send window, fx_usd_inr (100)
  key text primary key, value jsonb not null, updated_by uuid, updated_at timestamptz default now()
);
create table automation_runs (                -- RUN LOG + pipeline_sync_runs + contact_sync_runs + ai_runs
  id bigint generated always as identity primary key,
  workflow text not null, n8n_execution_id text,
  started_at timestamptz not null, finished_at timestamptz,
  ok boolean, counts jsonb not null default '{}',        -- {rows_read, sent, skipped, skip_reasons…}
  error text
);
create table automation_errors (              -- ERROR LOG
  id bigint generated always as identity primary key,
  at timestamptz default now(), workflow text, node text, message text, context jsonb
);
create table audit_log (                      -- every change to core tables, by trigger
  id bigint generated always as identity primary key,
  table_name text not null, row_id text not null, op text not null,
  changed_by text, changed_at timestamptz default now(), old_row jsonb, new_row jsonb
);
create index audit_row on audit_log (table_name, row_id, changed_at desc);

-- ---------- K. Control Center (DELIVERY-PHASES §7.1) ----------
-- app_config keeps global settings: global_pause, send_window, followup_gaps, safe_ceiling_per_mailbox.
create table workflow_controls (              -- one row per automation; every RPC checks its row
  workflow text primary key,                            -- 'sender_a', 'followups', 'reply_reader', 'matcher', ...
  enabled boolean not null default true,
  paused_reason text, batch_size int, schedule_note text,
  updated_by smallint references team_members(id), updated_at timestamptz default now()
);
create table send_limits (                    -- raise/lower deal sharing; most specific row wins
  id bigint generated always as identity primary key,
  scope text not null check (scope in ('global','startup','mailbox','sender')),
  scope_id text,                                        -- startup id, mailbox id or workflow name; null for global
  daily_total_cap int, daily_new_cap int, paused boolean not null default false,
  valid_from date default current_date, valid_to date,  -- e.g. temporary boost for one week
  updated_by smallint references team_members(id), updated_at timestamptz default now(),
  unique (scope, scope_id, valid_from)
);
-- Per-startup pause = startups.status 'paused'; per-mailbox stop = mailboxes.active false.
-- claim_due_sends() order of checks: global_pause → workflow_controls → startup → mailbox → send_limits
-- → queue item not held. Changes to all K tables are written to audit_log by trigger;
-- view control_changes shows them as "who changed what, old → new".

-- ---------- L. Founder visibility (DELIVERY-PHASES §7.2) ----------
create table visibility_sections (            -- the list of things that can be shown or hidden
  key text primary key,                                 -- 'investor_names','firm_names','stages','counts',
  label text not null, description text                 -- 'meeting_details','email_content','documents','match_reasons'
);
create table visibility_template (            -- default for all founders; seeded: all visible except
                                              -- 'email_content' and 'match_reasons' (sign-off decision 4)
  section_key text primary key references visibility_sections(key),
  visible boolean not null default true,
  updated_by smallint references team_members(id), updated_at timestamptz default now()
);
create table startup_visibility (             -- per-founder override; absent row = use template
  startup_id bigint references startups(id), section_key text references visibility_sections(key),
  visible boolean not null,
  updated_by smallint references team_members(id), updated_at timestamptz default now(),
  primary key (startup_id, section_key)
);
create table founder_hidden_items (           -- hide one deal / investor / meeting from one founder
  startup_id bigint references startups(id),
  item_type text check (item_type in ('deal','investor','meeting','document')), item_id bigint,
  reason text, hidden_by smallint references team_members(id), hidden_at timestamptz default now(),
  primary key (startup_id, item_type, item_id)
);
-- founder_can_see(startup_id, section_key) is used by RLS and by every founder screen function,
-- so hidden data never leaves the database. "View as founder" calls the same functions with the
-- founder's startup_id under the team's session (read-only).
```

**Views replacing computed sheet columns:** `v_deal_board` (deal + `days_since_contact`,
`days_overdue`, next message due), `v_daily_report` (today's sends, replies, passes, meetings by
owner), `v_startup_funnel`, `v_owed_replies` (exists; repointed at `deals`/`mail_log`).

### 5.4 Who can see what (RLS)

| Table | Team (`is_staff()`) | Founder | Investor |
|---|---|---|---|
| startups, startup_pitch, startup_documents | all | own (`current_startup_id()`) | startups shared with them, or with portal access |
| investors, investor_contacts, investor_criteria | all | — | own firm; may edit own `investor_criteria` (source = `investor_portal`) |
| deals | all | own startup's deals, **without** contact email/cc | none directly; sees `deal_events` marked `visible_to_investor` |
| deal_events | all | rows with `visible_to_founder` | rows with `visible_to_investor` for their firm |
| meetings | all | own startup | own firm |
| chat_threads / chat_messages | all | own startup's threads | own firm's threads |
| notifications | all | own `user_id` | own `user_id` |
| app_config, automation_*, audit_log, deal_messages, mail_log | all (audit read-only) | — | — |
| workflow_controls, send_limits, visibility_* , startup_visibility, founder_hidden_items | read all; **change: needs the matching permission** (`controls.*`, `visibility.manage`) | — | — |
| thesis_change_proposals | all; approve: `thesis.approve` | — | — |
| permissions, team_permissions | read all; change: `admins.manage` | — | — |

Founder rows above are further filtered by `founder_can_see()` (module L): a hidden section or
item is removed in the database, not on the page.

### 5.5 Live updates without a second database

Turn on Supabase Realtime (Postgres Changes, which respects RLS) for **four** tables only:

| Table | Who listens | What they see instantly |
|---|---|---|
| `chat_messages` | founder & investor chat screens | new messages |
| `notifications` | everyone's bell icon | new notices |
| `deal_events` | CRM board; founder dashboard | deal shared, reply, meeting booked, doc requested |
| `meetings` | both portals' meetings page | booked / moved / cancelled |

Everything else is read on page load. Nothing polls.

---

## 6. Sheet tab → table mapping

| Sheet tab | Rows | Goes to | Migration rule |
|---|---|---|---|
| PIPELINE | 8,763 | `deals` + `deal_messages` + `deal_events` (+ `meetings`) | One deal per startup × investor; merge the 72 duplicate pairs (keep the most advanced). `fu1..3` → 3 `deal_messages` rows each. `investor_response`/`deal_status`/`next_action` → `stage` enum + `deal_events` with the original text kept in `note`. Email/cc dropped from the deal (lives on `investor_contacts`). `days_*` → view. |
| INVESTORS | 383 | `investors` (firm) + `investor_contacts` (person) | Split "Firm - Person" / "Firm (…)" labels; dedupe. `do_not_contact` text → `email_suppressions` + reason. `last_contacted_any` → view. |
| INVESTOR_CRITERIA | 380 | `investor_criteria` (+ `_sectors`, `_models` link tables) | Join by name, not `sheet_row`; fix the 3 wrong rows by hand. MED → MEDIUM; geography to codes. |
| THESIS SNAPSHOT | 32 | `investor_criteria_history` (by trigger) | Not migrated; history starts on go-live. |
| STARTUPS | 114 | `startups` + `startup_pitch` | Money to numeric INR Cr (US$ converted, "Undisclosed" → null + flag). 10 rendered-HTML columns → `startup_pitch`, regenerated from templates. |
| STARTUP_PROFILE | 110 | `startup_match_profile` (key → `startup_id`) | `sector_codes` → link table. `active` conflicts (11) resolved by the founder/team before cut-over. |
| Founders Info | 133 | `startup_contacts` | Split multi-email cells; normalise phones; 27 unmatched rows reviewed by hand; unmatched names become `startup_aliases`. |
| Documents sheet | 68 | `startup_documents` (one row per file) | 7 link columns → rows with `doc_type`. `desk = HOT` moves to `startups.desk`. |
| TEMPLATES | 11 | `email_templates` | As-is. |
| CONFIG | 25 | `app_config` + `mailboxes` + `team_members` | `GLOBAL_PAUSE` → `app_config.global_pause`; OWNER_* and per-mailbox caps → `mailboxes`. |
| DEAL_OPS | 30 | `doc_requests` (19) + `deal_triggers` (11) | Split by `type`; `item` parsed into typed threshold columns. |
| FOLLOWUP_DIARY | 94 | `followups` | Investor resolved by `contact_email` first (better match than name). |
| THESIS_ASK | 38 | `thesis_asks` + `thesis_ask_deals` | `firm`/`criteria_row` → `investor_id`. |
| ONBOARDING | 1,153 | `prospects` (channel email) + `prospect_messages` | Collapse `status`+`stage` into one stage; dedupe 106 repeated firms; rows already in INVESTORS linked by `investor_id`. |
| LI_OUTREACH | 146 | `prospects` (channel linkedin) | Same lifecycle as ONBOARDING. |
| BOUNCES | 381 | `email_suppressions` (182 addresses) + `deal_events` | Row-number links dropped; link by address. |
| RUN LOG | 293 | `automation_runs` | `skip_reasons` text → `counts` jsonb. |
| ERROR LOG | 4,336 | `automation_errors` | Import last 30 days only; drop exact duplicates. |
| DEFERRED | 22,541 | **not migrated** | Noise. New design logs a skipped thread once (unique on thread + reason) with 30-day retention. |
| SCREEN_2026-11-02 | 65 | **archive** (CSV in backups) | One-off. If scoring becomes regular: `startup_scores` table. |
| PIPELINE_BACKUP ×2 | 12,260 ×2 | **not migrated** | Corrupt; replaced by `audit_log` + point-in-time recovery. |
| READ ME | — | docs | Stale. |

**Supabase tables retired after cut-over:** `pipeline_deals`, `shares`, `replies`,
`pipeline_sync_runs`, `contact_sync_runs`, `startup_decks`, `startup_mis_files`, `docs`,
`portal_meetings`, `meeting_conclusions`, `investor_thesis`, `investor_notifications`, `name_alias`
(each folded into the table named in §5.2; kept read-only for 30 days, then dropped).

---

## 7. API-call budget: today vs. this design

Measured from saved n8n executions 30 Nov – 2 Dec 2026 (three weekdays) and the live workflow
definitions. 72 of 209 workflows are active; about 46 touch the sheet or Supabase. Figures marked
~ are inferred from node types.

### 7.1 Today

| Per weekday | Senders paused (now) | Senders at ~20 sends each | At caps |
|---|---|---|---|
| Google Sheets API calls | ~500 | ~1,000–1,200 | ~1,700+ |
| Supabase REST calls | ~2,860 | ~3,100 | ~3,300 |
| n8n executions | ~800–1,000 | ~800–1,000 | — |

**Where it goes:**

| Consumer | Calls / day | Why it's waste |
|---|---|---|
| SYNC-PIPELINE (every 15 min, every day) | 96 Sheets + **~2,016 Supabase** | Re-reads all 8,758 PIPELINE rows and re-upserts them 96× a day whether anything changed or not. 65–70% of all Supabase traffic. |
| 4 hourly syncs (BOOK, CONTACTS, DECKS, MATCH-PROFILE) | 96 Sheets + 288 Supabase | Same: full copy of a tab every hour. |
| Whole-tab PIPELINE reads | **~230–260 / day** | Reply Detection reads the whole tab 80× a day to look up a handful of thread ids; hygiene audit ~20×; write tool, find tool, engine, report, senders. ~300,000 cells per read. |
| Senders A–D | ~360–540 Sheets + ~240 Supabase when sending | Read 9 tabs per run, then 4–6 calls per send. |
| AGENT TOOL read the book | ~115 Sheets | Any tab except PIPELINE can be read unbounded. |
| Work queue | ~200 Supabase | 6 separate reads per call. |
| MAIL-HISTORY, CAL-SYNC | ~195 + ~112 Supabase | Upsert, then separate resolve / classify RPCs. |

### 7.2 This design: the call surface n8n gets

n8n gets **one API: a set of `SECURITY DEFINER` functions** called through PostgREST
(`/rpc/...`). No table access. Every function checks `app_config.global_pause` (where it
matters), runs under `statement_timeout = 5s`, and returns a clear error that makes the workflow
**stop, not guess** (decoupling plan §5).

| Function | Replaces | Calls |
|---|---|---|
| `claim_due_sends(mailbox, limit)` | senders reading 9 tabs + per-send lookups | 1 per run; returns rendered messages, locks them, honours pause + caps + suppressions |
| `complete_send(message_id, gmail_id, idempotency_key)` | PIPELINE update + INVESTORS lock + `shares` POST | 1 per send (idempotent: a retry can't double-record) |
| `match_threads(thread_ids[])` | Reply Detection's whole-tab read | 1 per run |
| `record_replies(items jsonb)` | PIPELINE update + DEFERRED + ERROR LOG appends | 0–1 per run |
| `ingest_mail(mailbox, items jsonb)` | mail_log upsert + resolve_mail + classify_replies | 1 per mailbox per run (was 3) |
| `ingest_calendar(items jsonb)` | cal_events upsert + resolve_meetings | 1 per run (was ~8) |
| `work_queue(owner)` | 6 reads | 1 per call |
| `read_*` named queries (`read_deal`, `read_startup`, `read_investor`, `read_board`, …) | read the book, find-startup, hygiene audit, DB-READ | 1 per call, bounded rows (also fixes DB-READ failing hourly because agents send raw SQL) |
| `write_deal_update(deal_id, patch, idempotency_key)` | write PIPELINE tool, guarded cell write | 1 per call, audited |
| `run_start(workflow)` / `run_finish(id, counts)` / `log_error(...)` | RUN LOG, ERROR LOG, `*_sync_runs` | 2 per run |
| `next_rematch_batch(limit)` | ENGINE-DAILY reading 6 tabs | 1 per engine run; only investors/startups whose criteria changed |

### 7.3 Today vs. this design (per weekday)

| Consumer | Today | This design |
|---|---|---|
| SYNC-PIPELINE + 4 hourly syncs | 192 Sheets + ~2,300 Supabase, 192 executions | **0** (workflows deleted) |
| Senders A–D (~20 sends each) | ~360–540 Sheets + ~240 Supabase | ~90 Supabase (4 runs × (claim + start/finish) + 80 completes) |
| Reply Detection (80 runs) | 80–160 Sheets (whole tab) | ~100 Supabase (match + occasional record) |
| MAIL-HISTORY + CAL-SYNC | ~307 Supabase | ~80 |
| Work queue + heartbeat | ~234 | ~67 |
| Agent reads/writes (read the book, hygiene, find, write, docs, diary) | ~180 Sheets | ~180 Supabase, each bounded |
| Portal write-backs (founder, thesis) | ~18 n8n runs + ~30 Sheets | **0** (portal writes the database itself) |
| ENGINE-DAILY | 9–18 Sheets (6 tabs incl. all of PIPELINE) | 3–6 Supabase |
| Founder + investor portals | 1 query per page load | 1 query per page load + Realtime pushes (no polling) |
| **Total** | **~1,000–1,200 Sheets + ~3,100 Supabase** | **0 Sheets + ~550–650 Supabase** |

Roughly an **80–85% drop in API calls**, about 200 fewer n8n executions a day, and the 840,000
row-writes a day that SYNC-PIPELINE does today disappear completely. For comparison, the
hand-drawn diagram's "portals fetch every 30 min" would add 96 full fetches a day (2 panels × 48)
on top, and still leave portals up to 30 minutes stale.

### 7.4 Audit findings that affect the migration

These came out of the same audit. None was changed; they are recorded so the migration fixes them.

1. **Fixed 6 Dec 2026.** **ENGINE-DAILY has no GLOBAL_PAUSE check.** It keeps writing PIPELINE while senders are paused.
   (It doesn't send email.) In the new design `next_rematch_batch` honours the pause.
2. **Several workflows described as "Inactive until launch" are active and running:**
   PORTAL-THESIS-WRITEBACK (38 runs in 3 days), PORTAL-FOUNDER-WRITEBACK (16), PORTAL-MEET-CREATE
   (1 run on 1 Dec, a calendar insert), SYNC-MATCH-PROFILE, FF-CONCLUSIONS-SYNC.
3. **Inactive sub-workflows still execute when an agent calls them** (an unpublished reply tool ran
   52 times on 1 Dec). "Inactive" is not a safety switch for agent tools.
4. **Fixed 6 Dec 2026.** **The write-PIPELINE tool's `dry` flag does not stop the write.**
5. **DB-READ fails about once an hour**: agents send raw SQL instead of a query name.
6. **Several webhooks have no authentication** (SYNC-BOOK, BOUNCE-WATCH, ONB-TRACK, the Weekly
   Founder Update GET hooks). The Automation API in §7.2 requires a key on every call.
   **6 Dec 2026:** the unused SYNC-BOOK, BOUNCE-WATCH and ONB-TRACK hooks are switched off; the
   Weekly Founder Update hooks stay open by the client's choice until the new design replaces them.
7. **Handbook is stale:** 72 active workflows (not 65), SYNC-PIPELINE every 15 min (not 5),
   sender times and caps changed (now 50/day total, 25 new), sender H and a new "Agent Tasks"
   spreadsheet are undocumented. The deletion gate in the decoupling plan §6.5 must use this
   audit's list, not the handbook's.

---

## 8. Change notes

Version 1 was frozen on 9 Dec 2026. Every later change to the tables gets a dated line here before its
migration is written.

| Date | Change | Why |
|---|---|---|
| 9 Dec 2026 | v1 frozen. Added `permissions`, `team_permissions`, `team_members.is_super_admin`; `original_amounts` on `startups`, `investor_criteria`, `deals`; `startups.status` 'onboarding' + `onboarded_by/at`; `onboard_startup()`; `app_config.fx_usd_inr`; visibility template seed | Client sign-off answers (`DELIVERY-PHASES.md` §8.1, §7.4–7.5) |
| 9 Dec 2026 | Phase 1 migrations `0002`–`0006` written. Where v1 meets a table that already exists and is written by the sheet syncs (`startups`, `investors`, `startup_contacts`, `startup_match_profile`, `matches`, `meetings`, `mail_log`, `chat_threads`), only optional columns are added. `startups.status` (an enum the syncs write) stays; the v1 value is the new `startups.lifecycle_status` until Phase 2 retires the enum. `meetings.held` stays next to the new `meetings.status`. Unique emails on `startup_contacts`, `startup_id` as the key of `startup_match_profile`, and the chat foreign keys (added `NOT VALID`) are enforced in Phase 2 after cleaning. Audit and version triggers on those existing tables also wait for Phase 2. `prospect_messages`, `send_limits` and the visibility sections are written out in full; `deal_events.kind` gained `bounced` and `status_changed`. | Phase 1 must not change anything today's syncs, n8n or portals use. Today's rows would fail the stricter rules before the Phase 2 clean-up |
