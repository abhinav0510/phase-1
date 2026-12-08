# Self-hosted Supabase on the portal's server

The database moves from Supabase's cloud to the same VPS that runs the portal. It is the same
Supabase software (database, logins, API, file storage, live updates), so the app's code does not
change; only its address and keys do.

```
Internet ──HTTPS──▶ nginx ──┬──▶ portal app                     (svdealflow.io)
                            └──▶ Supabase API gateway ──▶ auth, rest, storage, realtime ──▶ Postgres
                                 (db subdomain, allowed paths only)

Team ──SSH tunnel──▶ 127.0.0.1:8000 (Studio)   127.0.0.1:54322 (Postgres, for migrations)
```

Everything here lives in `/home/deploy/sidana-db` on the server, separate from the app in `/srv/sidana`. It sits in the `deploy` user's home so no root access is needed to run or maintain it.

## What runs, and what doesn't

| Runs | Memory cap | Why |
|---|---|---|
| `db` (Postgres 17) | 2.5 GB | The data |
| `auth` | 256 MB | Logins, password resets |
| `rest` | 256 MB | The API the app and n8n call |
| `storage` | 384 MB | Logos, MIS files, chat attachments |
| `realtime` | 512 MB | Live updates (used from Phase 3) |
| `meta`, `studio` | 256 + 512 MB | The admin dashboard, by SSH tunnel only |
| `api-gw` (Envoy) | 256 MB | Routes requests to the services |

Left out: edge functions and image transformation (the app uses neither), the connection pooler
(nothing connects to Postgres directly, and it would open ports to the internet), and the
logs/analytics stack. Worst case all caps together are about 4.9 GB, leaving room for the app.

## Rules

- **Nothing listens on the internet except nginx.** The gateway and Postgres bind to
  `127.0.0.1`. Docker bypasses the firewall for published ports, so never publish a port on
  `0.0.0.0` here.
- **nginx forwards only these paths** on the database subdomain: `/auth/v1/`, `/rest/v1/`,
  `/storage/v1/`, `/realtime/v1/`. Everything else, notably `/pg/` (full database access through
  postgres-meta), `/api/mcp`, `/realtime/v1/api/` and the Studio pages, returns 404.
- **Secrets stay on the server** in `/home/deploy/sidana-db/.env` (`chmod 600`). They never go in git.
- **Versions are pinned** (`fetch-upstream.sh`). No `latest` tags.

## First install

Take a Hostinger snapshot of the VPS first.

1. **Network shared with nginx** (once):
   ```bash
   docker network create sidana-edge
   ```
2. **Copy the pinned upstream files and our override:**
   ```bash
   deploy/db/fetch-upstream.sh /home/deploy/sidana-db
   ```
