#!/usr/bin/env bash
# Tests for deploy.sh and init-env.sh. Run: bash apps/matrix/test/deploy.test.sh
set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
fails=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; fails=$((fails + 1)); }

# deploy.sh with an empty ssh target deploys to a local folder.
target="$(mktemp -d)/box"
if bash "$here/deploy.sh" "" "$target" >/dev/null 2>&1 && [ -f "$target/compose.yaml" ]; then
  pass "first deploy copies compose.yaml"
else
  fail "first deploy did not copy compose.yaml"
fi
[ -e "$target/test" ] && fail "tests were deployed" || pass "tests not deployed"

mkdir -p "$target/data" "$target/backups" "$target/db-backups" "$target/generated"
echo secret >"$target/.env"
echo db >"$target/data/x"
echo bk >"$target/backups/y"
echo cf >"$target/generated/continuwuity.toml"
bash "$here/deploy.sh" "" "$target" >/dev/null 2>&1
for f in .env data/x backups/y generated/continuwuity.toml; do
  [ -f "$target/$f" ] && pass "second deploy keeps $f" || fail "second deploy removed $f"
done
grep -qx secret "$target/.env" && pass ".env unchanged" || fail ".env changed"

# init-env.sh refuses to overwrite an existing .env.
if bash "$here/init-env.sh" "$target" example.org someone >/dev/null 2>&1; then
  fail "init-env.sh overwrote an existing .env"
else
  pass "init-env.sh refuses an existing .env"
fi
grep -qx secret "$target/.env" && pass ".env still unchanged" || fail ".env changed by init-env"

# init-env.sh fills a new .env with the given names and fresh secrets.
fresh="$(mktemp -d)"
cp "$here/.env.example" "$here/continuwuity.toml.tmpl" "$fresh/"
if bash "$here/init-env.sh" "$fresh" scratch.test admin-scratch >/dev/null 2>&1; then
  grep -qx 'MATRIX_SERVER_NAME=scratch.test' "$fresh/.env" && pass "server name set" || fail "server name not set"
  grep -qx 'MATRIX_ADMIN_USER=admin-scratch' "$fresh/.env" && pass "admin user set" || fail "admin user not set"
  grep -q 'changeme' "$fresh/.env" && fail "placeholder secret left" || pass "no placeholder secrets"
  mode="$(stat -f '%Lp' "$fresh/.env" 2>/dev/null || stat -c '%a' "$fresh/.env")"
  [ "$mode" = "600" ] && pass ".env mode 600" || fail ".env mode is $mode"
  bash "$here/render-config.sh" "$fresh" >/dev/null 2>&1 && pass "fresh .env renders" || fail "fresh .env does not render"
else
  fail "init-env.sh failed on a fresh folder"
fi

rm -rf "$(dirname "$target")" "$fresh"
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
