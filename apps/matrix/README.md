# apps/matrix: the Matrix homeserver box

Our Matrix homeserver for the family chat: [continuwuity](https://continuwuity.org), pinned by digest, run with Docker Compose under systemd on the home box. There is no source code of ours here, only configuration and scripts. See ADR 0008 for the design and `docs/superpowers/specs/2026-12-08-matrix-orin-design.md` for this first pass.

**Household values never go in this folder's tracked files.** The server name, account names, tokens and passwords live in `.env` on the host (git-ignored, mode 600). `.env.example` shows every variable with placeholders.

## What lives where (on the host)

```
/srv/maple/matrix/
  compose.yaml, continuwuity.toml.tmpl, *.sh, maple-matrix.service   copied by deploy.sh
  .env                    household values and secrets (mode 600); never copied by deploy.sh
  generated/              the rendered config (mode 600), rebuilt on every start
  data/                   the database and media (owned by root). KEEP. Never wipe.
  db-backups/             the server's own online backups (owned by root)
  backups/                dated archives written by backup.sh (MATRIX_BACKUP_DEST)
/etc/systemd/system/maple-matrix.service
```

Settings fixed in the template: registration off, federation off, end-to-end encryption off; the client API on the port in `MATRIX_PORT` (8008), plain HTTP, home network only.

## First setup on a new host

Needs Docker and an account with SSH access. From a checkout, on your computer:

```bash
# 1. Copy the setup files over, then run setup once with sudo on the host.
ssh <host> 'mkdir -p ~/maple-setup'
scp apps/matrix/setup-orin.sh apps/matrix/maple-matrix.service <host>:maple-setup/
ssh -t <host> 'sudo ~/maple-setup/setup-orin.sh <user>'
#    Installs docker-compose-v2, creates /srv/maple/matrix owned by <user>,
#    adds <user> to the docker group (effectively root on the host), and
#    installs and enables the unit without starting it.

# 2. Copy the box and write its .env (secrets are generated on the host).
apps/matrix/deploy.sh <host> /srv/maple/matrix
ssh <host> '/srv/maple/matrix/init-env.sh /srv/maple/matrix <server name> <first account name>'

# 3. Create the accounts before the first start: the first account becomes
#    server admin, then test-a and test-b. The server must not be running.
ssh <host> '/srv/maple/matrix/create-accounts.sh /srv/maple/matrix'

# 4. Start it, then check.
ssh -t <host> 'sudo systemctl start maple-matrix'
ssh <host> 'cd /srv/maple/matrix && ./check-appservice.sh . && ./check-logins.sh .'
```

**The server name is permanent once accounts exist.** Creating accounts before the first start means the server never runs with its first-run registration token open.

Passwords are in the host's `.env`. Change the first account's password after signing in.

## Day to day

| Task | Command |
| --- | --- |
| Status | `systemctl status maple-matrix` |
| Logs | `cd /srv/maple/matrix && docker compose logs -f` |
| Stop | `sudo systemctl stop maple-matrix` |
| Start | `sudo systemctl start maple-matrix` |
| Turn off at boot | `sudo systemctl disable maple-matrix` |
| Deploy changed box files | `apps/matrix/deploy.sh <host> /srv/maple/matrix`, then restart |
| Restart | `sudo systemctl restart maple-matrix` |

Stop and start through systemd, not `docker compose stop`: the unit runs `docker compose up` in the foreground, and stopping the container behind its back leaves the unit confused.

## The appservice

The test appservice (`test-bot`, reserving `@_test_.*`) is registered on every start by the startup command list in the config (`admin_execute`); re-registering the same id replaces it. Its tokens are in `.env`. `check-appservice.sh` confirms its token works. No agent logic listens at its URL yet.

## Accounts

`create-accounts.sh` runs the server once in maintenance mode with `--execute` commands, so the server must be stopped. It creates any of the three accounts that do not exist and makes the first one admin. The server echoes passwords; the script filters them out.

To add someone later: stop the server, run the server's `users create-user <name> <password>` the same way (see the script), start it. **An account name can never be reused, even after deactivation.**

## Backup

```bash
ssh <host> '/srv/maple/matrix/backup.sh /srv/maple/matrix'
```

Online, with no downtime: it sends SIGUSR2, which makes the server write a RocksDB backup (`admin_signal_execute`), then packs that backup, the media, `.env` and the rendered config into `backups/matrix-<UTC time>.tar.gz` (mode 600). **The archive holds the tokens and passwords.** The server keeps its last two database backups.

Backups stay on the host's own disk for now. Copy them off it (`scp <host>:/srv/maple/matrix/backups/*.tar.gz .`) until an off-host destination is set in `MATRIX_BACKUP_DEST`.

## Restore

```bash
# On the host: restore into an empty folder, add the box files, start it.
/srv/maple/matrix/restore.sh <archive> /srv/maple/matrix-restore
# From your computer:
apps/matrix/deploy.sh <host> /srv/maple/matrix-restore
# On the host, to run it beside the live server: change MATRIX_PORT in
# /srv/maple/matrix-restore/.env (e.g. to 8028), then
cd /srv/maple/matrix-restore && ./render-config.sh . && docker compose up -d
```

`restore.sh` refuses a folder that is not empty. It rebuilds the database from the latest backup in the archive. A restored server must keep the same server name. Compose names each copy after its folder (`matrix-restore`), so a copy can never take over the live box's containers; a forgotten port change fails on the port clash.

To replace the live server with a restore: stop it, move `/srv/maple/matrix` aside, restore into `/srv/maple/matrix`, deploy, start.

To remove a test copy: `docker compose down` in its folder, then delete the folder through a container (its files are owned by root). Mount only the copy, never `/srv/maple`:

```bash
docker run --rm -v /srv/maple/matrix-restore:/r \
  busybox@sha256:a46257e06c82ad85242d0d38077d0a52d9896389ca60a1a59d3463db586e5fa4 \
  sh -c 'rm -rf /r/* /r/.[!.]*'
rmdir /srv/maple/matrix-restore
```

## Upgrading continuwuity

1. Pick a release and look up the digest of its image index (it must include `linux/arm64`).
2. Change the `image:` line in `compose.yaml` (tag and digest), commit, deploy.
3. Take a backup, then `sudo systemctl restart maple-matrix` and check the logs.

## Moving to another disk or host

Stop the server (`sudo systemctl stop maple-matrix`), copy `/srv/maple/matrix` as a whole (keeping root ownership, e.g. `sudo rsync -aH`), then start it. Or take a backup and restore it on the new host. The server name stays the same.

## Removing everything

```bash
sudo systemctl disable --now maple-matrix
sudo rm /etc/systemd/system/maple-matrix.service && sudo systemctl daemon-reload
sudo rm -rf /srv/maple/matrix          # deletes every account and message
```
