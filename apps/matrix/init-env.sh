#!/usr/bin/env bash
# Writes a new .env for a box from .env.example, with fresh secrets.
# Refuses to touch an existing .env. Run it on the host, so secrets never
# leave it.
# Usage: init-env.sh <box-dir> <server-name> <admin-user>
set -euo pipefail

box="${1:?usage: init-env.sh <box-dir> <server-name> <admin-user>}"
server_name="${2:?usage: init-env.sh <box-dir> <server-name> <admin-user>}"
admin_user="${3:?usage: init-env.sh <box-dir> <server-name> <admin-user>}"
env_file="$box/.env"

if [ -e "$env_file" ]; then
  echo "$env_file already exists; not overwriting" >&2
  exit 1
fi
[ -f "$box/.env.example" ] || { echo "missing $box/.env.example" >&2; exit 1; }

secret() { openssl rand -hex 24; }

umask 077
tmp="$(mktemp "$box/.env.XXXXXX")"
while IFS= read -r line; do
  case "$line" in
    MATRIX_SERVER_NAME=*) echo "MATRIX_SERVER_NAME=$server_name" ;;
    MATRIX_ADMIN_USER=*) echo "MATRIX_ADMIN_USER=$admin_user" ;;
    MATRIX_ADMIN_PASSWORD=* | MATRIX_TEST_A_PASSWORD=* | MATRIX_TEST_B_PASSWORD=* | \
      MATRIX_AS_TOKEN=* | MATRIX_HS_TOKEN=*)
      echo "${line%%=*}=$(secret)" ;;
    *) echo "$line" ;;
  esac
done <"$box/.env.example" >"$tmp"
chmod 600 "$tmp"
mv "$tmp" "$env_file"
echo "wrote $env_file"
