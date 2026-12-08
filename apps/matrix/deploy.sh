#!/usr/bin/env bash
# Copies the box files to the host. Never touches .env, data or backups.
# Usage: deploy.sh <ssh-target> <remote-dir>
#   deploy.sh user@host /srv/maple/matrix
#   deploy.sh "" /some/local/dir        (empty target deploys locally)
set -euo pipefail

target="${1?usage: deploy.sh <ssh-target> <remote-dir>}"
dest="${2:?usage: deploy.sh <ssh-target> <remote-dir>}"
src="$(cd "$(dirname "$0")" && pwd)/"

excludes=(
  --exclude=.env --exclude=data/ --exclude=db-backups/ --exclude=backups/
  --exclude=generated/ --exclude=test/
)

if [ -z "$target" ]; then
  mkdir -p "$dest"
  rsync -a --delete --itemize-changes "${excludes[@]}" "$src" "$dest/"
else
  ssh "$target" "mkdir -p '$dest'"
  rsync -a --delete --itemize-changes "${excludes[@]}" "$src" "$target:$dest/"
fi
