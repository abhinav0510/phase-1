# Sheet → Supabase: delivery phases (tech-lead plan)

Draft: 3 December 2026. Status: **plan only. Nothing has been built, changed or run.**

Builds on:
- `DB-CRM-MIGRATION-AND-DECOUPLING-PLAN.md`: failure modes F1–F7, the safety gate, the deletion gate.
- `DB-SCHEMA-DESIGN.md`: the tables, the sheet profile, the n8n audit.
- `SHEET-TO-SUPABASE-MIGRATION-RUNBOOK.md`: the step-by-step data move and cut-over procedure.

This document orders all of that into phases with owners, exit criteria and guardrails, around two
non-negotiable goals.

> Public repo: names only. No emails, keys, tokens or URLs.

---

## 1. The two goals, stated as engineering requirements

### Goal A — Deal flow and automations must not break

"Zero failures" can't be promised for any system that depends on Gmail, Google, n8n cloud and a
database. What we can engineer, and will hold ourselves to:

| Requirement | Meaning | Measured by |
|---|---|---|
| **A1. No wrong sends** | No investor ever gets a duplicate, a wrong startup, a bounced address, or an email while paused | Zero duplicate idempotency keys; Gmail sent folder reconciled daily against `deal_messages` |
| **A2. Fail safe** | If anything is unavailable, the workflow stops and sends nothing, never guesses | Every workflow's "database unreachable" test passes |
| **A3. Detected within 15 minutes** | A missed or failed run raises an alert, not a surprise days later | Expected-run monitor per scheduled workflow |
| **A4. Back to working within 1 hour** | Any change can be undone quickly | Rollback rehearsed for every wave |
| **A5. The old path keeps working until the new one is proven** | Nothing is switched off before its replacement has run in parallel and matched | Shadow comparison results (§4, Phase 5) |

### Goal B — Every screen shows the same numbers

Example: a founder on a call says "I can see 3 scheduled meetings and 2 second meetings". The team,
on the admin panel or the CRM, must see exactly 3 and 2.

Today that can fail because the same fact lives in several tables (`meetings`, `portal_meetings`,
`cal_events`, `meeting_conclusions`), each screen writes its own query, and copies refresh at
different times (15-minute sync, hourly syncs, page cache).

Five rules make Goal B hold:

| # | Rule | How it's enforced |
|---|---|---|
| B1 | **One table per fact.** Meetings live only in `meetings`; deals only in `deals`. | Schema (`DB-SCHEMA-DESIGN.md` §5); old tables retired |
| B2 | **One written definition per number.** "Scheduled meeting" and "second meeting" are defined once, in a *metric dictionary* everyone signs off. | `docs/architecture/METRIC-DICTIONARY.md` (Phase 0) |
| B3 | **One database function per screen block**, used by every portal. The founder dashboard, the admin startup page, the CRM startup panel and the investor view all call `startup_summary(startup_id)`; nobody writes their own count. | Code rule + review checklist + a lint check that pages don't query tables directly |
| B4 | **Access rules filter rows, never change definitions.** A founder sees all of their own startup's meetings, so their count equals the team's. An investor sees only meetings with their own firm, so their number is *correctly* smaller; the screen labels it "your meetings". | Row-level security; parity test |
| B5 | **One clock and one freshness.** "Upcoming" is computed in the database in IST, not in each browser. Writes refresh every screen at once (cache tags + Realtime on `meetings`). Every number shows "updated hh:mm". | Shared data layer; Realtime |

Plus a **nightly parity test**: for every startup, call the same functions as the founder, as the team
and as the CRM, and compare. Any difference raises an alert the next morning.

Example definitions for the dictionary (to be agreed in Phase 0):

| Number | Definition |
|---|---|
| Scheduled meetings | `meetings` rows with `status = 'scheduled'` and `scheduled_at` after now (IST) |
| Second meetings | the same rows with `is_second = true` |
| Meetings held | `status = 'held'` |
| Investors shared with | distinct firms with a `deal_messages` row of step `initial` and status `sent` |
| Replies | deals with at least one `reply` event |

---

## 2. Principles for the whole programme

1. **Additive first, switch later, delete last.** Every phase adds a path next to the old one.
2. **Portals before automations.** Goal B can be delivered early and with low risk, because portals
   only *read*. Automations, which *send*, move only after the data has been proven for weeks.
3. **Every switch is a flag.** `app_config` holds one flag per workflow group
   (`source.senders = sheet | db`) and per portal block. Rolling back is flipping a flag or
   restoring an n8n version, not a code deploy.
4. **Shadow before switch.** New code runs alongside old code, and the outputs are compared, before
   it's allowed to act.
