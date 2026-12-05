#!/usr/bin/env bash
# Copies Supabase's official self-hosting files, at the pinned release, into a target folder
# (default /home/deploy/sidana-db), then puts our override next to them.
#
#   deploy/db/fetch-upstream.sh [target-dir]
#
# It refuses to touch a folder that already holds a database (volumes/db/data), so it can't
# overwrite a running install. Upgrades are a separate, rehearsed step (README: Upgrading).
set -euo pipefail

TAG=self-hosted/v0.8.6
COMMIT=d65dacdb74d173f73839c98c09d74ddcc88a6502
TARGET=${1:-/home/deploy/sidana-db}
HERE=$(cd "$(dirname "$0")" && pwd)

if [[ -d "$TARGET/volumes/db/data" ]]; then
  echo "Stop: $TARGET already holds a database. Use the upgrade steps in the README." >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone -q --depth 1 --filter=blob:none --sparse --branch "$TAG" \
  https://github.com/supabase/supabase.git "$work/src"
got=$(git -C "$work/src" rev-parse HEAD)
if [[ "$got" != "$COMMIT" ]]; then
  echo "Stop: tag $TAG now points at $got, expected $COMMIT. Check the release before using it." >&2
  exit 1
fi
git -C "$work/src" sparse-checkout set docker >/dev/null

mkdir -p "$TARGET"
cp -R "$work/src/docker/." "$TARGET/"
cp "$HERE/docker-compose.override.yml" "$TARGET/docker-compose.override.yml"
echo "$TAG $COMMIT" > "$TARGET/.supabase-version"
echo "Copied $TAG into $TARGET. Next: README step 3 (settings and keys)."
