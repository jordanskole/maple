#!/usr/bin/env bash
# One-time host setup for the Matrix box. Run with sudo on the host, after
# deploy.sh has copied the box to /srv/maple/matrix. Safe to run again.
# Usage: sudo /srv/maple/matrix/setup-orin.sh <user>
#
# It installs the Docker Compose plugin, creates the box folders owned by
# <user>, adds <user> to the docker group, and installs and enables the
# systemd unit. It does not start the service and changes nothing else.
set -euo pipefail

user="${1:?usage: sudo setup-orin.sh <user>}"
here="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 1; }
id "$user" >/dev/null 2>&1 || { echo "no such user: $user" >&2; exit 1; }

if ! docker compose version >/dev/null 2>&1; then
  apt-get update
  apt-get install -y docker-compose-v2
fi

install -d -o "$user" -g "$user" -m 755 /srv/maple
install -d -o "$user" -g "$user" -m 750 /srv/maple/matrix /srv/maple/matrix-scratch

usermod -aG docker "$user"

sed "s/@USER@/$user/" "$here/maple-matrix.service" >/etc/systemd/system/maple-matrix.service
chmod 644 /etc/systemd/system/maple-matrix.service
systemctl daemon-reload
systemctl enable maple-matrix.service

echo "done. Log out and back in (or start a new SSH session) for the docker group to apply."
echo "Start with: sudo systemctl start maple-matrix   (after .env exists)"