5. **One change at a time.** No two waves in the same week; no wave in the same week as a portal release.
6. **Everything in version control.** Migrations in `MIGRATIONS/`; n8n workflows exported as JSON
   to the repo after every change, so the review shows what changed.

---

## 3. Environments

| Environment | What it is | Used for |
|---|---|---|
| Production | The current Supabase project, upgraded to Pro; the live n8n workflows | Real data and sends |
| Rehearsal | A temporary second Supabase project (or a branch on Pro) | Migration rehearsals, function tests, destructive tests |
| n8n shadow copies | Copies of each workflow suffixed `-DB`, inactive, pointing at the safety gate | Dry runs and shadow comparison; never send |
| Local | `dev:mock` path in the app | Portal and CRM development |

---

## 4. Phases

### Phase 0 — Foundations (weeks 1–2)

| Work | Owner | Notes |
|---|---|---|
| Upgrade Supabase to Pro; prove a restore on the rehearsal project | Tech lead | Daily backups; restore timed and written up |
| Shared n8n error workflow on every active workflow | Automation | Goal A3 depends on it |
| Fix the audit findings: ENGINE-DAILY pause check, write-tool `dry` flag, open webhooks, "inactive" portal workflows that run | Automation | `DB-SCHEMA-DESIGN.md` §7.4 |
| **Expected-run monitor**: a table of each scheduled workflow and when it should run; alert if a run is missing or failed | Automation | Today a silent sender failure can go unnoticed for a day |
| **Baseline**: 2 weeks of daily numbers (sends, follow-ups, replies, meetings per owner) captured from the sheet | Data | The yardstick for every later comparison |
| **Metric dictionary** drafted and signed off by the founder | Tech lead + founder | Goal B2 |
| Export all 72 active workflows to the repo | Automation | Change history and rollback |
| Freeze the sheet's structure (no new tabs or columns without notice) | Ops | Runbook P6 |

**Exit:** restore proven; alerts firing on a test failure; dictionary signed; baseline captured.

### Phase 1 — Database foundation and shared read layer (weeks 2–4)

| Work | Notes |
|---|---|
| Migrations `011`… : all new tables, keys, access rules, triggers (`audit_log`, `updated_at`, `version`) | Additive. Nothing uses them yet |
| **Shared read functions** for every block shown on more than one screen: `startup_summary`, `startup_meetings`, `deal_board`, `investor_summary`, `daily_report` | Goal B3. Defined once, straight from the dictionary |
| Next.js data layer: one module per entity in `src/server/data` that calls those functions; pages may only use this layer | Lint check + review rule |
| Tests: each function against fixed sample data, with expected numbers taken from the dictionary | Run in CI |

**Exit:** functions pass tests on rehearsal data; production portals and n8n unchanged.

### Phase 2 — Data migration and the transition sync (weeks 4–6)

| Work | Notes |
|---|---|
| Loader, mapping tables, quarantine and checks (runbook Stages 2–5) | Re-runnable |
| Three full rehearsals on the rehearsal project | Runbook Stage 6 |
| Migration review screen in `/admin`; team clears quarantined rows in the sheet | |
| **Transition sync**: the loader runs every 15 minutes into the new tables. It takes over from the five old sync jobs, which are switched off once it has matched them for a week | Same freshness as today, one sync instead of five, and the new tables are always current |

**Exit:** 5 business days of clean diff reports; the transition sync has replaced the old syncs.

### Phase 3 — All portals on one source (weeks 6–8) — delivers Goal B

The sheet is still the master and n8n is untouched. Only *reads* move.

| Work | Notes |
|---|---|
| Admin panel, founder portal and investor portal switched, block by block, to the shared functions | Each block behind a flag; old query kept for one week |
| Meetings: every screen reads `meetings` only; `portal_meetings`, `cal_events` and `meeting_conclusions` feed it | Fixes the "3 scheduled, 2 second" mismatch for good |
| Realtime on `meetings`, `notifications`, `chat_messages`, `deal_events`; "updated hh:mm" on every number | Goal B5 |
| Nightly **parity test** across founder, team and CRM views | Alerts on any difference |
| CRM read-only screens (Deals, Startups, Investors, Prospects) on the same functions | Mock-ups already agreed |

**Exit:** parity test clean for 10 days in a row; founders and team confirm the same numbers on real calls.

### Phase 4 — The safety gate for n8n (weeks 7–9, overlaps Phase 3)

| Work | Notes |
|---|---|
| Automation functions: `claim_due_sends`, `complete_send`, `match_threads`, `record_replies`, `ingest_mail`, `ingest_calendar`, `read_*`, `write_deal_update`, `run_start`/`run_finish`, `log_error`, `next_rematch_batch` | `DB-SCHEMA-DESIGN.md` §7.2 |
| A dedicated database role for n8n that can only call these functions; 5-second time limit; row caps | Fixes the risk of agents reading or writing anything |
| Contract tests per function: normal case, paused, cap reached, bounced address, duplicate call (must not double-record), database slow (must time out cleanly) | Goal A1, A2 |
| Build the `-DB` copy of every workflow to be rewired; inactive | |

