# Supabase's Postgres image plus pgBackRest, which archives every change (WAL) and takes the
# weekly/daily copies to Backblaze B2. Built on the server by backup/build-images.sh; the
# override runs the db service from this image instead of the upstream one.
#
# Keep the FROM tag equal to the db image in the pinned upstream docker-compose.yml.
FROM supabase/postgres:17.6.1.136

RUN apk add --no-cache pgbackrest=2.57.0-r0 \
 && install -d -o postgres -g postgres -m 750 /var/spool/pgbackrest /var/log/pgbackrest /tmp/pgbackrest
