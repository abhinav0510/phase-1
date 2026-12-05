# Pilot sheet → Supabase: data migration runbook

Draft: 3 December 2026. Status: **plan only. Nothing in this document has been run.**

Companions:
- `DB-CRM-MIGRATION-AND-DECOUPLING-PLAN.md`: why, the failure modes F1–F7, the Automation API, the deletion gate (§6.5).
- `DB-SCHEMA-DESIGN.md`: the target tables (§5), the sheet profile (§4), the tab → table map (§6), the n8n audit (§7).

This runbook is the *how*: the exact steps to move every row of the Pilot sheet and the documents
sheet into Supabase, switch every reader and writer over, and get to the point where the founder can
delete the sheet safely.

> Public repo: table, tab and workflow names only. No emails, keys, tokens or sheet URLs.

---

## 1. Ground rules (the things that make it fail-proof)

| # | Rule | What it prevents |
|---|---|---|
| R1 | **The sheet stays the master copy until a tab is formally cut over.** For each tab there is one moment when ownership moves, never two writable copies at once. | Two sources of truth (F6) |
| R2 | **Additive only until cut-over.** New tables are created next to the old ones. Nothing existing is altered or dropped until its replacement has run cleanly for a week. | Breaking the live portals or n8n mid-migration |
| R3 | **The loader is re-runnable.** Running it twice on the same snapshot gives the same result (upsert on the legacy key, no blind inserts). | Duplicates from a retry |
| R4 | **No row disappears silently.** Every source row ends in exactly one bucket: *loaded*, *merged into another row*, *quarantined for review*, or *excluded by rule*. The counts must add up to the source count, per tab. | Lost data nobody notices |
| R5 | **Every step has a written rollback and a go/no-go check.** If a check fails, the step stops; nobody "fixes forward" in production. | Half-finished cut-overs |
| R6 | **Deal sharing is paused for every cut-over that touches sending** (PIPELINE, CONFIG, TEMPLATES, INVESTORS). It is unpaused only after the checks pass. | Wrong or double emails to investors |
| R7 | **A fresh backup before every load and every cut-over**, plus a restore test before the first one. | No way back |
| R8 | **Forgotten readers must fail loudly, not quietly.** After a tab is cut over it is protected and renamed (§6.4), so any workflow still using it errors and alerts instead of reading stale data. | A stale reader that "works" for weeks |
| R9 | **Standing rules hold throughout.** Founder-saved data wins over the sheet (26 Nov decision). Agent-written fields are never overwritten by the migration. The service-role key stays server-side. | Overwriting founder or agent data |
| R10 | **One person runs each step, one person checks it.** The founder signs off the PIPELINE cut-over and the final deletion. | Single point of human error |

---

## 2. Pre-flight: fix these before any data moves

These came out of the 2 Dec audit (`DB-SCHEMA-DESIGN.md` §7.4). Each one makes a later step unsafe.

| # | Fix | Why it must come first |
|---|---|---|
| P1 | Switch on a **shared n8n error workflow** that alerts on every failed run | Without it, the "fail loudly" design (R8) has nobody to tell |
| P2 | Add the **GLOBAL_PAUSE check to ENGINE-DAILY** | It writes PIPELINE while senders are paused; during a cut-over freeze it would write into a frozen tab |
| P3 | Make the write-PIPELINE tool's **`dry` flag actually stop the write** | Rehearsals rely on dry runs |
| P4 | Put a **shared secret on every open webhook** (SYNC-BOOK, BOUNCE-WATCH, ONB-TRACK, Weekly Founder Update GET hooks) | Anyone could trigger writes mid-migration |
| P5 | **Settle which portal workflows are really live** (PORTAL-THESIS-WRITEBACK, PORTAL-FOUNDER-WRITEBACK, PORTAL-MEET-CREATE run despite "inactive until launch") | They write to the sheet; we need to know every writer before freezing |
| P6 | **Freeze the sheet's shape**: no new tabs, columns or renamed headers from now until cut-over, without telling the migration owner | The loader maps columns by header name; a surprise column is silently unmapped |
| P7 | **Restore test** of the Supabase backup (the weekly B2 backup) on a scratch project, timed | R7 is meaningless without a proven restore |
| P8 | Update the **workflow inventory** to the audited numbers (72 active, 209 total, sender H, the Agent Tasks book) | The deletion gate is a checklist built from this list |

