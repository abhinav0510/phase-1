# Pilot sheet → database + CRM: migration and decoupling plan

Draft: 2 December 2026. Status: **proposal, for review. No code or workflow changed yet.**

**Decided (2 Dec 2026):** the primary database stays **Supabase (Option A, §9)**. The VPS
remains the app host (and an off-box backup target), not a database server. Admin/CRM read
the Supabase primary directly for live data; founder & investor panels read a cache/replica.

> This repo is public. Keep this file free of secrets, live URLs with tokens, and
> email addresses. It names workflow IDs and table names only.

---

## 1. What you asked for, and the one risk that drives the whole design

Four goals:

1. Move the **whole Pilot sheet** (`1hTpvAl…SliGq4`) into proper database tables.
2. Build a **CRM** to edit that data, replacing the sheet as the thing people touch.
3. Make sure the **n8n automation does not read the database in a way that a database
   crash — or a runaway workflow — can take the whole pipeline down.**
4. **After the CRM launches, the sheet is no longer the source of truth and the founder
   deletes it entirely.** Nothing — no workflow, no agent tool, no app path — may read or
   write it afterwards.

Goal 4 raises the stakes on goal 3, and goal 3 is already the hard one. **Here is why.**

Today the **Google Sheet is the source of truth** for deal sharing. The senders
(Workflows A–D, and E–H when on) read the `PIPELINE` tab **directly through the
Sheets API**. Supabase holds only a **one-way mirror** (`pipeline_deals`, written
by `SYNC-PIPELINE` every 5 min) that the **portal** reads. So right now:

- If **Supabase goes down**, the portal breaks but **deal sharing keeps running** —
  the senders never touch Supabase.
- If the **sheet** is wrong or locked, deal sharing breaks, but that is one well-understood
  dependency the team already watches (and `GLOBAL_PAUSE` / `CONFIG!B19` can stop it).

The moment the **database becomes the source of truth** — and once the sheet is
**deleted**, so there is no sheet to fall back to — that safety flips: a DB outage, a
lock, a slow query, or n8n hammering it can now **stop or corrupt deal sharing**, with
no sheet left as a backstop. Migrating without a decoupling layer would *remove* a
resilience you currently have for free. So the plan is not "point n8n at Postgres" — it is "put a
layer between n8n and Postgres that fails safe."

---

## 2. Current architecture (grounded, 2 Dec 2026)

Sources: `docs/system-handbook/04-data-model.md`, `MIGRATIONS/010-pipeline-mirror.sql`,
live n8n inspection in this session.

```
                 ┌──────────────────────────────────────────────┐
                 │   Pilot Google Sheet  (SOURCE OF TRUTH today)  │
                 │   PIPELINE · STARTUPS · INVESTORS · CONFIG ·    │
                 │   STARTUP_PROFILE · Founders Info · RUN LOG …   │
                 └───────┬───────────────────────────────┬────────┘
       reads+writes      │                               │  reads (whole tab)
   (Sheets API, direct)  │                               │
      ┌──────────────────▼─────────┐        ┌────────────▼───────────────┐
      │ Senders A–D (+E–H off)      │        │ ENGINE-DAILY, agents' "Prep"│
      │ Reply tools, meeting tools  │        │ read_book (range-guarded)   │
      │ ENGINE row-writer           │        └─────────────────────────────┘
      └──────────────┬──────────────┘
                     │  SYNC-PIPELINE (vRcs2Zuy78etLoxq), one-way, every 5 min
                     ▼
      ┌─────────────────────────────┐   PostgREST (service role)   ┌──────────────┐
      │ Supabase Postgres           │◄─────────────────────────────┤ n8n agents   │
      │ pipeline_deals (mirror)     │   mail_log, v_owed_replies,   │ db_read tool │
      │ mail_log, startups,         │   meetings, startups, …       │ (fixed query │
      │ investors, meetings, …      │   (read-only catalogue)       │  catalogue)  │
      └──────────────┬──────────────┘                              └──────────────┘
                     │  @supabase/supabase-js (service role, server only)
                     ▼
      ┌─────────────────────────────┐
      │ Founder Portal + admin panel │  reads the MIRROR, never the sheet
      └─────────────────────────────┘
```

Key facts that shape the plan:

- **n8n never opens raw Postgres connections.** It talks to Supabase only through
  **PostgREST** over HTTP, with the `httpCustomAuth` credential "Supabase service".
  PostgREST pools connections, so n8n cannot itself exhaust Postgres connections the
  way a raw-driver workflow could. **Keep this.**
