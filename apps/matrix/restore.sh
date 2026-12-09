#!/usr/bin/env bash
# Restores a backup archive (from backup.sh) into an empty folder: rebuilds
# the RocksDB database from the latest backup in the archive, and puts back
# the media, .env and rendered config. Then deploy the box files into the
# folder (deploy.sh), check .env, and start it.
# Usage: restore.sh <archive.tar.gz> <empty-dir>
set -euo pipefail

archive="${1:?usage: restore.sh <archive.tar.gz> <empty-dir>}"
target="${2:?usage: restore.sh <archive.tar.gz> <empty-dir>}"

[ -f "$archive" ] || { echo "no such archive: $archive" >&2; exit 1; }
if [ -e "$target" ] && [ -n "$(ls -A "$target")" ]; then
  echo "$target is not empty; restore only into an empty folder" >&2
  exit 1
fi

mkdir -p "$target"
stage="$(mktemp -d "$target/.restore.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
tar -xzf "$archive" -C "$stage"

backups="$stage/db-backups"
latest="$(ls "$backups/meta" | sort -n | tail -1)"
[ -n "$latest" ] || { echo "no database backup in $archive" >&2; exit 1; }

# meta/<n>: timestamp, sequence number, file count, then "<path> crc32 <sum>".
mkdir -p "$target/data"
tail -n +4 "$backups/meta/$latest" | while read -r path _; do
  [ -n "$path" ] || continue
  name="$(basename "$path")"
  case "$path" in
    shared_checksum/*) name="${name%%_*}.sst" ;;
  esac
  cp "$backups/$path" "$target/data/$name"
done

if [ -d "$stage/data/media" ]; then
  cp -R "$stage/data/media" "$target/data/media"
fi
for f in .env generated; do
  [ -e "$stage/$f" ] && cp -R "$stage/$f" "$target/$f"
done
if [ -f "$target/.env" ]; then
  # Older boxes set COMPOSE_PROJECT_NAME in .env. Drop it, so Compose names
  # the restored copy after its folder and it cannot take over the live box.
  grep -v '^COMPOSE_PROJECT_NAME=' "$target/.env" >"$target/.env.tmp" || true
  mv "$target/.env.tmp" "$target/.env"
  chmod 600 "$target/.env"
fi

echo "restored database backup #$latest into $target/data"
echo "before starting it beside the live server, change MATRIX_PORT in $target/.env"
