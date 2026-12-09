#!/usr/bin/env bash
# Renders <box-dir>/generated/continuwuity.toml from the template and .env.
# Usage: render-config.sh <box-dir>
set -euo pipefail

box="${1:?usage: render-config.sh <box-dir>}"
template="$box/continuwuity.toml.tmpl"
env_file="$box/.env"
out_dir="$box/generated"
out="$out_dir/continuwuity.toml"

# Only these variables are substituted; any other ${...} is left as written.
vars=(MATRIX_SERVER_NAME MATRIX_AS_URL MATRIX_AS_TOKEN MATRIX_HS_TOKEN)

[ -f "$template" ] || { echo "missing $template" >&2; exit 1; }
[ -f "$env_file" ] || { echo "missing $env_file" >&2; exit 1; }

set -a
# shellcheck disable=SC1090
. "$env_file"
set +a

rendered="$(cat "$template")"
for v in "${vars[@]}"; do
  value="${!v:-}"
  if [ -z "$value" ]; then
    echo "$v is empty in $env_file" >&2
    exit 1
  fi
  rendered="${rendered//"\${$v}"/$value}"
done

mkdir -p "$out_dir"
umask 077
tmp="$(mktemp "$out_dir/.continuwuity.toml.XXXXXX")"
printf '%s\n' "$rendered" >"$tmp"
chmod 600 "$tmp"
mv "$tmp" "$out"
echo "wrote $out"