**Exit:** every contract test passes; every `-DB` workflow passes its "database unreachable" test.

### Phase 5 — Shadow decisions (weeks 9–10) — the key to Goal A

Before any `-DB` workflow is allowed to act, it runs **alongside** the live one in dry mode, on the same
schedule, for 5 business days:

| Live workflow (sheet) | Shadow workflow (database, dry) | Compared |
|---|---|---|
| Sender A decides to send to 18 investors | `claim_due_sends` in dry mode returns its list | Same 18 deals, same steps, same templates |
| Reply Detection matches 4 replies | `match_threads` returns its matches | Same deals |
| ENGINE-DAILY creates 30 new deal rows | `next_rematch_batch` proposes its list | Same pairs |

A daily comparison report lists every difference with its reason. **The target is 100% agreement;
every difference must be explained and fixed before the switch.** This is what turns "we think it
works" into "it made the same decisions as production for a week".

**Exit:** 5 consecutive business days of full agreement for each workflow group.

### Phase 6 — Switch n8n, wave by wave (weeks 11–15)

Runbook §5 order: logs → config and templates → documents and founder contacts → startups →
investors → work queues → **PIPELINE** → agent tasks. For each wave:

1. Saturday-morning window; pause switch on (sheet and database).
2. Final data load and checks for that wave's tabs.
3. Flip the wave's flag; publish the `-DB` versions; the old versions stay in n8n history.
4. Rename and protect the moved tabs, so anything we missed fails loudly.
5. **Canary**: for PIPELINE, one sender with a cap of 5 on Monday; all four from Tuesday.
6. Watch period with the daily checks: Gmail reconciliation, no duplicate keys, expected runs, sends compared with the baseline.

**Rollback in under an hour:** pause; flip the flag back; restore the previous n8n versions; un-rename
the tab; replay the database changes made since the switch into the sheet (rehearsed in Phase 2).

**Exit:** every wave closed after its watch period with no A1 incident.

### Phase 7 — CRM becomes the place to edit (weeks 15–16)

| Work | Notes |
|---|---|
| Editing switched on in the CRM, table by table, in the order the waves closed | Version check stops two people overwriting each other; every edit in `audit_log` |
| Founder-owned and agent-written fields stay locked in the CRM | Standing rules |
| The sheet becomes view-only for the whole team | |

### Phase 8 — Decommission (weeks 17–18)

| Work | Notes |
|---|---|
| Transition sync switched off; old mirror tables read-only for 30 days, then dropped | `DB-SCHEMA-DESIGN.md` §6 |
| Deletion gate: zero readers for a week from n8n logs and Drive activity; final archive in two places | Runbook §7 |
| **The founder deletes the sheet** | The only irreversible step |
| Handbook rewritten for the new setup | |

---

## 5. Timeline

```
Week        1  2  3  4  5  6  7  8  9  10 11 12 13 14 15 16 17 18
Phase 0     ██ ██
Phase 1        ██ ██ ██
Phase 2                 ██ ██ ██
Phase 3                       ██ ██ ██          ← Goal B delivered here
Phase 4                          ██ ██ ██
Phase 5                                   ██ ██
Phase 6                                         ██ ██ ██ ██ ██
Phase 7                                                        ██ ██
Phase 8                                                              ██ ██
```

About **18 weeks**. Goal B (same numbers everywhere) lands around week 8, long before any automation is
touched. Deal sharing is paused only during the short weekend windows in Phase 6.

---

## 6. Monitoring that stays after launch

| Check | Frequency | Alerts when |
|---|---|---|
| Expected runs per scheduled workflow | Every 15 min | A run is missing or failed |
| Sends vs daily caps and vs baseline | Hourly in send windows | Far above or below normal |
| Gmail sent folder vs `deal_messages` | Daily | Any email not recorded, or recorded but not sent |
| Duplicate idempotency keys / two first emails to one firm | Daily | Any |
| Portal parity test | Nightly | Any difference between founder, team and CRM numbers |
| Database size, slow queries, errors from the safety gate | Daily | Above agreed limits |
| Backup ran and restore test | Daily / monthly | Missed or failed |

All of these appear on a **System health** page in `/admin`.

---

## 7. Client control requirements (added 4 Dec 2026, phase approved)

The client asked that the team control, from the CRM, every task the backend runs and what each founder
can see. Agreed scope:

### 7.1 Control Center (new `/admin` CRM screen)