3. **Settings and keys.** In `/home/deploy/sidana-db`:
   ```bash
   cp .env.example .env && chmod 600 .env
   sh utils/generate-keys.sh --update-env     # new JWT secret, API keys, passwords
   ```
   Then edit `.env`:
   - `COMPOSE_FILE=docker-compose.yml:docker-compose.override.yml` (**required**: upstream sets
     only the first file, which would skip our override)
   - `SUPABASE_PUBLIC_URL=https://<db subdomain>` and `API_EXTERNAL_URL=https://<db subdomain>/auth/v1`
   - `SITE_URL=https://svdealflow.io`,
     `ADDITIONAL_REDIRECT_URLS=https://svdealflow.io/reset-password,https://svdealflow.io/auth/callback**`
     (the second is where investors land after Google sign-in)
   - `DISABLE_SIGNUP=false`, as in the cloud project: an investor's first Google sign-in creates
     their account. The app only lets in accounts that have an `app_users` row, which
     `/auth/callback` creates for investors with portal access.
   - `GOOGLE_ENABLED=true`, `GOOGLE_CLIENT_ID`, `GOOGLE_SECRET`: the Google OAuth client the cloud
     project uses, with `https://db.svdealflow.io/auth/v1/callback` added to its authorized
     redirect URIs in Google Cloud. The override passes them to auth.
   - SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL`,
     `SMTP_SENDER_NAME`), so password-reset emails send
   - `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` for Studio
4. **Backups before first start** (see Backups below): create `pgbackrest.env` from
   `pgbackrest.env.example` (`chmod 600`), then build the images:
   ```bash
   backup/build-images.sh
   ```
5. **Check the merged setup before starting anything:**
   ```bash
   docker compose config --services     # must list exactly: db meta realtime rest storage studio api-gw auth
   docker compose config | grep -A2 published   # every port must show host_ip 127.0.0.1
   ```
6. **Start:** `docker compose up -d`, then `docker compose ps` until all are healthy. Then
   `docker exec -u postgres supabase-db pgbackrest --stanza=sidana stanza-create`,
   `backup/pg-backup.sh full` and `backup/pg-restore-test.sh`, and add the cron lines below.
7. **nginx and HTTPS for the subdomain.** The app stack's nginx joins `sidana-edge` and serves
   `db.<domain>` with the path allow-list in `deploy/nginx/snippets/db.conf`. It ships with a
   normal app release. After that release, add the subdomain to the certificate once:
   ```bash
   cd /srv/sidana && ./scripts/dc.sh run --rm --no-deps --entrypoint certbot certbot certonly \
     --webroot -w /var/www/certbot -d svdealflow.io -d www.svdealflow.io -d db.svdealflow.io \
     --expand --non-interactive
   ./scripts/dc.sh exec nginx nginx -s reload
   ```
   Check: `curl -s https://db.svdealflow.io/auth/v1/health -H "apikey: <anon key>"` returns 200,
   and `https://db.svdealflow.io/pg/tables` returns 404.

## Reaching it from your Mac

```bash
ssh -N -L 8000:127.0.0.1:8000 -L 54322:127.0.0.1:54322 deploy@svdealflow.io
```

Then Studio is at `http://localhost:8000`, and migrations run with
`DATABASE_URL=postgres://postgres:<password>@127.0.0.1:54322/postgres db/migrate.sh status`.

## Copying the cloud project

`cloud-copy.sh` copies the current cloud Supabase project into this one: the `public` schema
(as `db/migrations/0001_baseline.sql`), every row in `public`, `auth` and `storage`, and every
file. Sign-in passwords are stored as hashes, so they copy over and nobody has to reset theirs.
It is for rehearsals and, once, for cut-over. It refuses to run once `ops.cutover` exists.

One-time setup: the cloud database password goes in `cloud-source.env` (mode 600, never
committed). Reset it in the Supabase dashboard (Project Settings → Database), then:

```bash
ssh -t deploy@svdealflow.io 'read -rsp "Cloud database password: " p; echo; printf "PGPASSWORD=%s\n" "$p" >> ~/sidana-db/cloud-source.env; echo Saved.'
```

The file also holds `PGHOST=db.<project-ref>.supabase.co`, `PGPORT=5432`, `PGUSER=postgres`,
`PGDATABASE=postgres` and `PGSSLMODE=require`. The cloud's file storage is read with the app's
own service key from `/srv/sidana/app.env`.

```bash
./cloud-copy.sh copy       # wipe the copy here and copy everything again (a few minutes)
./cloud-copy.sh compare    # row counts and files, cloud vs here
./cloud-copy.sh schema     # the cloud's public schema, to check or refresh 0001
./cloud-copy.sh late       # cut-over: rows the cloud changed after the last copy started
```

The copy stops before changing anything if the cloud's schema no longer matches `0001`
(someone ran a migration there). Its log is `backups/cloud-copy/copy.log`. The data dump is
deleted when the copy finishes.

Everything that must be switched on the day (app, n8n, server, sign-in) is listed in
[CUTOVER.md](CUTOVER.md).

