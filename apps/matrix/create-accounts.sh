#!/usr/bin/env bash
# Creates the accounts named in .env, in order: the admin account first (and
# makes it server admin), then test-a and test-b. Accounts that already exist
# are left alone. Runs the server once in maintenance mode, so the server must
# be stopped first (sudo systemctl stop maple-matrix). Output is filtered:
# the server echoes passwords, and this script never prints them.
# Usage: create-accounts.sh <box-dir>
set -euo pipefail

box="${1:?usage: create-accounts.sh <box-dir>}"
cd "$box"
set -a
# shellcheck disable=SC1091
. ./.env
set +a

if [ -n "$(docker compose ps -q --status running continuwuity 2>/dev/null)" ]; then
  echo "the server is running; stop it first (sudo systemctl stop maple-matrix)" >&2
  exit 1
fi

./render-config.sh . >/dev/null
admin_id="@${MATRIX_ADMIN_USER}:${MATRIX_SERVER_NAME}"

docker compose run --rm --no-deps -T continuwuity /sbin/conduwuit --maintenance -O admin_execute_errors_ignore=true \
  --execute "users create-user ${MATRIX_ADMIN_USER} ${MATRIX_ADMIN_PASSWORD}" \
  --execute "users make-user-admin ${admin_id}" \
  --execute "users create-user test-a ${MATRIX_TEST_A_PASSWORD}" \
  --execute "users create-user test-b ${MATRIX_TEST_B_PASSWORD}" \
  --execute "server shutdown" 2>&1 |
  grep -E -o 'Created new user account for @[^ ]+|already (exists|taken|registered)[^│]*|is now a server admin[^│]*|[Ee]rror[^│]*' |
  sort -u
echo "done. Start the server, then run check-logins.sh."
