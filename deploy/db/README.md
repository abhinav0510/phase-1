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
   - `SITE_URL=https://svdealflow.io`, `ADDITIONAL_REDIRECT_URLS=https://svdealflow.io/reset-password`
   - `DISABLE_SIGNUP=true` (accounts are created by the team, as today)
   - SMTP settings, so password-reset emails send
   - `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` for Studio
4. **Check the merged setup before starting anything:**
   ```bash
   docker compose config --services     # must list exactly: db meta realtime rest storage studio api-gw auth
   docker compose config | grep -A2 published   # every port must show host_ip 127.0.0.1
   ```
5. **Start:** `docker compose up -d`, then `docker compose ps` until all are healthy.
6. **nginx and HTTPS for the subdomain.** The app stack's nginx joins `sidana-edge` and serves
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

## Backups

Set up on Week 1, day 3: continuous archiving to B2 plus a daily full copy, and a restore test
before anything depends on this database. Until that passes, the cloud project stays the live
one.

## Upgrading

Never in place. Bump the tag and commit in `fetch-upstream.sh`, read Supabase's
`docker/CHANGELOG.md` for the versions in between, rehearse on a scratch copy restored from
backup, then upgrade production in a quiet window with a snapshot taken first.
