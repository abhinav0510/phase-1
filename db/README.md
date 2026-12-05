# Database changes

Every change to the database is a numbered SQL file in `db/migrations/`, applied once, in order,
by `db/migrate.sh`. This replaces the hand-run files in `MIGRATIONS/` (001–010), which stay as
history.

## Rules

1. **One change, one file:** `NNNN_short_name.sql`, e.g. `0002_team_members_and_mailboxes.sql`.
   Take the next free number.
2. **Never edit a file once it is applied anywhere.** The runner stores a checksum and refuses to
   continue if an applied file changes. Fix forward with a new file.
3. **Each file runs in one transaction**, so it applies completely or not at all. Don't put
   `begin`/`commit` in the file. (`create index concurrently` can't run in a transaction; give
   it its own file and a note.)
4. **Additive first.** New tables and columns before anything is renamed or dropped. A drop only
   comes after the code and n8n stop using the thing (see `docs/architecture/DELIVERY-PHASES.md`).
5. **No data in this repo.** Files hold structure, functions, policies and fixed lookup values
   only. No emails, names, keys or URLs with tokens: the repository is shared.
6. **Rehearse before production:** apply to the staging copy first, then production.

## Running it

The connection string is secret: keep it in your shell, never in a file in the repo.

```bash
export DATABASE_URL='postgres://...'   # staging or production
db/migrate.sh status    # applied and pending files
db/migrate.sh plan      # what apply would do
db/migrate.sh apply     # apply pending files; asks you to type the host first
```

On the self-hosted server the database is not reachable from the internet. Open an SSH tunnel
first (see `deploy/db/README.md`) and point `DATABASE_URL` at `127.0.0.1`.

Applied files are recorded in `ops.schema_migrations`. The `ops` schema is not exposed through
the API.

## Where things stand

| Number | Contents | Status |
|---|---|---|
| 0001 | Baseline: the schema as it exists today, dumped from the current project | Added when the current project is copied to the new server (Week 1, day 4) |
| 0002+ | New design, module by module (`docs/architecture/DB-SCHEMA-DESIGN.md` §5) | Week 2 onward |