**Go/no-go for Stage 1:** P1–P8 done and written up.

---

## 3. The pipeline at a glance

```
 Google Sheets                     Supabase
 ─────────────                     ─────────────────────────────────────────────────────
 Pilot sheet  ──(1) snapshot──▶  cold archive (dated file + checksum)
 Docs sheet         │
                    └─(2) land──▶  staging.raw_<tab>      every cell as text, + row number,
                                                           snapshot id, row hash. Never edited.
                                        │
                                        ▼ (3) transform (versioned SQL functions)
                                   migration.id_map        legacy key → new id, per tab
                                   migration.issues        quarantined rows + reason
                                        │
                                        ▼ (4) load (upsert on legacy key)
                                   public.<new tables>     deals, investors, prospects, …
                                        │
                                        ▼ (5) verify
                                   migration.checks        every check, every run, pass/fail
```

Three schemas keep the stages apart:
- `staging`: raw copies of the sheet. Read-only to everyone except the loader.
- `migration`: id map, issues, check results, run log. Team-only.
- `public`: the real tables from `DB-SCHEMA-DESIGN.md` §5.

None of `staging` or `migration` is exposed to the portals or to n8n.

---

## 4. Stage-by-stage

### Stage 0 — Pre-flight (§2)
Done when P1–P8 pass. About 1 week.

### Stage 1 — Build the empty target (additive)

1. Write migrations `011`… for the new tables, constraints, indexes, RLS and triggers
   (`audit_log`, `updated_at`, `version`). Include `legacy_*` columns on every table that
   comes from the sheet (`legacy_deal_id`, `legacy_sheet_row`, …), unique where the source
   key is unique.
2. Create `staging` and `migration` schemas and their tables.
3. Apply first to a **Supabase branch** (a throwaway copy of the project), then to production.
   Nothing reads the new tables, so production behaviour is unchanged.

**Check:** the existing portals and every n8n workflow behave exactly as before (compare one
day of n8n error counts and portal page loads before vs after).
**Rollback:** drop the new schemas and tables; nothing depends on them.

### Stage 2 — Snapshot and land

1. Read every tab with the Sheets API `batchGet`, twice:
   - `UNFORMATTED_VALUE` + serial dates: the exact values;
   - `FORMATTED_VALUE`: what people saw (kept for the audit trail and for awkward cells).
2. Write both to a dated file in the cold backup with a SHA-256 checksum. This file is the
   **legal record of the sheet on that day**; it is also what the founder will rely on after
   deletion.
3. Load the snapshot into `staging.raw_<tab>` with `snapshot_id`, `sheet_row`, `row_hash`.
4. Record per tab: rows read, columns, header list. **Abort if the headers differ from the
   expected list** (P6 broken).

Reading the sheet costs about 25 Sheets API calls per snapshot (one batchGet per group of tabs).

### Stage 3 — Clean and resolve (the hard part)

All rules live in versioned SQL functions, so a rehearsal and the real run do exactly the same.

**3.1 Resolve identities first, in this order:**

| Order | Entity | Rule | Expected to need review |
|---|---|---|---|
| 1 | Team members, mailboxes | Map the 5 naming schemes (first names, two spellings, mailbox local parts, full addresses, MB2–MB6) to one list | ~0; a fixed table you approve once |
| 2 | Startups | Normalised name (lowercase, letters and digits only, "(USA)"-type suffixes removed) → one `startup_id`; every spelling seen goes into `startup_aliases` | 1 case-only difference; Founders Info 27 rows |
| 3 | Investors (firm) and contacts (person) | Split "Firm - Person" and "Firm (…)"; email is the strongest signal for the person; firm by normalised name | 37 names / 184 PIPELINE rows unresolved; 1 duplicate name |
| 4 | Deals | Keep the sheet `deal_id` as `legacy_deal_id`. One deal per startup × firm; the 72 duplicate pairs merge into the most advanced row (tie → latest contact), and the other row's history becomes `deal_events` | 72 pairs, all logged |

**3.2 Field rules:**
- Booleans: Yes / yes / YES / TRUE / Y → `true`; No / blank → `false`; anything else → issue.
- Money: "INR 8 Cr" → 8; "US$1M" → converted at a fixed, recorded rate; "Undisclosed" → null + flag.
- Stages and enums: a mapping table for each (`deal_status` 46 values, `investor_response`
  prefixes, `next_action` states). **Every value must map; an unmapped value is an issue, never a guess.**
  The original text is always kept in a `note` / `legacy_text` column.
