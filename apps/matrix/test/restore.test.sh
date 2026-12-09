#!/usr/bin/env bash
# Tests for restore.sh with a fake archive (no Docker).
# Run: bash apps/matrix/test/restore.test.sh
set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
fails=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; fails=$((fails + 1)); }

work="$(mktemp -d)"

# A fake archive in the layout backup.sh writes: RocksDB backup #2 (the
# latest; #1 is older and must be ignored), media, .env, rendered config.
src="$work/src"
mkdir -p "$src/db-backups/meta" "$src/db-backups/private/1" "$src/db-backups/private/2" \
  "$src/db-backups/shared_checksum" "$src/data/media" "$src/generated"
printf '1\n1\n1\nprivate/1/CURRENT crc32 1\n' >"$src/db-backups/meta/1"
printf '2\n7\n3\nshared_checksum/000008_sABC_1427.sst crc32 1\nprivate/2/CURRENT crc32 2\nprivate/2/MANIFEST-000005 crc32 3\n' \
  >"$src/db-backups/meta/2"
echo old >"$src/db-backups/private/1/CURRENT"
echo MANIFEST-000005 >"$src/db-backups/private/2/CURRENT"
echo manifest >"$src/db-backups/private/2/MANIFEST-000005"
echo sst8 >"$src/db-backups/shared_checksum/000008_sABC_1427.sst"
echo unlisted >"$src/db-backups/shared_checksum/000099_sABC_1.sst"
echo picture >"$src/data/media/abc"
printf 'MATRIX_SERVER_NAME=example.org\nCOMPOSE_PROJECT_NAME=matrix\nMATRIX_PORT=8008\n' >"$src/.env"
echo 'server_name = "example.org"' >"$src/generated/continuwuity.toml"
archive="$work/matrix-test.tar.gz"
tar -czf "$archive" -C "$src" .

# Case 1: restore into a fresh folder rebuilds data/ from the latest backup.
target="$work/restored"
if bash "$here/restore.sh" "$archive" "$target" >/dev/null 2>&1; then
  [ "$(cat "$target/data/000008.sst" 2>/dev/null)" = sst8 ] && pass "shared file renamed to 000008.sst" || fail "000008.sst missing"
  [ "$(cat "$target/data/CURRENT" 2>/dev/null)" = MANIFEST-000005 ] && pass "CURRENT from the latest backup" || fail "CURRENT wrong or missing"
  [ -f "$target/data/MANIFEST-000005" ] && pass "MANIFEST restored" || fail "MANIFEST missing"
  [ -e "$target/data/000099.sst" ] && fail "unlisted file restored" || pass "unlisted file left out"
  [ "$(cat "$target/data/media/abc" 2>/dev/null)" = picture ] && pass "media restored" || fail "media missing"
  [ -f "$target/.env" ] && pass ".env restored" || fail ".env missing"
  [ -e "$target/db-backups" ] && fail "raw backup left in target" || pass "no raw backup left in target"
  grep -q '^COMPOSE_PROJECT_NAME=' "$target/.env" && fail "restored .env keeps the live project name" || pass "restored .env has no project name (Compose uses the folder name)"
  grep -qx 'MATRIX_SERVER_NAME=example.org' "$target/.env" && pass "restored .env keeps the server name" || fail "restored .env lost the server name"
else
  fail "restore into a fresh folder failed"
fi

# Case 2: a non-empty target is refused and left unchanged.
busy="$work/busy"
mkdir -p "$busy"
echo keep >"$busy/existing"
if bash "$here/restore.sh" "$archive" "$busy" >/dev/null 2>&1; then
  fail "non-empty target accepted"
else
  pass "non-empty target refused"
fi
[ "$(ls "$busy")" = existing ] && pass "non-empty target unchanged" || fail "non-empty target changed"

# Case 3: a missing archive is refused.
if bash "$here/restore.sh" "$work/nope.tar.gz" "$work/x" >/dev/null 2>&1; then
  fail "missing archive accepted"
else
  pass "missing archive refused"
fi

rm -rf "$work"
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
