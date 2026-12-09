#!/usr/bin/env bash
# Online backup of a running Matrix box, with no downtime:
#   1. sends SIGUSR2, which makes the server write a RocksDB backup
#      (admin_signal_execute = ["server backup-database"]);
#   2. packs that backup, the media folder, .env and the rendered config into
#      one archive at $MATRIX_BACKUP_DEST/matrix-<UTC time>.tar.gz (mode 600).
# The archive holds the server's tokens and passwords: keep it private.
# Restore with restore.sh.
# Usage: backup.sh <box-dir>
set -euo pipefail

# The data and backup folders are owned by root (the server runs as root in
# its container), so the packing runs in a small helper container.
HELPER_IMAGE="busybox@sha256:a46257e06c82ad85242d0d38077d0a52d9896389ca60a1a59d3463db586e5fa4"

box="$(cd "${1:?usage: backup.sh <box-dir>}" && pwd)"
cd "$box"
set -a
# shellcheck disable=SC1091
. ./.env
set +a

dest="${MATRIX_BACKUP_DEST:-backups}"
case "$dest" in /*) ;; *) dest="$box/$dest" ;; esac
mkdir -p "$dest"

latest_backup() {
  docker run --rm -v "$box/db-backups:/b:ro" "$HELPER_IMAGE" \
    sh -c 'ls /b/meta 2>/dev/null | sort -n | tail -1'
}

if [ -z "$(docker compose ps -q --status running continuwuity 2>/dev/null)" ]; then
  echo "the server is not running; an online backup needs it running" >&2
  exit 1
fi

before="$(latest_backup)"
docker compose kill -s SIGUSR2 continuwuity >/dev/null
after="$before"
for _ in $(seq 1 60); do
  sleep 1
  after="$(latest_backup)"
  [ -n "$after" ] && [ "$after" != "$before" ] && break
done
if [ -z "$after" ] || [ "$after" = "$before" ]; then
  echo "the server did not write a new database backup within 60 seconds" >&2
  exit 1
fi

name="matrix-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
docker run --rm -v "$box:/box:ro" -v "$dest:/out" -e N="$after" -e NAME="$name" \
  -e OWNER="$(id -u):$(id -g)" "$HELPER_IMAGE" sh -euc '
    cd /box
    files=".env generated db-backups/meta/$N db-backups/private/$N data/media"
    shared=$(tail -n +4 "db-backups/meta/$N" | awk "{print \$1}" | grep "^shared_checksum/" | sed "s|^|db-backups/|")
    tar -czf "/out/$NAME" $files $shared
    chown "$OWNER" "/out/$NAME"
    chmod 600 "/out/$NAME"
  '
echo "$dest/$name (database backup #$after)"