- Dates: serial numbers converted in IST; mixed date/datetime columns kept as `timestamptz`;
  unparseable → issue.
- Misplaced values (Gmail ids in `fu3_done`, Message-IDs in `thread_id`, URLs in `ask_fields`):
  moved to the right column by pattern where unambiguous, otherwise issue.
- Wide columns to rows: `fu1..3` → `deal_messages`; document links → `startup_documents`;
  comma lists → link tables.

**3.3 Which source wins when two disagree:**

| Field kind | Winner | Why |
|---|---|---|
| Founder-owned (profile, highlights, raise, docs uploaded in the portal) | **Supabase portal data** | 26 Nov decision: founder's saved data is final |
| Agent-written (`investor_response`, `pass_reason`, meeting outcomes, notes) | **Sheet, copied verbatim** | Never overwrite agent data |
| Investor thesis edited in the investor portal | **Portal edit**, older sheet version kept in `investor_criteria_history` | Same principle as founders |
| Deal owner: PIPELINE vs STARTUPS (2,398 differ) | **PIPELINE row** (treated as a per-deal override) unless you decide otherwise (§8) | It's what the senders actually used |
| Investor email: PIPELINE vs INVESTORS (536 differ) | Both kept as contacts of the firm; the one used on the latest send is primary | Losing an address that worked is worse than an extra contact |
| `active`: STARTUPS vs STARTUP_PROFILE (11 differ) | **Human decision** before cut-over | No safe automatic answer |

**3.4 Quarantine, not drop.** Anything that breaks a rule goes to `migration.issues` with the tab,
sheet row, the rule broken and the raw value. The CRM gets a temporary **Migration review**
screen listing them; the team fixes each one (in the sheet, while it is still the master), and
the next run picks up the fix.

**3.5 Excluded by rule (decided once, written down):**
- DEFERRED (22,541 rows): not migrated; archive only.
- PIPELINE_BACKUP ×2: not migrated; archive only.
- THESIS SNAPSHOT, SCREEN_2026-11-02, READ ME: archive only.
- ERROR LOG older than 30 days and exact duplicates: archive only.

### Stage 4 — Load
1. Upsert into `public` tables on the legacy key, inside one transaction **per tab group**,
   in dependency order: team → startups → investors/contacts → criteria → deals →
   messages/events → meetings → queues → logs.
2. Write every legacy key → new id pair to `migration.id_map`.
3. If any statement fails, that group rolls back completely and the run stops.

### Stage 5 — Verify (automatic, every run)

| Check | Pass condition |
|---|---|
| Row accounting (R4) | For every tab: loaded + merged + quarantined + excluded = source rows, exactly |
| Referential integrity | Zero orphan foreign keys; zero deals without a startup and a firm |
| Uniqueness | No duplicate live deal per startup × firm; no duplicate legacy keys |
| Business totals | Per startup and per owner: deals shared, follow-ups sent, replies, meetings, passes equal the sheet's counts (allowing only the logged merges) |
| Daily totals | Sends per day per mailbox since March equal the sheet's `date_shared` counts |
| Field sample | 50 random deals, 20 random investors, all startups compared field by field against the snapshot |
| Portal parity | Each founder dashboard's numbers from the new tables equal what it shows today |
| Report parity | Today's DAILY-REPORT numbers recomputed from a view equal the emailed ones |
| Quarantine size | Under an agreed ceiling (proposal: under 1% of rows, and zero in CONFIG, TEMPLATES, STARTUPS) |

Results go to `migration.checks`. **A single failed check stops the run.**

### Stage 6 — Rehearse three times
Full Stages 2–5 on a **Supabase branch**, three times, a few days apart:
1. First run: find the surprises; extend mapping tables; grow the issues list.
2. Second run: the team has cleaned the quarantined rows in the sheet; the issues list should shrink.
3. Third run: timed end to end. This is the timing you plan the cut-over freeze around.

**Go/no-go for production load:** the third rehearsal passes every check with no code change since.

### Stage 7 — Shadow period (sheet still master), about 2 weeks
1. Run Stages 2–5 into production **every night** from a fresh snapshot (re-runnable, R3).
2. Produce a nightly **diff report**: what changed in the sheet today and whether the database
   followed. Any drift is a bug in the loader, fixed before cut-over.
