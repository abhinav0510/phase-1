# Final shift: CRM editing and WF1/WF2 on the database

Status: design for review, 18 Dec 2026. Built and tested locally first; nothing is deployed, published
in n8n or changed in production until the whole shift is ready (owner's decision, 18 Dec 2026).

Decisions taken (18 Dec 2026):
- Edits go to the database only. Nothing is written back to the Pilot sheet.
- CRM editing is built now and stays **off** until the shift day. Until then the sheet is the master and
  the nightly refresh would overwrite any CRM edit.
- The shift covers WF1, WF2, the reply agent's tools, AUTO Mail corrections and the portal
  write-backs. The onboarding workflows stay on the sheet for a later follow-up.
- A 3-day shadow run comes before the switch.

## 1. What WF1 and WF2 use today (n8n map, 18 Dec 2026)

| | Reads from the sheet | Writes to the sheet | Settings (CONFIG, looked up by key) |
|---|---|---|---|
| WF2-SENDING (4 mailbox runs, weekdays 08:00–10:00 IST) | CONFIG, TEMPLATES, PIPELINE, STARTUPS, INVESTORS, ONBOARDING, BOUNCES, ERROR LOG | PIPELINE (send write-back, follow-ups, bounce HOLD, digest rows), INVESTORS (last_contacted_any, contacted_by), ONBOARDING, ERROR LOG, RUN LOG | GLOBAL_PAUSE, DAILY_NEW_SENDS, FU1/2/3_DAYS, INVESTOR_LOCK_DAYS, MANUAL_STARTUPS, DIGEST_*, TIMEZONE, OWNER_A–D (check only) |
| WF1-MATCHING (matching 07:25/14:25/17:25, opener :33, thesis check 20:00–23:00) | INVESTOR_CRITERIA, STARTUP_PROFILE, PIPELINE, INVESTORS, STARTUPS, CONFIG | PIPELINE (matches, next_due, opener_line), INVESTOR_CRITERIA, INVESTORS!L (why_line), THESIS_VERIFY_LOG | GLOBAL_PAUSE (matching only), MANUAL_STARTUPS, MIN_ROUND_TO_CHEQUE, RESHARE_*, OPENER_*, THESIS_VERIFY_* |

Fixed in code today (not changeable from CONFIG): WF2's send times, max 3 follow-ups, blocked investors
list, mailboxes; WF1's matching caps (1 per investor per day, 5 per week, 25 per owner per day, 10–15 per
startup per week, horizon). The pause does not stop the reply agent or WF1's opener and thesis steps.

## 2. Settings in the database

`app_config` stays the one place for settings. A new `setting_rules` table describes each editable
setting, so the CRM screen, the checks and n8n all use one list:

| Column | Meaning |
|---|---|
| key | the database key, e.g. `daily_new_sends` |
| sheet_key | the CONFIG name n8n uses today, e.g. `DAILY_NEW_SENDS` |
| kind | `switch`, `int`, `list`, `text` |
| min / max | allowed range for numbers |
| permission | `controls.pause`, `controls.caps` or `records.edit` |
| used_by | WF1, WF2, reply agent |
| label, help | plain words for the CRM |

Settings that get rows (all values copied from CONFIG on the shift day):
- Pause: `global_pause`.
- WF2 sending: `daily_new_sends`, `fu1_days`, `fu2_days`, `fu3_days` (per step, as WF2 uses them),
  `investor_lock_days`, `new_per_investor_day`, `new_per_investor_week`, `new_per_startup_week`,
  `manual_startups`, `blocked_investors` (moves the code list into settings), `digest_investors`,
  `digest_no_fu`, `digest_exclude_startups`, `digest_deals_per_email`, `digest_per_week`.
