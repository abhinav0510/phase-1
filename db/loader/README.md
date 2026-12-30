# Sheet loader (Phase 2)

Copies the Pilot sheet into the v1 tables. The sheet stays the master; the loader only reads it.
Design: `docs/architecture/SHEET-TO-SUPABASE-MIGRATION-RUNBOOK.md` §3–5 and `DB-SCHEMA-DESIGN.md` §6.

| File | What it does |
|---|---|
| `fetch-sheet.mjs` | Reads the tabs with a read-only Google service account; writes one JSON line per sheet row plus a checksum. No packages. |
| `transform.sql` | The rules, as SQL functions in the `migration` schema. Re-created on every run. |
| `run.sh` | On the server: snapshot → staging → rules → checks → report. All or nothing: a failed check undoes the whole load. Refuses the live database unless `nightly.sh` runs it. |
| `nightly.sh` | The nightly refresh (cron): off switch, sheet read, safety checks, backup, `run.sh`, run log, alert email, 14-day clean-up. |
| `../migrations/0008_loader_staging.sql` | The `staging` and `migration` schemas, the review list and the reply rules. |

## Running it (on the server)

```bash
cd ~/sidana-db/loader && ./run.sh phase1_rehearsal
```

It prints a line per step, the checks, a count per tab (loaded / merged / review / excluded), and the
review list grouped by rule. Re-running the same snapshot gives the same result and changes nothing:
`./run.sh phase1_rehearsal <snapshot-id>`.

## Nightly refresh

`nightly.sh <database>` runs every night at 23:30 IST, after the senders, agents and WF1 and before the
03:00 backup:

```bash
# crontab -e (user deploy); the server runs on UTC
0 18 * * * /home/deploy/sidana-db/loader/nightly.sh postgres
```

A night stops at the first problem and leaves the database as it was:

1. **Off switch:** nothing happens unless the target database has `app_config` `nightly_refresh` = `true`.
2. **Sheet read**, read-only. Skipped if the sheet's `GLOBAL_PAUSE` is set; failed if a tab is missing
   or PIPELINE has fewer rows than the last good night. Two ways in, same snapshot:
   - **n8n sheet export** (used now): if `~/sidana-db/sheet-export.env` exists (`SHEET_EXPORT_URL`,
     `SHEET_EXPORT_KEY`, mode 600), `fetch-sheet.mjs --n8n` asks the n8n workflow "SV — Pilot sheet export
     for the nightly refresh" (`pgW59oEpUJcgr912`), which reads through n8n's existing Google login. It
     serves only the Pilot sheet and the loader's tabs, refuses any request without the key (n8n holds
     only its SHA-256), and saves no execution data. About 30 seconds. Chosen because the Google
     organization blocks service account keys (`iam.disableServiceAccountKeyCreation`).
   - **Service account key** at `~/sidana-db/sheet-reader.json`, used only when there is no
     `sheet-export.env`.

   To change the key: write a new `SHEET_EXPORT_KEY` (`openssl rand -hex 32`) into the env file and put
   its SHA-256 in the workflow's "Check and build the read" node.
3. **Backup** (live only): `backup/pg-backup.sh diff`. No backup, no load.
4. **Load** with `run.sh`, all or nothing.
5. **Run log** in `automation_runs` (workflow `nightly-refresh`: ok, skipped = null, failed = false, with
   row counts). If `NIGHTLY_ALERT_TO` is set in `~/sidana-db/.env`, a failed night emails it through the
   server's SMTP settings.
6. **Clean-up:** sheet copies older than 14 days, in the database and on disk; logs after 60 days.

Log: `logs/nightly-<date>.log` (owner-only).

Turn it on or off for one database (no redeploy):

```sql
insert into app_config (key, value, description)
values ('nightly_refresh', 'true', 'Nightly sheet refresh into the v1 tables')
on conflict (key) do update set value = excluded.value, updated_at = now();   -- 'false' to stop
```

Test without reading the sheet: `NIGHTLY_SNAPSHOT=<snapshot-id> ./nightly.sh phase1_nightly` reuses a
snapshot already in `snapshots/`.

## What this version loads

| Tab | Goes to | Notes |
|---|---|---|
| CONFIG `OWNER_*` | `team_members` | Other settings stay in the sheet until the CONFIG wave |
| STARTUPS | fills blanks on `startups` (owner, desk, raise, send day, status) | Never overwrites; matched to the rows today's sync keeps |
| INVESTORS | `investor_contacts`; `investors.cold`, `why_line` | One contact per address |
| INVESTOR_CRITERIA | `investor_criteria` | A thesis edited in the portal or by the team is left alone |
| PIPELINE | `deals`, `deal_messages` (first email + follow-ups sent), `deal_events` (timeline) | Duplicate startup × investor rows merge into the most advanced one |

Other tabs are read and counted as "excluded: not loaded by this version yet". Meetings, documents,
founders, queues and logs come next.

## Rules worth knowing

- **Never guess.** A reply no rule recognises goes to the review list (`migration.issues`). Add a
  pattern to `migration.response_rules` and re-run.
- **Name spellings** of team members that differ from CONFIG are mapped in `migration.team_alias`
  (kept in the database, so no names live in this public repo).
- **Every row is accounted for.** The run fails its checks unless loaded + merged + review + excluded
  equals the sheet's row count for every tab, and the shared pairs and replies equal the sheet's.
- **Reloads catch up, never rewrite history.** A newer snapshot updates each deal in place. A reply
  the sheet has changed since the last load (say out-of-office, then a real answer) is added to the
  timeline as a new event (`code:reply:2`, `:3`, …); the earlier one stays. Checked by
  `tests/reply_rerun_check.sql`, which CI runs.
- **Snapshots stay on the server** (`snapshots/`, owner-only). They hold contact details.