3. Build and use the CRM **read-only** over the new tables. The team checks that what they see
   matches the sheet. Their complaints are the best test suite you have.
4. Build the Automation API functions (`DB-SCHEMA-DESIGN.md` §7.2) and test them against the
   shadow data with dry-run senders. **No workflow uses them yet.**

**Go/no-go for the first cut-over:** 5 business days in a row with a clean diff report and all checks green.

---

## 5. Cut-over order (lowest risk first)

Each tab group moves on its own, with its own freeze, checks and watch period. PIPELINE goes last
because it is the one that sends email.

| Wave | Tab group | Readers/writers to switch | Pause sending? | Watch |
|---|---|---|---|---|
| 1 | RUN LOG, ERROR LOG, DEFERRED (writers only) | Senders, Reply Detection, Thesis-watch append to `automation_runs` / `automation_errors` instead | No | 3 days |
| 2 | CONFIG (incl. GLOBAL_PAUSE), TEMPLATES | Senders and ENGINE-DAILY read `app_config` / `email_templates`; CRM pause button live | **Yes** | 3 days |
| 3 | Documents sheet, Founders Info | SYNC-DECKS, SYNC-CONTACTS retired; document and contact agent tools repointed | No | 3 days |
| 4 | STARTUPS, STARTUP_PROFILE | SYNC-BOOK (startup half), SYNC-MATCH-PROFILE retired; PORTAL-FOUNDER-WRITEBACK retired (portal writes the DB itself); guarded cell write repointed | **Yes** (senders read STARTUPS) | 5 days |
| 5 | INVESTORS, INVESTOR_CRITERIA, BOUNCES | SYNC-BOOK retired; PORTAL-THESIS-WRITEBACK retired; AUTO Mail corrections, Thesis-watch, BOUNCE-WATCH repointed | **Yes** | 5 days |
| 6 | DEAL_OPS, FOLLOWUP_DIARY, THESIS_ASK, ONBOARDING, LI_OUTREACH | Diary tools, ONB-* workflows, LI-OUTREACH-WRITE, ask sender repointed | Yes for ONBOARDING sends | 5 days |
| 7 | **PIPELINE** | Senders A–D (then E–H), Reply Detection ×4, ENGINE-DAILY, write-PIPELINE, hygiene audit, find-startup, read-the-book, DAILY-REPORT, Weekly Founder Update; then SYNC-PIPELINE retired | **Yes** | 10 business days |
| 8 | Agent Tasks book (MANUAL, NEW MAILBOX REPLIES) | Agent task tools write a `tasks` table | No | 3 days |

---

## 6. The cut-over procedure (same for every wave)

### 6.1 Before (the day before)
- Announce the freeze window to the team; the CRM shows a banner.
- Fresh backup (R7). Confirm last night's shadow run was green.
- Prepare the n8n changes as **new workflow versions, not yet published**, so going back is
  "restore previous version".

### 6.2 During (the freeze window; aim for under 2 hours, PIPELINE on a weekend morning)
1. **Pause** sending if the wave needs it (R6): set CONFIG!B19 **and** `app_config.global_pause`.
2. **Freeze the tab(s)**: protect the ranges so only the migration owner can edit; confirm no n8n
   run is in progress for the workflows in this wave.
3. **Final snapshot → land → load → verify** (Stages 2–5) for this tab group only.
4. **All checks green?** If not → stop, unprotect, unpause, nothing changed. (No-go.)
5. **Publish** the new workflow versions for this wave; unpublish/retire the sync for this tab.
6. **Smoke test**: run each switched workflow once in dry mode; check its result in the CRM.
7. **Rename the tab** to `MOVED_<TAB>_<date>` and leave a note in A1 (R8). Any forgotten reader
   or writer now errors, and P1 alerts you.
8. **Unpause** — for PIPELINE: one sender first, with a low cap (5 sends), then the rest the
   next day.

### 6.3 After (the watch period)
- Daily: error workflow empty for this wave; CRM numbers match yesterday's; no alerts from a
  renamed tab.
- For PIPELINE: compare each day's sends, replies and follow-ups with the pattern before the
  cut-over; check `deal_messages` has no duplicate idempotency keys and no investor got two
  first emails.