- WF1 matching: `match_cap_investor_day`, `match_cap_investor_week`, `match_cap_owner_day`,
  `match_cap_startup_week`, `min_round_to_cheque`, `reshare_after_days`, `reshare_max_per_pair`,
  `reshare_max_per_run`, `opener_max_per_run`, `thesis_verify_max_per_night`, `thesis_verify_per_run`.
  (The caps move out of WF1's code; their current code values are the starting values.)
- Mailboxes (OWNER_A–D): the `mailboxes` table, one row per sending mailbox, with its daily cap.

Rules:
- Caps above `safe_ceiling_per_mailbox` (120) need the `controls.caps_above_safe` permission.
- Every change goes to `audit_log`: who, when, old → new. The Settings tab shows the history.

## 3. Editing in the CRM

All edits go through database functions. The page never writes tables directly.

| Function | Can change | Never changes |
|---|---|---|
| `crm_set_setting(key, value, expected)` | one setting, checked against `setting_rules` | |
| `crm_update_startup(id, version, changes)` | lifecycle status / pause reason, bucket, owner, notes | anything the founder saved (founder data is final) |
| `crm_update_investor(id, version, changes)` | status, do-not-contact, contact person, notes | agent-written fields (why_line, thesis checks) |
| `crm_update_deal(code, version, changes)` | next action, due date, notes, paused | send history, replies, stage set by senders |

Each function:
1. Refuses unless the `crm_editing` switch is on (off until the shift day).
2. Checks the caller's permission (`records.edit`, `controls.pause`, `controls.caps`).
3. Checks the version: if someone else saved first, it stops with "changed by X at T, reload".
4. Writes one row and records it in `audit_log`.

## 4. WF1 and WF2 on the database (with the fewest code changes)

WF1 and WF2 are large Code-node workflows built around sheet rows. To keep the rewiring small and the
risk low, the database gives them the **same shapes they read from the sheet today**:

- `n8n_read_tabs(tabs[])` returns, for each tab, the header row and rows with the same column names
  as the sheet (PIPELINE, STARTUPS, INVESTORS, INVESTOR_CRITERIA, STARTUP_PROFILE, TEMPLATES, and
  CONFIG built from `app_config`). One HTTP node replaces each Sheets batchGet node.
- Write functions take the same column names the workflows write today:
  `n8n_pipeline_update(rows)` (keyed by deal_id), `n8n_pipeline_append(rows)`,
  `n8n_investors_update(rows)`, `n8n_criteria_update(rows)`, `n8n_log_error(...)`, `n8n_log_run(...)`.
  Each one is all or nothing, ignores repeats (the same call twice records once), and refuses while
  the pause is on, where the step must stop.
- A dedicated database role for n8n can call only these functions (plan Phase 4), not read or write
  tables directly.

The matching, sending and follow-up logic in the Code nodes stays as it is. That is what makes a
3-day shadow run meaningful: the same logic on the same data must make the same decisions.

The pause then stops everything: WF2, all WF1 branches, and the reply agent (its tools check
`global_pause` before any write or send).

## 5. Other workflows on the shift day

| Workflow | Change |
|---|---|
| Reply agent tools: write PIPELINE, follow-up diary, guarded cell write | database versions using the functions above |
| Reply agent tools: read the book, find the startup, startup profile | read through `n8n_read_tabs` |
| AUTO Mail corrections | `n8n_investors_update` |
| PORTAL-FOUNDER-WRITEBACK, PORTAL-THESIS-WRITEBACK | switched off; the portals already save to the database |
| SYNC-PIPELINE, SYNC-BOOK, SYNC-CONTACTS, SYNC-DECKS, SYNC-MATCH-PROFILE, nightly refresh, sheet export | switched off |
| WF1-SHADOW-COMPARE, WF2-SHADOW-COMPARE | pointed at the database versions for the shadow run |

## 6. Order of work

1. Database: `setting_rules`, missing settings, `crm_*` edit functions, `n8n_*` read/write functions,
   the n8n role. Tested locally against a copy of the live data.
2. CRM: Settings tab editable; edit forms on the startup, investor and deal panels; history.
   Hidden behind `crm_editing`.
3. n8n: database copies of WF1, WF2 and the reply agent tools, built **inactive** (only after the
   owner OKs touching n8n).
4. Shadow run, 3 working days: the database copies run dry next to the live ones; a daily report of
   every difference. Fix until they agree.
5. Shift, on a weekend morning, with the pause on: final load from the sheet → switch flags →
   activate the database copies, deactivate the old ones → switch off the sync workflows and the
   nightly refresh → turn on `crm_editing` → make the sheet view-only. Rollback: reactivate the old
   versions and turn the nightly refresh back on (under an hour).

## 7. Testing locally

- SQL functions: the same database image as CI (Docker on this Mac) with the migrations and the fake CI
  seed, plus contract tests for each function: normal case, paused, cap reached, version conflict,
  repeated call, missing permission.
- Real data: the practice database `phase1_nightly` on the server (a copy of the live data that never
  leaves the server, as the standing rules require for contact details). Not production.
- CRM: the existing fake database and browser tests, with editing switched on.
- n8n copies: dry runs against the local or practice database only.
