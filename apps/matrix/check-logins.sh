#!/usr/bin/env bash
# Signs in as each account in .env against the running server and prints the
# user ids that worked. Never prints passwords or tokens.
# Usage: check-logins.sh <box-dir>
set -euo pipefail

box="${1:?usage: check-logins.sh <box-dir>}"
set -a
# shellcheck disable=SC1091
. "$box/.env"
set +a

fails=0
login() {
  local user="$1" password="$2" body id
  body="$(jq -nc --arg u "$user" --arg p "$password" \
    '{type: "m.login.password", identifier: {type: "m.id.user", user: $u}, password: $p, inhibit_login: false}')"
  id="$(curl -sS -X POST -H 'Content-Type: application/json' -d "$body" \
    "http://localhost:${MATRIX_PORT}/_matrix/client/v3/login" | jq -r '.user_id // empty')"
  if [ -n "$id" ]; then
    echo "login ok: $id"
  else
    echo "login failed: $user" >&2
    fails=$((fails + 1))
  fi
}

login "$MATRIX_ADMIN_USER" "$MATRIX_ADMIN_PASSWORD"
login test-a "$MATRIX_TEST_A_PASSWORD"
login test-b "$MATRIX_TEST_B_PASSWORD"
[ "$fails" -eq 0 ]