- The agents already go through a **fixed query catalogue** (the `AgentGate` /
  `db_read` Code node: `owed_replies`, `recent_inbound`, `mail_history`, `meetings`,
  `startups`, `investors`, `heartbeat`, …). They **cannot compose SQL, name a table,
  or write**. This is already a decoupling layer — a good one. **Build on it.**
- `read_book` already **blocks unbounded reads** of PIPELINE (≤150 rows per read),
  because PIPELINE is ~1,900–7,850 rows and reading it whole causes the Sheets OOM we
  saw with Sender H. The DB version must keep an equivalent guard (pagination / limits).
- RLS is on for the mirror tables with **no anon/authenticated policy**; only the
  service role reads them. 009-production-rls and PROPOSED-rls are **not yet applied**
  (risks list item 14) — decide that before adding more tables.

---

## 3. The real failure modes to design against

Not "the DB might crash" in the abstract — these specific ways deal sharing can break
once the DB is the source of truth:

| # | Failure | Consequence if unhandled | Where it bites |
|---|---|---|---|
| F1 | **DB unreachable** when a sender runs | Sender errors or, worse, treats "no rows" as "nothing due" and silently sends nothing — or retries and double-sends | Senders A–H |
| F2 | **Partial write** — a send succeeds but the "mark as sent" write fails | Same deal sent again next run (duplicate to an investor) | Sender → status write |
| F3 | **Slow / locked DB** under CRM load + 5-min syncs + agent reads | Senders time out mid-run; queue backs up | All readers at once |
| F4 | **Runaway agent query** (e.g. the "read PIPELINE whole" attempt we saw) | One query locks or OOMs the shared DB the CRM and portal also use | Agent `db_read` |
| F5 | **No single pause** once the sheet is gone | `CONFIG!B19` disappears; nothing stops a bad run | GLOBAL_PAUSE today lives in the sheet |
| F6 | **Dual source of truth during cutover** | Sheet and DB disagree; a deal looks shared in one, not the other | Migration window |
| F7 | **CRM edit races the automation** | Human edits a row's `next_action` while the agent is acting on the old value | CRM ↔ agents |

The decoupling design in §5 maps one mitigation to each of these.

---

## 4. Target architecture

```
        ┌───────────────────────────────┐
        │   CRM (web app)                │  people edit deals here, not a sheet
        │   — extends the existing        │
        │     Next.js admin panel         │
        └───────────────┬───────────────┘
                        │ writes via the app's own server/service layer
                        ▼
        ┌───────────────────────────────┐
        │   Supabase Postgres            │   SOURCE OF TRUTH
        │   deals, startups, investors,  │
        │   meetings, mail_log, config,  │
        │   + outbox, + audit            │
        └───────┬───────────────┬────────┘
   read replica │               │  write path
   / pooler     │               │  (restricted role, statement_timeout)
   (reports,    │               │
    agent reads)│               ▼
                │     ┌───────────────────────────────┐
                │     │  Automation API  (gateway)     │  thin, versioned, idempotent
                │     │  - GET /due-deals?owner=&limit= │  endpoints the workflows call
                │     │  - POST /deals/:id/mark-sent    │  instead of touching tables
                │     │  - GET /config/pause            │
                │     └───────────────┬───────────────┘
                │                     │ HTTP (service token)
                ▼                     ▼
        ┌───────────────────────────────────────────────┐
        │   n8n workflows (senders, agents, syncs)        │
        │   NEVER query tables directly; call the API or  │
        │   the read-only replica; fail safe on error     │
        └───────────────────────────────────────────────┘
```

Two deliberate layers between n8n and the tables:

1. **Write path → an Automation API** (a small set of versioned endpoints on the
   existing Next.js backend, or Supabase Edge Functions). n8n asks "which deals are due
   for owner X?" and "mark D01234 sent" — it never writes rows and never knows the
   schema. This is the `AgentGate` catalogue idea, promoted from a Code node to a real
   service with tests, idempotency and an audit trail.
2. **Read path → a read replica or the session pooler**, on a **restricted DB role**
   with a `statement_timeout` and a row cap. Heavy reporting and agent reads go here, so
   they cannot lock or starve the CRM's write workload (F3, F4).

PostgREST stays the transport (no raw PG from n8n). The API layer sits logically in
front of it for writes; reads can keep using PostgREST against the replica.

---

