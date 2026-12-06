# Cut-over: everything that points at the cloud database

Checked 6 Dec 2026. Every item below must move from the cloud project to `https://db.svdealflow.io`
on cut-over day. Anything left behind keeps reading or writing the cloud project, and the two
copies drift apart.

## 1. The portal app

| Setting | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | GitHub repository variable, used by `deploy.yml` | **Built into the app**: changing it needs a new build and deploy, not just a restart. Also sets the browser security policy (`next.config`), so the old and new address can't both work in one build. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | GitHub repository variable | The self-hosted project's anon key. Same rebuild. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | `/srv/sidana/app.env` on the server | Server-side copies; the service key is server-only. |

No code change: the app has no cloud address written in it.

**Everyone is signed out once.** The new project signs logins with a different secret, so
existing sessions stop working. Passwords are copied as they are, so people just sign in again.

## 2. n8n

All Supabase traffic goes through HTTP Request nodes with one credential, **"Supabase service"**
(header auth, holds the service key). No node has a key typed in, but **every node has the full
cloud address typed into its URL field**.

- **Key:** update the one credential. That covers every workflow.
- **Address:** 100 nodes in 33 workflows (57 nodes in 18 active workflows, 43 in 15 inactive).

Active (must switch on the day):

| Workflow | Nodes | Writes |
|---|---|---|
| Weekly Founder Update `2MG95rlJDoFNz8tJ` | 4 | weekly_reports |
| SYNC-MATCH-PROFILE `5O5QL6nKfzezPyZS` | 3 | startup_match_profile |
| SYNC-DECKS `CURnR40YSaT1H9se` | 3 | startup_decks |
| SYNC-BOOK `I8VWdHLb6fxhciqN` | 2 | startups, investors |
| SYNC-CONTACTS `oTKgX3jG0Jbt7kzZ` | 4 | startup_contacts, contact_sync_runs |
| SYNC-PIPELINE `vRcs2Zuy78etLoxq` | 4 | pipeline_deals, pipeline_sync_runs |
| CAL-SYNC `HgA7X7lgkGBVGLWQ` | 5 | cal_events, resolve_meetings() |
| MAIL-HISTORY `OiHvfYKKK9mOld2g` | 7 | mail_log, resolve_mail(), classify_replies() |
| FF-CONCLUSIONS-SYNC `SPU0MqV7XNDBHkSw` | 2 | meeting_conclusions, link_meeting_conclusions() |
| Outreach A `TJUMpe2il97RIJi3` | 3 | shares |
| Outreach B `jbrwBYNl17XAQClL` | 3 | shares |
| Outreach C `n3NnZ386C0P9HNxc` | 3 | shares |
| Outreach D `BAkgem7Zu6uVyoFL` | 3 | shares |
| AGENT TOOL heartbeat `GFUrk8nPz8mAEom3` | 1 | task_heartbeat |
| AGENT TOOL work queue `kmrpGbUgsaUI5Bjz` | 6 | read only (its draft differs from live; check "Fetch threads") |
| DB-READ `zwxXecdM2YFCmbch` | 2 | read only |
| DAILY-REPORT `gS9DXz4E3gMzcXYP` | 1 | read only |
| WF1-MATCHING shadow `vn3VUsPZNK9HmCSP` | 1 | read only |

Inactive (switch too, so nobody re-enables one pointing at the old project): Outreach E–H
(`yLfnVZLt5aAnt8Va`, `yJifAQrPBKFZySkM`, `sLJSEji6ZYEMS8WK`, `ei7SzU72v9yMeXS9`),
PORTAL-GRANT-ACCESS `E0gqCqlYwhB7RZNm`, PORTAL-INVITE-PARAGRAPH `vqoN8ForLrKlDvkn`,
ADMIN-BROADCAST `LAXfAiTAFAVb4V5D`, Founder Portal Launch Email Blast `NDKBVErfeGQr2m3e`,
BACKFILL-SHARES `5EbpG3nMUfRgAp9A`, BACKFILL-MATCHES `PnxcEaAPJxfQQ3sI`,
BACKFILL-REPLIES `funHcdvs4dhxXnii`, BACKFILL-WEEKLY-HISTORY `mfzT9qd8PymrWlGG`,
MEETINGS-READ `Ix9D2oL6zn0Fieoo`, SUPABASE-CHECK `XZwKnnFk5IKTHyLf`, SCHEMA-READ `jEp9SLADiI1DThe1`.
Six archived one-offs also use the credential; they are archived and need nothing.

Reached only through DB-READ or the work-queue tool (no edit needed): the reply-agent shadow
workflows `4gtTfymLVVSWlIP6`, `diaeSp8Jjz9r6Gkx`, `gKcSFV5pE9Fy4skC`, `vdr8I1ob957tRoiQ`.

**How:** n8n keeps a draft separate from the live version. The address edits can be prepared as
drafts in the days before, checked, and published together on the day, right after the
credential is updated. SCHEMA-READ reads the API's root listing, which the new gateway refuses
to the anon key; it uses the service key, so it still works.

## 3. Server

| What | Where | On the day |
|---|---|---|
| Weekly app backup (Sat 20:30 UTC) | `/srv/sidana/backup.env`: `SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Point at the self-hosted database and gateway, or retire it: pgBackRest already backs up every change. Decide before the day. |
| Cloud copy source | `~/sidana-db/cloud-source.env` | Delete after cut-over. |

## 4. Sign-in and email (self-hosted auth)

- Google sign-in for investors: client ID and secret in `~/sidana-db/.env`, plus the redirect URI
  `https://db.svdealflow.io/auth/v1/callback` in Google Cloud.
- SMTP for password-reset emails (until then, resets send nothing).

## 5. Data

No row in `public` stores a cloud address (checked on the practice copy), so nothing in the
data needs rewriting. Files are copied by `cloud-copy.sh`.

## 6. Afterwards

Keep the cloud project untouched for at least a week as a fallback, then pause it.
