#!/usr/bin/env bash
# Tests require-worktree.sh against a throwaway repo with one linked worktree.
set -uo pipefail
hook="$(cd "$(dirname "$0")" && pwd)/require-worktree.sh"
tmp=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$tmp"' EXIT

new_repo() {
  git init -q "$1"
  mkdir -p "$1/src" "$1/docs/strategy"
  echo .env > "$1/.gitignore"
  touch "$1/src/x.ts" "$1/docs/strategy/x.md"
  git -C "$1" add .
  git -C "$1" -c user.name=t -c user.email=t@example.com commit -qm init
}
main="$tmp/main repo"
tree="$main/.claude/worktrees/w"
new_repo "$main"
new_repo "$tmp/other"
git -C "$main" worktree add -q "$tree"
ln -s "$main/src" "$tmp/link"
ln -s "$main/src/x.ts" "$tree/link.ts"
export CLAUDE_PROJECT_DIR="$main"

failed=0
# check <name> <expected exit> <cwd> <path> [input field]
check() {
  local err status
  err=$(jq -n --arg cwd "$3" --arg path "$4" --arg field "${5:-file_path}" \
    '{cwd: $cwd, tool_input: {($field): $path}}' | "$hook" 2>&1 >/dev/null)
  status=$?
  if [ "$status" -ne "$2" ]; then
    echo "FAIL $1: exit $status, expected $2. $err"; failed=1
  elif [ "$status" -eq 2 ] && [[ $err != *worktree* ]]; then
    echo "FAIL $1: the refusal does not mention a worktree: $err"; failed=1
  else
    echo "ok   $1"
  fi
}

check "tracked file in the main checkout" 2 "$main" "$main/src/x.ts"
check "new file in a missing directory" 2 "$main" "$main/a/b/new.ts"
check "relative path in the main checkout" 2 "$main" "src/x.ts"
check "main checkout path from inside the worktree" 2 "$tree" "$main/src/x.ts"
check "notebook in the main checkout" 2 "$main" "$main/n.ipynb" notebook_path
check "docs in the main checkout" 2 "$main" "$main/docs/strategy/x.md"
check "dot-dot path out of the worktree" 2 "$tree" "$tree/../../../src/x.ts"
check "dot-dot through a missing directory" 2 "$tree" "$tree/none/../../../../src/x.ts"
check "dot-dot between folder names" 2 "$tree" "$main/a/../b/../src/x.ts"
check "symlink into the main checkout" 2 "$main" "$tmp/link/x.ts"
check "symlinked file in the worktree that points at the main checkout" 2 "$tree" "$tree/link.ts"
check "existing file in the worktree" 0 "$tree" "$tree/src/x.ts"
check "new file in the worktree" 0 "$main" "$tree/a/b/new.ts"
check "relative path in the worktree" 0 "$tree" "src/x.ts"
check "gitignored file in the main checkout" 0 "$main" "$main/.env"
check "file outside any repo" 0 "$main" "$tmp/note.md"
check "file in another repo" 0 "$main" "$tmp/other/src/x.ts"
CLAUDE_PROJECT_DIR="$tree" check "project dir is the worktree" 2 "$tree" "$main/src/x.ts"

# Allowed on purpose: the hook is a reminder, so input it cannot judge passes.
check "no path in the input" 0 "$main" ""
if echo "not json" | "$hook" >/dev/null 2>&1; then echo "ok   unreadable input"; else echo "FAIL unreadable input"; failed=1; fi

exit "$failed"