### 6.4 Rollback (any time in the watch period)
1. Pause sending.
2. Rename the tab back and unprotect it.
3. Restore the previous workflow versions in n8n.
4. **Replay** what changed in the database since the cut-over back into the tab: export the
   `audit_log` rows for this tab group since the cut-over moment and apply them to the sheet
   (a small script, rehearsed in Stage 6; the window is short, so the change set is small).
5. Unpause. The sheet is master again; the loader goes back to nightly shadow runs.

After the watch period passes, the wave is **closed**: the previous workflow versions and the
renamed tab stay untouched until the deletion gate, but rollback is no longer the plan.

---

## 7. Final decommission (the deletion gate)

Only after all 8 waves are closed:

1. **Zero readers, proven from logs:** n8n executions show no Sheets calls to either file for a
   full business week, and Google Drive file activity on both files shows no automated access.
   (Some workflows don't save successful runs; Drive activity is the backstop.)
2. **Final archive:** one last snapshot (§4 Stage 2) of both files, all tabs, both value modes,
   checksummed, stored in the cold backup **and** a second location. Test-open it.
3. **Retire the old Supabase mirror tables** (`pipeline_deals`, `shares`, `replies`, sync-run
   tables, etc. — list in `DB-SCHEMA-DESIGN.md` §6): read-only for 30 days, then dropped after
   a backup.
4. **The founder deletes the sheet**, deliberately. This is the only irreversible step.

---

## 8. What can go wrong and what catches it

| Failure | Caught by | Response |
|---|---|---|
| Someone adds a column to a tab mid-migration | Header check in Stage 2 | Run stops; mapping updated; rerun |
| A value we've never seen (new status text) | Unmapped-value rule → issue | Quarantined; mapping table extended |
| Two rows collapse into one wrongly | Row accounting + business totals | Run stops; merge rule fixed |
| Loader run twice / retried | Upsert on legacy key (R3) | No effect |
| Supabase slow or down during a cut-over | Final load is one transaction per group | Rolls back; no-go; try another day |
| Supabase down after cut-over | Automation API fail-safe (decoupling plan F1) | Senders abort, don't send; alert fires |
| Partial send (email went, status write failed) | Outbox + idempotency key (decoupling plan F2) | Next run skips; no double email |
| A workflow nobody listed still uses the sheet | Renamed tab → loud error → P1 alert | Repoint it; rename back only if needed for rollback |
| Team keeps editing the sheet out of habit | Protected ranges + renamed tab | Edit blocked; CRM is the only place |
| Wrong data discovered weeks later | `audit_log` + nightly backups + the dated snapshots | Fix forward from the snapshot; full history kept |
| Need to undo a wave | §6.4 rollback, rehearsed | Sheet is master again within an hour |

---

## 9. Rough timeline

| Weeks | Work |
|---|---|
| 1 | Stage 0 pre-flight (P1–P8) |
| 2–3 | Stage 1 schema; loader and mapping tables; Migration review screen |
| 4 | Stage 6 three rehearsals on a branch |
| 5–6 | Stage 7 shadow period; CRM read-only; Automation API built and dry-run tested |
| 7–9 | Waves 1–6, one or two a week |
| 10–11 | Wave 7 (PIPELINE) + 10-day watch; wave 8 |
| 12 | Deletion gate |

About **12 weeks**, with deal sharing paused only during the short freeze windows of waves 2, 4, 5,
6 and 7 (a few hours each), not for weeks.

---

## 10. Decisions needed before Stage 1

1. **Deal owner** when PIPELINE and STARTUPS disagree (2,398 rows): per-deal override (proposed) or always the startup's owner?
2. **US$ conversion rate** for money fields, and whether to store the original currency too (proposed: yes).
3. **Quarantine ceiling** for go/no-go (proposed: under 1% of rows overall, zero in CONFIG, TEMPLATES, STARTUPS).
4. **ERROR LOG retention** (proposed: last 30 days migrated, the rest archived).
5. **Cut-over windows**: which mornings sending can be paused (proposed: Saturday mornings IST for waves 2, 4, 5 and 7).
6. **Who checks each step** (R10), and confirming the founder signs off wave 7 and the deletion.
7. **Timing against the Phase 2 rule**: no Phase 2 commits before launch. Pre-flight fixes P1–P5 are n8n changes; the schema and loader are repo changes and wait for that rule to lift.
