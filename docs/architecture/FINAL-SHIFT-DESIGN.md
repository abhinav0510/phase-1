# Final shift: CRM editing and WF1/WF2 on the database

Status: **the workflows were switched on 19 Dec 2026** (§8). CRM editing is built but not deployed, and
stays off. Sections 1–7 are the design as agreed on 18 Dec; where §8 differs, §8 is what happened.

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

### Onboarding a new startup (decided 18 Dec 2026)

CRM → Startups → **Add a startup** (needs `startups.onboard` or super admin; switched off with the rest of
editing until the shift). One form collects company and founder basics, the fundraise, the sharing setup
(desk, send day, mailbox, deck) and the matching profile (sector codes, business model, stage code).
`crm_onboard_startup` (0013) creates the startup as **Onboarding** (nothing is shared until the team sets it
Active), its primary founder contact, deck and matching profile, and, once the copy is loaded, the
STARTUPS (active No), STARTUP_PROFILE and Founders Info rows in the sheet's text. Names and founder emails
must be unique. The app then creates the founder login (Login ID = startup id, random 12-character one-time
password, must change at first sign-in) and shows it once with a "copy message" button. If the login step
fails, the startup's panel offers **Create founder login**.

## 4. WF1 and WF2 on the database: the sheet moves into the database (decided 18 Dec 2026)

WF1 and WF2 depend on the sheet's exact shape: WF1 writes single cells by address (`PIPELINE!AB4312`),
appends after the last row and fixes ids in column A; both match exact text (`Yes`, `Initial`,
`HOLD - …`, ISO dates, bare numbers) and stop if PIPELINE has fewer than 5,000 rows or a required column
is missing. Rebuilding those rows from the CRM tables would risk a wrong email on every small mismatch,
so instead **the tabs themselves move into the database** (migration 0010):

- `sheet.tabs` / `sheet.rows`: PIPELINE, STARTUPS, STARTUP_PROFILE, INVESTORS, INVESTOR_CRITERIA,
  TEMPLATES, CONFIG and the logs, with the same headers in the same order, the same row numbers and the
  same text (plus the underlying values, for unformatted reads). Every write is kept in `sheet.changes`.
- A Sheets-like service answers n8n as the Google Sheets API does:
  `sheet_batch_get(ranges)` (values:batchGet), `sheet_batch_update(data)` (values:batchUpdate, RAW),
  `sheet_append(range, values)` (values:append, after the last row), `sheet_update_rows(tab, key, rows)`
  (n8n's "update matched on a column", unknown columns refused) and `sheet_append_rows(tab, rows)` (logs).
  Only the service role can call it.
- In n8n only the sheet steps change (HTTP calls to the service instead of Google). The matching,
  sending and follow-up logic stays exactly as it is, which is what makes the 3-day shadow run meaningful.
- The CRM tables are refreshed from the copy in two ways, so no copying rule is rewritten:
  the five SYNC-* workflows (startups, investors, pipeline_deals, founder contacts, decks, match
  profiles) only change their read step, from Google to `sheet_batch_get`, exactly like WF1 and WF2;
  and `db/loader/refresh-from-copy.sh` runs every 15 minutes (app_config `copy_refresh`, off until the
  shift): it snapshots the copy (`sheet_take_snapshot`), runs the nightly loader on it (deals, emails,
  events, theses, templates, CONFIG → app_config), records `automation_runs` 'copy-refresh', stops if
  PIPELINE shrank, and keeps a day of copy snapshots (`sheet_prune_snapshots`). It shares the nightly
  lock. Founders Info therefore moves into the copy too.
- CRM edits and settings are written into the copy in the sheet's own format by triggers (0011), and
  into the CRM table at once: GLOBAL_PAUSE Yes/blank, caps as plain numbers, lists comma-separated,
  follow-up gaps as FU1/FU2/FU3 day steps, STARTUPS active Yes/No and pause_reason, owner as the sheet
  spells it, INVESTORS do_not_contact/contact_person, INVESTOR_CRITERIA status (left as written when it
  already means the same), PIPELINE next_action, ISO next_due, notes, pause Yes/blank. Fields with no
  sheet column (bucket, notes on startups/investors, a deal's pause reason) stay in the database. An
  edit whose row is missing from a loaded copy is refused.
- Rollback: the copy has the sheet's exact shape, so it can be written back to Google Sheets in one step.
- The onboarding tabs (ONBOARDING, BOUNCES) and the two outside spreadsheets WF1 reads stay on Google
  for now; WF2 reads those two tabs from Google and the rest from the database.

The pause then stops everything: WF2 and WF1 read GLOBAL_PAUSE from the copy as today, and the reply
agent and WF1's opener and thesis steps get the same check.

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

## 8. What happened on the shift day (19 Dec 2026)

The sheet's owner ended the team's write access that day, so the switch came before the planned shadow run
and covered every workflow, not only WF1 and WF2.

- **Master:** schema `sheet` in the production database holds all 20 live tabs (migrations 0009–0014). The
  final load came from a snapshot taken just before the switch; 0 cells differed from the sheet.
- **n8n:** 27 workflows (WF1, WF2, the reply agent's tools, the five SYNC jobs, BOUNCE-WATCH, ONB-TRACK, the
  correction and thesis jobs, the portal write-backs, LinkedIn and onboarding writers, the weekly founder
  mail and the two comparison reports) call `rpc/sheet_*` instead of Google Sheets. Only those steps changed.
- **Still on Google, on purpose:** the meetings, deal tracker, corrections, thesis and agent-task sheets,
  which are other spreadsheets.
- **Refresh:** `refresh-from-copy.sh` runs at :07, :22, :37 and :52, clear of SYNC-PIPELINE, and skips when
  nothing changed. The nightly read of the sheet is off (`nightly_refresh` false, `copy_refresh` true).
- **Instead of the shadow run:** dry runs of WF1 and WF2 on Google and on the database gave the same plan,
  row for row; row and range reads were compared through n8n; writes, appends, duplicate keys and the
  failure path were tested on a made-up tab, removed afterwards.
- **One deliberate change:** if WF2 can save neither a write-back nor its failure log, the run stops
  rather than keep sending emails nobody has recorded.

**Rolling back.** Restore the previous version of a workflow in n8n's history. That only helps for reading:
the sheet no longer accepts writes and lacks everything written since the switch, so copy the tabs back first.

**Edits made in the sheet no longer reach the system**, including GLOBAL_PAUSE. Until CRM editing is
deployed, a pause or a data change has to be made in the database copy.
