#!/usr/bin/env bash
# Confirms the test appservice is registered: its token must authenticate as
# its sender account. Run on the host.
# Usage: check-appservice.sh <box-dir>
set -euo pipefail

box="${1:?usage: check-appservice.sh <box-dir>}"
set -a
# shellcheck disable=SC1091
. "$box/.env"
set +a

want="@test-bot:${MATRIX_SERVER_NAME}"
got="$(curl -fsS -H "Authorization: Bearer ${MATRIX_AS_TOKEN}" \
  "http://localhost:${MATRIX_PORT}/_matrix/client/v3/account/whoami?user_id=%40test-bot%3A${MATRIX_SERVER_NAME}" |
  jq -r .user_id)"

if [ "$got" = "$want" ]; then
  echo "appservice ok: $got"
else
  echo "appservice check failed: got '$got', want '$want'" >&2
  exit 1
fi
