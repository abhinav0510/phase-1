# Sheet loader (Phase 2)

Copies the Pilot sheet into the v1 tables. The sheet stays the master; the loader only reads it.
Design: `docs/architecture/SHEET-TO-SUPABASE-MIGRATION-RUNBOOK.md` §3–5 and `DB-SCHEMA-DESIGN.md` §6.

| File | What it does |
|---|---|
| `fetch-sheet.mjs` | Reads the tabs with a read-only Google service account; writes one JSON line per sheet row plus a checksum. No packages. |
| `transform.sql` | The rules, as SQL functions in the `migration` schema. Re-created on every run. |
| `run.sh` | On the server: snapshot → staging → rules → checks → report. Refuses the live database. |
| `../migrations/0008_loader_staging.sql` | The `staging` and `migration` schemas, the review list and the reply rules. |

## Running it (on the server)

```bash
cd ~/sidana-db/loader && ./run.sh phase1_rehearsal
```

It prints a line per step, the checks, a count per tab (loaded / merged / review / excluded), and the
review list grouped by rule. Re-running the same snapshot gives the same result and changes nothing:
`./run.sh phase1_rehearsal <snapshot-id>`.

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
