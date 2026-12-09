#!/usr/bin/env bash
# Tests for render-config.sh. Run: bash apps/matrix/test/render-config.test.sh
set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
fails=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; fails=$((fails + 1)); }

setup_box() {
  local dir
  dir="$(mktemp -d)"
  cp "$here/continuwuity.toml.tmpl" "$here/.env.example" "$here/render-config.sh" "$dir/" 2>/dev/null
  cp "$here/.env.example" "$dir/.env" 2>/dev/null
  echo "$dir"
}

# Case 1: renders the example values with the required settings.
box="$(setup_box)"
if bash "$box/render-config.sh" "$box" >/dev/null 2>&1; then
  out="$box/generated/continuwuity.toml"
  for want in 'server_name = "example.org"' 'allow_registration = false' \
    'allow_federation = false' 'allow_encryption = false' 'appservices register' \
    'id: test-bot' 'regex: "@_test_.*"' 'sender_localpart: test-bot'; do
    if grep -qF "$want" "$out"; then pass "contains $want"; else fail "missing $want"; fi
  done
  if grep -q '\${' "$out"; then fail "unsubstituted \${...} left"; else pass "no \${...} left"; fi
  # GNU stat first: on Linux, `stat -f` means filesystem status and succeeds.
  mode="$(stat -c '%a' "$out" 2>/dev/null || stat -f '%Lp' "$out")"
  if [ "$mode" = "600" ]; then pass "mode 600"; else fail "mode is $mode, want 600"; fi
else
  fail "render-config.sh failed on the example .env"
fi
rm -rf "$box"

# Case 2: a blank required variable is refused.
box="$(setup_box)"
sed -i.bak 's/^MATRIX_AS_TOKEN=.*/MATRIX_AS_TOKEN=/' "$box/.env" 2>/dev/null
if bash "$box/render-config.sh" "$box" >/dev/null 2>&1; then
  fail "blank MATRIX_AS_TOKEN accepted"
else
  pass "blank MATRIX_AS_TOKEN refused"
fi
rm -rf "$box"

# Case 3: a value from outside the allowed list is not substituted.
box="$(setup_box)"
if [ -f "$box/continuwuity.toml.tmpl" ]; then
  echo '# home is ${HOME}' >>"$box/continuwuity.toml.tmpl"
  bash "$box/render-config.sh" "$box" >/dev/null 2>&1
  if grep -qF '# home is ${HOME}' "$box/generated/continuwuity.toml" 2>/dev/null; then
    pass "only listed variables are substituted"
  else
    fail "unlisted variable was substituted or render failed"
  fi
else
  fail "template missing"
fi
rm -rf "$box"

[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
