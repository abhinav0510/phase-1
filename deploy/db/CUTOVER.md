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
| AGENT TOOL work queue `kmrpGbUgsaUI5Bjz` | 6 | read only (all 6 URL fields hold the cloud address; its draft differs from live) |
| DB-READ `zwxXecdM2YFCmbch` | 2 | read only |
| DAILY-REPORT `gS9DXz4E3gMzcXYP` | 1 | read only |
| WF1-MATCHING `vn3VUsPZNK9HmCSP` | 1 | read only (live from 10 Dec; its 9 Dec version already used the new address) |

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
| Weekly app backup (Sat 20:30 UTC) | `/srv/sidana/backup.env`: `SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | **Point it at the self-hosted database and gateway; don't retire it.** Besides the database it copies every Storage file and all n8n workflows, and pgBackRest copies only the database. **Done 10 Dec:** `backup.env` points at `supabase-db` and `db.svdealflow.io` (old copy `backup.env.bak-2026-12-10`); a manual run backed up 46 tables, 11 files and 482 workflows. The container joins the database network via PR #49. |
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

## 7. Prepared n8n drafts (6 Dec 2026)

The address change is saved as an unpublished draft in 32 of the 33 workflows (94 URL fields);
live versions were not touched. **Don't publish any of these before cut-over day**: that would
send the live workflow to the new address early (it would fail there, since the credential still
holds the cloud key). If someone edits one of them in the meantime, check its draft still has
the new address before publishing.

On the day: update the "Supabase service" credential to the self-hosted service key **and set its
Allowed Domains to `db.svdealflow.io`** (it was limited to the cloud host, so every call is refused
until this changes), then publish each draft below (draft version id given so the right one is published).

| Workflow id | Active | Draft version to publish |
|---|---|---|
| `2MG95rlJDoFNz8tJ` | yes | `9eaaf0a5-03d1-460e-842d-b7780169b1b1` |
| `5O5QL6nKfzezPyZS` | yes | `db86b6b7-0588-44d3-a903-33c713e3af7b` |
| `CURnR40YSaT1H9se` | yes | `c055310a-b66c-4729-b0f9-423a59707700` |
| `I8VWdHLb6fxhciqN` | yes | `9acf1c6a-6adf-454d-8a25-6d9b8ee5e431` |
| `oTKgX3jG0Jbt7kzZ` | yes | `c1d5f965-89c3-44db-ae6b-fb9564a1c83e` |
| `vRcs2Zuy78etLoxq` | yes | `7fdb558c-e8b5-4bbf-86d8-1cc29eceeb35` |
| `HgA7X7lgkGBVGLWQ` | yes | `fbb8f6d7-5324-4ee0-a025-f0bd48f23d30` |
| `OiHvfYKKK9mOld2g` | yes | `0fae9eec-e495-4b07-b2a0-649639b6b720` |
| `SPU0MqV7XNDBHkSw` | yes | `7bc1ec43-587d-4e6d-8357-a2b1fc1823f4` |
| `TJUMpe2il97RIJi3` | yes | `b6c54941-2419-473f-89f2-2454937932b1` |
| `jbrwBYNl17XAQClL` | yes | `97e6dd47-7f12-4646-8924-59043f70797b` |
| `n3NnZ386C0P9HNxc` | yes | `674ee95c-4122-4a71-b1cc-bb34c382f7f1` |
| `BAkgem7Zu6uVyoFL` | yes | `582b7c6a-0a2d-4bb1-a9c7-286348555c84` |
| `GFUrk8nPz8mAEom3` | yes | `11b63ef2-3112-49dd-8d84-3b67191853a9` |
| `zwxXecdM2YFCmbch` | yes | `2a7df237-7f62-48be-8d87-908557cc0b7f` |
| `gS9DXz4E3gMzcXYP` | yes | `e0494ff9-1165-436c-91b5-0b81f68d997a` |
| `vn3VUsPZNK9HmCSP` | yes | `f1822e1f-12a1-4cde-b562-aa1fc4a5d5bd` |
| `ei7SzU72v9yMeXS9` | no | `959d6468-128d-4b46-bd8b-9a8f357a6a5f` |
| `sLJSEji6ZYEMS8WK` | no | `a3d1f1d9-6263-460e-ac39-cb4d254ae20d` |
| `yJifAQrPBKFZySkM` | no | `e41cca54-a647-43b7-bdbd-f20ef7d9135e` |
| `yLfnVZLt5aAnt8Va` | no | `18ef46f8-a1f2-43ed-bc59-e215e6939883` |
| `E0gqCqlYwhB7RZNm` | no | `898cf9ee-e385-4a1b-a8b0-04df5de63196` |
| `vqoN8ForLrKlDvkn` | no | `2ea4630d-5675-4cd2-8de0-f88b24557aad` |
| `LAXfAiTAFAVb4V5D` | no | `5914d2bc-9753-4766-b759-1ac9d36472de` |
| `NDKBVErfeGQr2m3e` | no | `f4a7b09d-0cb5-4a2f-a2e8-f19963eab360` |
| `5EbpG3nMUfRgAp9A` | no | `c5d27df7-7512-4b81-afef-941b7fa18561` |
| `PnxcEaAPJxfQQ3sI` | no | `fabcdc78-10a0-4de5-8910-c6935354ceed` |
| `funHcdvs4dhxXnii` | no | `b39425be-c05e-48c4-8cbd-f80dca64b5f2` |
| `mfzT9qd8PymrWlGG` | no | `a4ec22aa-9ac9-4ebe-b9ac-bf620a5c0e55` |
| `Ix9D2oL6zn0Fieoo` | no | `4b70ffee-4c4d-4879-b75c-c17e0db68db2` |
| `XZwKnnFk5IKTHyLf` | no | `1a028d1c-5ccc-40f9-bfd5-a4562f6f4469` |
| `jEp9SLADiI1DThe1` | no | `652093ed-0bd2-49d3-89fa-1418681c8225` |

Inactive ones need no publish; their saved definition already has the new address.

**Not drafted: AGENT TOOL work queue `kmrpGbUgsaUI5Bjz`.** Its unpublished draft already had
unrelated broken changes (a typo in the "Fetch threads" URL, a lost trigger input setting,
missing code-node modes). On the day, restore its live version as the draft, change **all six** URL
fields (not only "Fetch threads": every HTTP node in it names the cloud), then publish.

**WF1-MATCHING `vn3VUsPZNK9HmCSP`** was edited and published on 9 Dec (live from 10 Dec 07:00), so
the draft above is out of date. Its only database read ("R Replies today (Gmail)") already used the
new address; nothing was published for it at cut-over.

## 8. Switch-over steps

Rehearsed 9 Dec 2026 on the practice copy: the copy took 26 s (79 tables, 110,147 rows, 11 files, every
count matching), and a production build of the app pointed at `db.svdealflow.io` loaded the team,
founder and investor pages with real data and no errors. App releases take 3–4 minutes.

**When:** moved by the client to **Wednesday 9 Dec 2026, after office hours**. Originally planned for a Saturday 07:00 IST. **Done 9 Dec 2026, 21:02–22:10 IST** (see the log).

**Who:** the developer runs every step; the person holding the n8n login does step 6a.

### Before the day (all must be done)

| # | Check | How to confirm |
|---|---|---|
| P1 | Google sign-in redirect added in Google Cloud | **Done 9 Dec:** `https://db.svdealflow.io/auth/v1/callback` added to the client (the cloud URI is kept until after the switch); the authorize link now opens Google's sign-in page instead of `redirect_uri_mismatch`. Remove the cloud URI and rotate the secret after the switch. |
| P2 | SMTP set on the new auth (`SMTP_*` in `~/sidana-db/.env`) | **Done 9 Dec:** Gmail SMTP (smtp.gmail.com:587) with a Google app password for the team mailbox, sender name "Sidana Ventures"; old settings in `.env.bak-smtp-2026-12-09`. A test reset was accepted (HTTP 200, no auth errors); arrival confirmed by the user 9 Dec. |
| P3 | One n8n workflow tested against the new server with a test credential | **Done 9 Dec:** a throwaway workflow read 3 `startups` rows from `db.svdealflow.io` (HTTP 200) with the Custom Auth credential "Custom Auth account" (description "Supabase self hosted testing"), then was archived. Delete that credential after the switch (n8n's API offers no delete: in the n8n app, Credentials). |
| P4 | n8n drafts still intact | Each workflow's draft version id still matches §7 (nobody edited it) |
| P5 | Users told: a banner announcement for Saturday 07:00–08:30 IST, and that everyone signs in again once | Banner visible on the portal |
| P6 | Weekly app backup: point at the new database (don't retire it: it also copies Storage files and n8n workflows) | `/srv/sidana/backup.env` updated. **Done 10 Dec** (and PR #49 for its network) |
| P7 | No pull request merged into `main` on the day (every merge releases the app) | — |

### On the day

Write down the time of each step in the log at the end of this file.

1. **Pause (07:00).** Set CONFIG!B19 (GLOBAL_PAUSE) to `cutover`, re-read the cell, and check no sender
   is running in n8n.
2. **Record the way back.** Note the app's current release: `grep APP_TAG /srv/sidana/release.env`.
   Copy `/srv/sidana/app.env` to `app.env.bak-cutover`. Note the live version id of each of the 33
   workflows in §7.
3. **Copy (about 30 s).** `cd ~/sidana-db && ./cloud-copy.sh copy`. It must end with "every count matches"
   and "files match". If not: stop, un-pause, investigate (nothing has switched yet).
   The copy must run **before** step 4: it reads the cloud's address and key from `/srv/sidana/app.env`.
   If that file was already switched, run it as `APP_ENV=/srv/sidana/app.env.bak-cutover ./cloud-copy.sh copy`
   (the script now stops with that hint instead of fetching 0 files).
4. **Point the app's settings at the new server** (nothing changes for users until step 5):
   - GitHub, environment `production`: `NEXT_PUBLIC_SUPABASE_URL=https://db.svdealflow.io` and
     `NEXT_PUBLIC_SUPABASE_ANON_KEY` = the new anon key, piped from the server, never typed:
     `ssh deploy@svdealflow.io "grep ^ANON_KEY= ~/sidana-db/.env | cut -d= -f2-" | gh variable set NEXT_PUBLIC_SUPABASE_ANON_KEY --env production`
   - `/srv/sidana/app.env`: the same two values and `SUPABASE_SERVICE_ROLE_KEY` = the new service key.
5. **Release the app (3–4 min), straight after the copy.** `gh workflow run Deploy` (no tag = build `main`
   with the new settings). Wait for it to finish; its smoke test must pass. The release waits for a
   required reviewer in GitHub (environment `production`): the owner approves it there.
6. **Switch n8n (about 10 min).**
   1. In n8n, edit the credential "Supabase service": replace the cloud service key with the new one
      everywhere it appears (copy it with
      `ssh deploy@svdealflow.io "grep ^SERVICE_ROLE_KEY= ~/sidana-db/.env | cut -d= -f2-" | pbcopy`,
      and clear the clipboard afterwards), and change **Allowed Domains** to `db.svdealflow.io`.
   2. Publish the 17 active drafts in §7. The 15 inactive ones need nothing.
   3. AGENT TOOL work queue `kmrpGbUgsaUI5Bjz`: restore its live version as the draft, change all six
      URL fields, publish.
7. **Mark the new database as live.** `create table ops.cutover (at timestamptz default now());` From now
   on `cloud-copy.sh copy` refuses to run, so the live data can never be overwritten by a copy.
8. **Catch late writes.** `./cloud-copy.sh late` lists what the cloud changed after the copy started.
   - Expected and harmless: the sync tables (`pipeline_deals`, `pipeline_sync_runs`, `startups`,
     `investors`, `startup_contacts`, `startup_decks`, `startup_match_profile`, `contact_sync_runs`,
     `mail_log`, `cal_events`, `meeting_conclusions`). The next n8n run refills them from the sheet,
     Gmail and the calendars.
   - Anything else (chat, notifications, portal access, investor theses or interest, portal meetings,
     weekly reports, sign-in accounts): copy those rows across by hand before un-pausing.
9. **Check (about 15 min).**
   - Sign in on `https://svdealflow.io` as a team member, a founder and an investor (email, and Google
     for an investor). The main pages load with real numbers.
   - Upload and view a file (a startup logo).
   - n8n: run SYNC-PIPELINE from its webhook and one hourly sync; both succeed and write here. Run the
     MAIL-HISTORY and CAL-SYNC backfill for today.
   - Request a password reset; the email arrives.
10. **Full backup.** `~/sidana-db/backup/pg-backup.sh full`.
11. **Finish.** Clear CONFIG!B19 (re-read it), remove the banner, note the end time.

### Going back (any step before 11, about 10 minutes)

1. Keep CONFIG!B19 paused.
2. GitHub `production` variables back to the cloud values; `app.env.bak-cutover` back to `app.env`.
3. `gh workflow run Deploy -f tag=<APP_TAG from step 2>`: re-releases the previous image, which already
   holds the cloud address (no rebuild, about 1 minute).
4. n8n: put the cloud key back in "Supabase service" and republish the live versions noted in step 2.
5. Anything written to the new database after step 5 is not in the cloud: list it the same way
   (`late`, run against the new side) and decide row by row. `drop table ops.cutover` only if the
   switch will be retried later.

### After the day

| When | What |
|---|---|
| Next day | Watch the first sending day: senders, replies, matching and the portal numbers. **Done 10 Dec:** senders A–D, every sync and the agents ran against the new server; 147 shares recorded |
| Next day | Test a password reset. **Done 10 Dec:** the email arrived; its link goes through `db.svdealflow.io` back to `svdealflow.io/reset-password` |
| Next day | Point the weekly app backup at the new server (P6). **Done 10 Dec**; merge PR #49 before Sat 20:30 UTC. Delete the n8n test credential (P3). **Done 10 Dec** |
| +1 week | Delete `~/sidana-db/cloud-source.env`; replace the Google client secret and remove the cloud redirect URI; pause the cloud project (keep it, don't delete) |
| +1 month | Delete the cloud project once nobody has needed it |

### Log

9 Dec 2026, times IST.

| Step | Actual | Notes |
|---|---|---|
| 1 Pause | 21:02 | CONFIG!B19 set and read back; no sender running |
| 2 Way back | ~21:05 | APP_TAG `b1fae572da6aa6fd26806db8c6e0314ff6be8410`; `app.env.bak-cutover` made; live versions noted |
| 3–4 Copy, settings | ~21:15 | Settings were changed first, so the first copy fetched 0 files (HTTP 400); re-run with `APP_ENV=/srv/sidana/app.env.bak-cutover`: 79 tables, 110,974 rows, 11 files, all matching. Order fixed above |
| 5 Release | ~21:35 | Deploy run 48337745746; waited for the owner's approval in GitHub; smoke test passed |
| 6 n8n | ~21:55 | Credential key changed; Allowed Domains had to be changed too. 16 drafts published (WF1 needed none); work queue: 6 URLs changed, new live version `e3e7019a` |
| 7 Mark live | 22:02 | `ops.cutover` created |
| 8 Late writes | ~22:03 | Only sync tables and one session refresh: nothing to copy |
| 9 Check | ~22:05 | Owner, investor and test founder pages load (founder sent to the reset screen, as intended); a Storage file loads; Google sign-in opens Google; SYNC-PIPELINE and SYNC-BOOK wrote to the new server. Reset email tested next morning |
| 10 Backup | 22:04 | Full backup `20261209-163438F` (244.7 MB) |
| 11 Finish | 22:10 | CONFIG!B19 cleared and read back |