## 5. The decoupling design, failure mode by failure mode

- **F1 (DB down) → fail safe, never fail silent.** Every sender's first step calls
  `GET /config/pause` **and** a `GET /due-deals`. If either call errors or times out
  (say >5s), the sender **aborts the run with a logged error** — it does **not** fall
  through to "nothing due" and it does **not** send. This mirrors today's `GLOBAL_PAUSE`
  abort. Add a shared n8n **error workflow** (risks item 8) so an aborted run is visible,
  not swallowed by `continueOnFail`.

- **F2 (partial write) → outbox + idempotency.** Marking a deal sent is a single
  `POST /deals/:id/mark-sent` carrying an **idempotency key** (deal_id + date + step).
  The API records intent in an **outbox** row *before* the send and flips it to `sent`
  after. If the send's status write fails, the next run sees the outbox row and **skips**
  rather than re-sending. This is the DB version of the sheet's `fu*_done` columns.

- **F3 (load) → separate the workloads.** CRM writes hit the primary; agent reads and
  reporting hit the **replica/pooler** on a role with `statement_timeout = 10s` and a
  hard `LIMIT`. The 5-minute `SYNC-PIPELINE` becomes unnecessary (no sheet to mirror) —
  one fewer writer on the primary.

- **F4 (runaway query) → the API is the only door, and it is allow-listed.** n8n cannot
  send SQL. Endpoints take `limit`/`owner`/`since` params with server-enforced caps
  (keep the ≤150-row rule from `read_book`). A single bad agent request returns a 400,
  not a table scan.

- **F5 (pause) → move GLOBAL_PAUSE into the DB, keep its exact semantics.** A
  `config(key, value)` table (or a `pause` row) read at the start of every sender via
  `GET /config/pause`. Same contract as `CONFIG!B19`: non-empty = abort; it never resets
  itself; a run already in flight is not killed. The CRM gets a **Pause deal sharing**
  button so nobody edits a cell. (This is what we did manually this morning.)

- **F6 (dual source during cutover) → one-way, one-way, then flip.** See §6. At no point
  are both the sheet and the DB writable for the same field.

- **F7 (CRM races automation) → optimistic concurrency + audit.** Each deal row has an
  `updated_at` / version. `mark-sent` and CRM saves check the version; a stale write is
  rejected and retried. Every write (human or agent) lands in an **audit table** with
  who/when/what — something the sheet never gave you.

---

## 6. Migration phases (deal flow stays live throughout)

Numbered to continue the existing `MIGRATIONS/` sequence (next is `011`). Each phase is
shippable and reversible on its own.

**Phase 0 — Prerequisites (do first, they are already on the risks list).**
- Apply or retire `009-production-rls.sql` / `PROPOSED-rls.sql` (risks item 14). New
  tables inherit the decided policy.
- Turn on the shared **error workflow** (risks item 8) so every later phase is observable.
- Confirm backups + a tested restore (risks item 3 — memory says backups went live
  13 Nov; verify the restore test still passes before making the DB load-bearing).

**Phase 1 — Model the *whole* sheet (every tab) in Postgres (additive, no behaviour
change).** Because the sheet is to be deleted, Phase 1 must cover **every tab the
automation touches, not just PIPELINE** — see the inventory in §6.5. Extend the
`pipeline_deals` design into a full, normalised set: `deals` (the write model, not just
a mirror), `startups`, `investors`, `investor_criteria`, `startup_profile`,
`founders_info`, `config`, `run_log`, `error_log`, `deal_ops`, plus `outbox` and `audit`.
Model the **separate startup-documents sheet** too (deck links / `last_mis_asked`). Keep
the existing syncs writing the mirror as-is. Nothing reads the new write tables yet.
`MIGRATIONS/011-crm-core.sql` (and `012-…` as needed per tab group).

**Phase 2 — Build the CRM read-only over the DB.** Extend the admin panel with a Deals
view, filters, and a deal detail page, reading the mirror (then the new tables). People
start *looking* at deals in the CRM while still *editing* the sheet. No automation change.

