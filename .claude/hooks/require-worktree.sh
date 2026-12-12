#!/usr/bin/env bash
# PreToolUse(Edit|Write|NotebookEdit): refuses edits in this repo's main checkout,
# so agents work in a worktree. Gitignored files (.env, CLAUDE.local.md) live only
# there and stay editable. Shell commands are not checked: see rules/workflow.md.
# Exit 0 allows; exit 2 refuses and shows stderr to the agent. It is a reminder, not
# a security boundary: input it cannot read (or a machine without jq) is allowed.
set -uo pipefail

input=$(cat)
path=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")
[ -n "$path" ] || exit 0
[[ $path == /* ]] || path="$(jq -r '.cwd' <<<"$input")/$path"

# Remove . and .. by text: parts of the path may not exist yet.
parts=()
IFS=/ read -ra raw <<<"$path"
for part in "${raw[@]}"; do
  case "$part" in
    ""|.) ;;
    ..) [ "${#parts[@]}" -eq 0 ] || unset "parts[$((${#parts[@]} - 1))]" ;;
    *) parts+=("$part") ;;
  esac
done
path=$(printf '/%s' "${parts[@]}")
# An edit through a symlink changes the file it points at.
[ ! -L "$path" ] || path=$(readlink -f "$path")

# The nearest folder that exists decides which checkout the file belongs to.
dir=$(dirname "$path")
while [ ! -d "$dir" ]; do dir=$(dirname "$dir"); done
rest=${path#"$dir"}
dir=$(cd "$dir" && pwd -P) || exit 0

git_path() { git -C "$1" rev-parse --path-format=absolute "$2" 2>/dev/null; }
common=$(git_path "$dir" --git-common-dir) || exit 0
[ "$common" = "$(git_path "${CLAUDE_PROJECT_DIR:-.}" --git-common-dir)" ] || exit 0
# A linked worktree has its own git dir; the main checkout uses the common one.
[ "$common" = "$(git_path "$dir" --git-dir)" ] || exit 0
git -C "$dir" check-ignore -q "$dir$rest" && exit 0

echo "This is the main checkout. Work in a worktree: use EnterWorktree (or \`git worktree add .claude/worktrees/<name>\`), then edit the same file there." >&2
exit 2
