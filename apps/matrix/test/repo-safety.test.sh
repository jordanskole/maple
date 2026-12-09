#!/usr/bin/env bash
# Checks that keep household values and secrets out of the public repo and
# the server off the internet. Run: bash apps/matrix/test/repo-safety.test.sh
set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
fails=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; fails=$((fails + 1)); }

# Files the box writes at run time must be git-ignored inside the checkout.
for p in .env generated/continuwuity.toml data/x db-backups/x backups/x.tar.gz; do
  if git -C "$here" check-ignore -q "$p"; then pass "ignored: $p"; else fail "not ignored: $p"; fi
done

# The client port is published on IPv4 only (the host has a global IPv6
# address; the server must not be reachable from outside the house).
if grep -qE '^\s*- "0\.0\.0\.0:\$\{MATRIX_PORT:-8008\}:8008"' "$here/compose.yaml"; then
  pass "port published on IPv4 only"
else
  fail "port not pinned to 0.0.0.0"
fi

# systemd alone restarts the server: no Docker restart policy (which would
# start a container at boot before the unit renders its config, and revive
# scratch or restored copies), and the unit restarts on any exit.
grep -qE '^\s*restart:' "$here/compose.yaml" && fail "compose.yaml sets a Docker restart policy" || pass "no Docker restart policy"
grep -qx 'Restart=always' "$here/maple-matrix.service" && pass "unit restarts on any exit" || fail "unit does not use Restart=always"
grep -q -- '--abort-on-container-exit' "$here/maple-matrix.service" && pass "unit's compose exits when the server exits" || fail "unit's compose up does not abort on container exit"

# CI runs these box tests.
ci="$here/../../.github/workflows/ci.yml"
grep -q 'apps/matrix/test/' "$ci" && pass "CI runs the box tests" || fail "CI does not run the box tests"

# .env.example does not set a Compose project name (it defaults to the folder
# name, so a restored or scratch copy cannot take over the live project).
grep -q '^COMPOSE_PROJECT_NAME=' "$here/.env.example" && fail ".env.example sets COMPOSE_PROJECT_NAME" || pass ".env.example leaves the project name to the folder"

[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