**Phase 3 — Stand up the Automation API + replica.** Build `/due-deals`,
`/deals/:id/mark-sent`, `/config/pause` with idempotency, caps and audit. Point them at
the DB. Add the restricted read role + replica/pooler. Cover with tests against the fake
services (the audit's `dev:mock` path). **No workflow calls them yet.**

**Phase 4 — Cut ONE sender over, behind a flag.** Pick the smallest sender (e.g. E or F,
currently off). Rewire only its "read due rows" and "mark sent" steps to the API; keep
everything else. Run it in dry mode first (the senders already have a `DRY OK` path), then
live. Watch for a week. This proves the fail-safe (F1), idempotency (F2) and pause (F5)
end to end on a low-volume sender.

**Phase 5 — Flip the source of truth, cut every remaining consumer over.** Once one
sender is proven, make the CRM/API the **writer** of deal state. Then work through the
**full §6.5 inventory**, not just the senders: the other three senders, the reply and
meeting agent tools, the guarded cell-write tool, ENGINE-DAILY's PIPELINE writer, the
`read_book` / documents-sheet reads, the AUTO INVESTORS/thesis correction jobs,
DAILY-REPORT, DEAL-OPS-DAILY, and every sync. Each is rewired to the DB/API and its sheet
access removed. Optionally run a **short, read-only** DB→sheet reverse-sync *only* during
the watch window, as a human-readable safety net — not a permanent fixture, because the
sheet is going away.

**Phase 6 — Prove zero readers, archive, then the founder deletes.** This is the
decommission gate (§6.5). The sheet is deleted **only** when:
1. No workflow, agent tool, or app path reads or writes the Pilot sheet **or** the
   startup-documents sheet — verified from n8n execution logs and Google Drive's
   file activity over a full business week, not from the config alone.
2. A **one-time archive** is taken and stored in the cold backup (a dated export of every
   tab; the sheet's own version history does not survive deletion).
3. The reverse-sync (if used) is turned off first, so deletion can't trigger a sync error.

Deletion is done by the **founder**, deliberately, after that gate passes. It is
**irreversible** — treat it as the last step, long after the CRM is the daily tool.

Rollback: every phase before deletion only *adds* a path; the previous path works until
its phase is explicitly retired, so backing out is "turn the flag off." **After deletion
there is no rollback** — which is the whole reason for the gate and the archive.

---

## 6.5 Everything that touches the sheet (the deletion gate)

Deleting the sheet is not a deal-sharing change — it is removing a dependency that **~65
active workflows plus the agents and (indirectly) the portal** were built around. The
handbook (`docs/system-handbook/03-n8n-workflows.md`) calls the Pilot sheet "the book"
and names it *the one source of truth* for five systems. Every one of these must be moved
off the sheet before it can go. Deleting with one reader left kills that path silently
(no error workflow is configured — risks item 8).

**Two Google files are in scope**, not one:
- The **Pilot sheet** (`1hTpvAl…SliGq4`) — tabs: `PIPELINE`, `STARTUPS`, `INVESTORS`,
  `INVESTOR_CRITERIA`, `STARTUP_PROFILE`, `Founders Info`, `CONFIG`, `RUN LOG`,
  `ERROR LOG`, `DEAL_OPS`, `ONBOARDING`, `MANUAL`, `THESIS_ASK`, and any others added since.
- The **separate startup-documents sheet** (deck links, `last_mis_asked`).

**Consumer classes to retire (from the handbook catalogue):**

| Class | Examples (ids) | Sheet access |
|---|---|---|
| Senders | A–D (+E–H), A=`TJUMpe2il97RIJi3` … | read PIPELINE/STARTUPS/CONFIG, write PIPELINE |
| Match engine | ENGINE-DAILY `F4xXHRFIr3gS2VHc` | read STARTUPS/INVESTORS/INVESTOR_CRITERIA, write PIPELINE |
| Agent read tools | read the book `pJWAdxMZ1iFYkB0Z`, documents sheet `XLLaf7UhShfqOOGo` | read all tabs |
| Agent write tools | guarded cell write `mLNKn6f1T0S7l4XQ`, write PIPELINE `KeLjKnBZna2qAJVL`, stamp `last_mis_asked` `ZkDBRC0CQ92yjapJ` | write STARTUPS/STARTUP_PROFILE/INVESTOR_CRITERIA/PIPELINE/docs sheet |
| Follow-up / housekeeping | AUTO INVESTORS `gK00sYw0C9WJsyH3`, thesis-drift `uVZYNehglgzw763P`, BOUNCE-WATCH, Reply Detection ×4, ASK-SEND, DEAL-OPS-DAILY | read/write various tabs |
| Reports | DAILY-REPORT `gS9DXz4E3gMzcXYP` | reads shares/responses (sheet-derived) |
| Syncs (sheet → Supabase) | SYNC-PIPELINE, SYNC-BOOK, SYNC-DECKS, SYNC-CONTACTS | read the sheet (these retire *last*, once nothing downstream needs the mirror) |
| Pause / config | `GLOBAL_PAUSE` at `CONFIG!B19` | the pause switch itself lives in the sheet today |
| One-off operator webhooks | CRIT-READ, CAL-*, ENGINE-UPLOAD, BACKFILL-*, … (dozens, mostly inactive) | audit each; retire or repoint |

**The gate is a checklist, verified from logs, not a date:**
1. For each class above, its sheet read/write is removed and replaced by the DB/API.
2. `GLOBAL_PAUSE` lives in the DB `config` table, with the CRM pause button (F5).
3. n8n execution logs show **zero** Sheets/`read_book`/documents-sheet calls for a full
   business week. (Note `saveDataSuccessExecution: none` on some tools — confirm by their
   absence from the tool's own logs and from Google Drive file-activity, not just n8n.)
4. Google Drive **file-activity** on both files shows no automated access for that week.
5. The one-time archive export is taken and in the cold backup.

Only then does the founder delete.

---

## 7. Risks specific to this migration

| Risk | Mitigation |
|---|---|
| **Name-matching drift** — two `nz()` rules already disagree (risks item 19); the DB join is by startup name | Fix to one normalisation rule in Phase 1 and backfill a stable `startup_id` key, so joins stop depending on free-text names |
| **The agents write prose into deal fields** (`investor_response`, `pass_reason`) | Keep those as free-text columns; don't over-normalise what the agents legitimately write as notes |
| **Making the DB load-bearing before backups are proven** | Phase 0 gate; do not start Phase 5 until a restore test passes |
| **Public repo** | No secrets in migrations or this doc; service tokens for the API live in n8n credentials / env, never in SQL |
| **Dedup across senders** (risks item 12 — a firm got two first emails) | The outbox + idempotency key is the permanent fix; design the key at firm level, matching the existing "pair by firm" rule in `deal-sharing.ts` |
| **Cutover window confusion** | Only ever one writable source per field; reverse-sync is read-only on the sheet side |
| **A forgotten reader after deletion** — one of ~65 workflows or a one-off webhook still hits the sheet and dies silently (no error workflow) | The §6.5 gate verified from n8n logs *and* Google Drive file-activity over a full week; turn the shared error workflow on first (risks item 8) so a stray call screams instead of vanishing |
| **Deletion is irreversible and the sheet's version history goes with it** | One-time full export into the cold backup before deletion; deletion is a deliberate, founder-owned last step, not part of a cutover |
| **The MANUAL / agent-notes tabs have no obvious DB home** | Decide in Phase 1 whether they become CRM fields, an audit/notes table, or are exported-and-dropped; don't discover an orphan at deletion time |

---

## 8. Decisions I need from you before Phase 1

1. **Where does the Automation API live?** Recommended: **extend the existing Next.js
   backend** (same auth, tests, deploy, `dev:mock`) rather than standing up a separate
   service. Alternative: Supabase Edge Functions (closer to the DB, but a second codebase).
2. **Read replica vs. session pooler.** Recommended: start with the **session pooler +
   a restricted role + statement_timeout** (cheap, no new infra); add a true read replica
   only if load proves it necessary.
3. **How far to normalise.** Recommended: a clean `deals` write model + reference tables,
   but keep agent free-text fields as-is. Full normalisation of every PIPELINE column is
   not worth it.
4. **Is Phase 2 CRM a new area or an extension of `/admin`?** Recommended: extend
   `/admin` (the audit already lays out a service/repository target structure to slot into).

Nothing here changes a workflow or a table yet — this is the plan to approve or redirect.

---

## 9. Where should the database live? (VPS Postgres vs Supabase)

The question raised: move the primary DB to **self-hosted Postgres on the Hostinger VPS**,
have the **CRM/admin panel read it directly for live updates**, and have **Supabase hold a
synced copy that serves the founder and investor panels**.

### 9.1 The one fact that decides this

"Postgres on the VPS instead of Supabase" is **not a like-for-like swap.** The handbook
(`04-DATABASE-AND-SUPABASE.md`) is explicit: Supabase gives this project **four** things —
a Postgres database, **user logins (Auth)**, **file Storage** (`startup-logos`,
`startup-mis` buckets), and the **PostgREST REST API** that n8n and the app use (plus
Realtime, available but not heavily used). Replacing it with bare Postgres means you also
have to **replace or keep Auth, Storage and the REST layer**. The founder and investor
logins *are* Supabase Auth; the portals can't sign anyone in without it.

### 9.2 The VPS reality

The VPS is a **Hostinger KVM 2: 2 vCPU, 7.8 GB RAM, 96 GB disk** (`09-HOSTINGER-VPS`),
today running only `sidana-app-1` (Next.js, ~88 MB) + nginx + certbot. It has headroom to
run a Postgres. But it is **one small box = one point of failure**, with **no managed
failover, no managed backups, no HA**. You are about to make the database the **sole**
source of truth (the sheet is being deleted). Putting that sole source on a single
2-vCPU VPS is the **opposite** of the resilience goal in §1 unless you invest in VPS-side
backups, monitoring and a restore drill — the same Phase-0 gate, but now entirely yours to
run, not Supabase's.

### 9.3 The "admin live, portals synced" split is sound — and independent of where the DB lives

The pattern you described — **admin/CRM reads the primary (live); founder & investor
panels read a synced copy (eventual)** — is a good one (it isolates portal traffic and a
portal bug from the write path). But it does **not** require two different database
*products*. "Live admin vs eventual portals" is a **replica/cache decision**, not a reason
to run Postgres on the VPS *and* Supabase:

- **Admin "live"** = the CRM reads the **primary** directly. True push-to-browser live
  needs Realtime (Supabase Realtime) or, self-hosted, Postgres `LISTEN/NOTIFY` + a
  websocket; otherwise "live" means "reads the primary, short poll." Decide which you mean.
- **Portals "synced"** = they read a **read replica / mirror** of the primary, or the same
  DB through RLS-scoped, cached reads.

### 9.4 Three options, with a recommendation

| Option | Primary (CRM/admin, write) | Portals (founder/investor, read) | Auth/Storage/Realtime | Ops burden | SPOF |
|---|---|---|---|---|---|
| **A. Keep Supabase as primary** *(current plan)* | Supabase Postgres | Same DB; admin reads primary, portals read a cache/replica | Supabase provides all | Lowest (managed) | Supabase-managed |
| **B. VPS Postgres primary, Supabase mirror for portals** *(your proposal)* | Self-hosted PG on VPS | Supabase, fed by VPS→Supabase sync | You must **keep a Supabase project for Auth/Storage** or rebuild them; realtime is yours | High (own PG + a cross-host sync) | **The VPS** |
| **C. Self-host the full Supabase stack on the VPS** | Supabase OSS (Postgres+GoTrue+Storage+PostgREST+Realtime) via Docker | Same stack; replica for portals | Kept (self-run) | High (own everything) | **The VPS** |

**Recommendation: Option A** — keep Supabase as the managed primary and get your
admin-live / portal-eventual split at the **app layer** (admin reads the primary; portals
read a short-TTL cache or a Supabase read replica). Reasons:
- It is becoming the **sole** source of truth; managed durability/backups/HA matter most
  exactly when there's no sheet to fall back on.
- You keep Auth + Storage + PostgREST + Realtime instead of rebuilding them.
- Option B is the **most** plumbing for the **least** benefit: you run Postgres ops on the
  VPS **and** a reliable **VPS→Supabase** sync (logical replication across hosts, or an
  app/n8n sync job) **and** still keep Supabase for Auth/Storage. Two databases, two
  failure surfaces.

**If the real driver is cost, control or data residency** (not architecture), prefer
**Option C over B**: self-hosting the *whole* Supabase stack keeps Auth/Storage/Realtime
rather than forcing you to recreate logins and buckets on bare Postgres. But then the VPS
is a hard single point of failure for the sole source of truth, so it needs its own
HA story, off-box backups (you already send backups to B2 — extend that to the DB), and a
tested restore **before** the sheet is deleted. A single KVM 2 is light for "the only copy
of the business."

### 9.5 Whichever option wins, the decoupling in §4–§5 is unchanged

n8n (cloud) still reaches the DB only through the **Automation API / PostgREST gateway**,
still **fails safe** on a DB error, and `GLOBAL_PAUSE` still lives in a `config` table. The
choice in §9 only moves *where the primary runs*; it does not change the rule that no
workflow queries tables directly.

### 9.6 Added decision for §8

5. **Where does the primary database run?** **DECIDED 2 Dec 2026: Option A — Supabase
   primary.** Admin reads the primary; portals read a cache/replica. The VPS stays the app
   host, not a DB server. Options B and C are kept here for the record only.
```