| Control | What the team can do | Takes effect |
|---|---|---|
| Global pause / resume | One switch that replaces the CONFIG!B19 cell | Next item a sender claims (under a minute after Phase 6) |
| Per-workflow switch | Turn each automation (senders, follow-ups, reply reading, matching, research, sync) on or off | Next run |
| Per-startup and per-mailbox pause | Stop sharing for one startup, or stop one mailbox | Next item claimed |
| Deal-sharing volume | Raise or lower daily caps per startup, per mailbox and per sender; batch size; follow-up gap; send windows | Next run |
| Send queue | See the queue of upcoming sends; hold, release or cancel single sends | Immediately |
| Matching | Re-run matching for a startup or an investor; exclude an investor from a startup | Next matching run |
| Run log | Every run: started, finished, what it sent or changed, errors, with links to the deal | Live |

Rules that protect the system:
- Caps above a mailbox's safe sending limit show a warning and need the owner role to confirm (protects
  Gmail reputation).
- Only admin roles can change controls; every change is written to `audit_log` (who, when, old → new).
- Settings live in `app_config`, read by the database functions n8n calls (`claim_due_sends` etc.), so a
  workflow cannot ignore them.
- ENGINE-DAILY and every other sender get the pause check (fixes the gap found in the audit).

### 7.2 Founder visibility control

| Control | Detail |
|---|---|
| Default visibility template | Which portal sections founders see: investor/firm names, pipeline stages, counts, meeting details, email content, documents, match reasons |
| Per-founder override | Show or hide any section for one startup |
| Hide single items | Hide a specific deal, investor or meeting from one founder |
| "View as founder" | Team previews exactly what a founder sees before changing anything |

How it is enforced: in the database (RLS plus the shared screen functions), not only in the page — hidden
data never reaches the founder's browser.

Fit with existing rules:
- **Goal B still holds:** a hidden section is hidden, never shown with a different number. The nightly
  parity test compares only what each founder is allowed to see.
- **"Founder data is final" still holds:** the team controls what founders *see*; it does not overwrite
  what founders *saved*.

### 7.3 Where it lands in the plan

| Work | Phase | Extra time |
|---|---|---|
| Visibility tables, RLS, "View as founder" | Phase 3 | ~1.5 weeks |
| Control Center read-only (run log, queue, status) | Phase 4 | ~0.5 week |
| Controls switched on (pause, caps, per-workflow, queue actions) | Each control goes live with its Phase 6 wave | ~1.5 weeks |

New total: about **21–22 weeks**. Until a wave is switched, its controls work through the sheet's CONFIG
tab as today. Anything outside §7.1–7.2 is a change request.

---

## 8. Before building starts: sign-off checklist

Schema status (5 Dec 2026): `DB-SCHEMA-DESIGN.md` now covers every sheet tab, the Control Center
(module K), founder visibility (module L) and thesis change review. 39 tables in the design.

### 8.1 Decisions only the client / founder can make

| # | Decision | Proposed answer |
|---|---|---|
| 1 | Sign off the two goals in §1 (A1–A5 instead of "zero failures") | As written |
| 2 | Hosting | Self-hosted Supabase on the svdealflow.io server (checked 4 Dec: 2 CPU, 8 GB, <1 GB used); upgrade to 4 CPU in place when the CRM goes live |
| 3 | Metric dictionary: exact meaning of "scheduled meeting", "second meeting", "active deal", "reply" etc. | Draft from today's sheet formulas, founder signs |
| 4 | Default founder visibility: which sections founders see out of the box | All on except email content and match reasons |
| 5 | Who may change controls (admin role) and who confirms caps above the safe limit (owner role) | Names from the client |
| 6 | Deal owner when PIPELINE and STARTUPS disagree (2,398 rows) | Per-deal owner wins |
| 7 | Money fields: US$ rate, keep original currency | Fixed rate per import, keep original |
| 8 | Saturday-morning windows when sending can pause for cut-over waves | 4 Saturdays in Phase 6 |
| 9 | Owners: tech lead, automation (n8n), data (migration), ops (team process); who checks each step | Names from the client |

### 8.2 Technical choices (proposed, we decide unless the client objects)

- Quarantine ceiling for go/no-go: under 1% of rows overall, zero in CONFIG, TEMPLATES, STARTUPS.
- ERROR LOG: last 30 days migrated, the rest archived.
- Agent/research thesis changes go through `thesis_change_proposals`; portal and team edits apply directly.
- Timing against the "no Phase 2 commits before launch" rule: n8n fixes and monitoring can start
  now; repo changes wait until it lifts or the client says otherwise.

### 8.3 Build starts when

1. §8.1 is answered in writing.
2. The schema document is reviewed and frozen as **v1** (later changes go through a short change note).
3. Phase 0 server work is approved (install on the svdealflow.io server).