**Cut-over day:** pause n8n (CONFIG!B19) and put the portal in maintenance first, so nothing
writes to the cloud during the copy. Run `copy`, check `compare` shows no differences, point the
app at `db.svdealflow.io`, then `create table ops.cutover (at timestamptz default now())` so the
copy can never run again over live data.

## Backups

Three layers, all in Backblaze B2 bucket `sidana-backups`, all encrypted before they leave the
server:

| What | Where in the bucket | How often | Kept |
|---|---|---|---|
| Every change (WAL), via Postgres `archive_command` | `pgbackrest/archive/` | continuously, at most 5 min behind | 14 days |
| Full copy (Sun) / changes since the full copy (other days) | `pgbackrest/backup/` | nightly 03:00 IST | 14 days |
| Recovery kit: `.env`, `pgbackrest.env`, the Postgres config volume with `pgsodium_root.key` | `db-kit/` | nightly, uploaded only when it changed | all |

Together they restore the database **to any moment of the last 14 days**.

- **pgBackRest** runs inside the db container (`postgres.Dockerfile` = upstream image +
  pgBackRest 2.57). Settings: `pgbackrest.conf` (no secrets). Secrets: `pgbackrest.env`
  (B2 key, encryption passphrase), `chmod 600`, never in git.
- **The recovery kit** is encrypted with age to the same public key as the app's backups
  (`BACKUP_AGE_RECIPIENT` in `/srv/sidana/backup.env`). The private key you already keep opens
  it, and it contains the pgBackRest passphrase, so the B2 copies are never locked away.
- **Status:** `backups/pg-status.json` after each run; log in `backups/pg-backup.log`.
  `docker exec -u postgres supabase-db pgbackrest --stanza=sidana info` lists every copy.
- **Alerts:** set `PG_BACKUP_HEARTBEAT_URL` in `pgbackrest.env` (healthchecks.io, period 1 day).

Cron (user `deploy`):
```
30 21 * * * /home/deploy/sidana-db/backup/pg-backup.sh > /dev/null 2>&1
30 22 1 * * /home/deploy/sidana-db/backup/pg-restore-test.sh >> /home/deploy/sidana-db/backups/restore-test.log 2>&1
```

**Restore test** (`backup/pg-restore-test.sh`, monthly and after any backup change): writes a
row to `ops.backup_canary`, waits until it is archived, restores everything from B2 into a
throwaway container and passes only if that row and every live table are there.

**B2 lifecycle rule.** The bucket's rule must only apply to the app's snapshot files
(prefix `sidana-`). pgBackRest keeps index files it writes once; a rule on the whole bucket
would hide them after 90 days and break the archive. pgBackRest deletes its own old copies.

### Real restore (server lost or data damaged)

1. On the new or same server, decrypt the newest kit from `db-kit/` with your age private key
   (`age -d -i key.txt db-kit-....tar.age | tar -x`) and put `.env`, `pgbackrest.env` in
   `/home/deploy/sidana-db`; copy `db-config/` into the `sidana-db_db-config` volume.
2. Install as in First install, steps 1–4, but don't start the stack.
3. Restore into the empty data folder, either latest or to a moment:
   ```bash
   docker compose run --rm --no-deps --entrypoint sh -u postgres db -c \
     "pgbackrest --stanza=sidana restore --type=time --target='2026-12-05 14:30:00+00' --target-action=promote"
   ```
   (Leave out `--type` and `--target` for the latest state.)
4. `docker compose up -d`, then take a full backup at once: `backup/pg-backup.sh full`.

## Upgrading

Never in place. Bump the tag and commit in `fetch-upstream.sh` (and the `FROM` line in `postgres.Dockerfile` if the Postgres image changed; `build-images.sh` refuses a mismatch), read Supabase's
`docker/CHANGELOG.md` for the versions in between, rehearse on a scratch copy restored from
backup, then upgrade production in a quiet window with a snapshot taken first.
