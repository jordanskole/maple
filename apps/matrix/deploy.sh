#!/usr/bin/env bash
# Copies the box files to the host. Never touches .env, data or backups.
# Usage: deploy.sh <ssh-target> <remote-dir>
#   deploy.sh user@host /srv/maple/matrix
#   deploy.sh "" /some/local/dir        (empty target deploys locally)
#
# The destination must be an absolute path to a folder that is missing,
# empty, or already a box (holds compose.yaml). Stale box files are removed,
# but no folder inside the box is ever deleted, so data and backups under
# any name are safe.
set -euo pipefail

target="${1?usage: deploy.sh <ssh-target> <remote-dir>}"
dest="${2:?usage: deploy.sh <ssh-target> <remote-dir>}"
src="$(cd "$(dirname "$0")" && pwd)/"

case "$dest" in
  /*) ;;
  *) echo "the destination must be an absolute path: $dest" >&2; exit 1 ;;
esac

# Exits 0 if the folder may receive the box: missing, empty, or a box.
# shellcheck disable=SC2016
check='d="$1"; [ ! -e "$d" ] || [ -f "$d/compose.yaml" ] || [ -z "$(ls -A "$d")" ]'

rsync_opts=(
  -a --delete --itemize-changes
  --exclude=.env --exclude=test/
  --filter='protect /*/'
)

if [ -z "$target" ]; then
  sh -c "$check" _ "$dest" || { echo "$dest is not empty and is not a box; refusing" >&2; exit 1; }
  mkdir -p "$dest"
  rsync "${rsync_opts[@]}" "$src" "$dest/"
else
  # shellcheck disable=SC2029
  ssh "$target" "sh -c '$check' _ '$dest'" ||
    { echo "$target:$dest is not empty and is not a box; refusing" >&2; exit 1; }
  # shellcheck disable=SC2029
  ssh "$target" "mkdir -p '$dest'"
  rsync "${rsync_opts[@]}" "$src" "$target:$dest/"
fi
