-- 0023 The sheet refresh's scratch tables stop filling the backups.
--
-- Every refresh from the sheet copy (db/loader/refresh-from-copy.sh, up to every 15 minutes) stores
-- a full copy of the sheet in staging.raw_rows, writes one outcome per row and the review list, then
-- deletes the oldest copy. On 21 Dec 2026 that was about two thirds of the database's change log,
-- which is shipped to the off-site backups.
--
-- These three tables are working space: each refresh reads only the copy it has just taken, and
-- nothing else reads them (staging.snapshots keeps the row counts the refresh compares against, and
-- stays logged). Unlogged tables are not written to the change log and are left out of backups. The
-- catch: after a crash or a restore they come back empty. The next refresh fills them again.

alter table staging.raw_rows set unlogged;
alter table migration.row_outcomes set unlogged;
alter table migration.issues set unlogged;
