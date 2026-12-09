# Matrix homeserver on the Orin: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A continuwuity homeserver running as a box on the Orin under systemd, with an appservice registered from config, a dev page in `apps/web` that chats through it, and a tested backup and restore.

**Architecture:** `apps/matrix/` holds no source of ours: a Compose file with the image pinned by digest, a config template rendered on the Orin from a git-ignored `.env`, shell scripts for setup, deploy, accounts, backup and restore, and a runbook. The Mac copies the box to `/srv/maple/matrix/` over SSH. `apps/web` gains a small `matrix` domain and a `/dev/matrix` route using `matrix-js-sdk`.

**Tech Stack:** continuwuity v26.11.1 (RocksDB), Docker Compose v2, systemd, bash, `envsubst`, `jq`, `curl`; TanStack Start, Chakra UI v3, `matrix-js-sdk` 45.x.

**Spec:** `docs/superpowers/specs/2026-12-08-matrix-orin-design.md`

## Global Constraints

- **No household values in tracked files or commit messages:** not the family domain, the Orin's hostname or login, account names of real people, tokens or passwords. They live in `/srv/maple/matrix/.env` on the Orin (mode 600) or in the git-ignored `apps/web/.env.local`. Placeholders in the repo: `example.org`, `changeme`, `orin.local`.
- Image: `forgejo.ellis.link/continuwuation/continuwuity:v26.11.1@sha256:85e6ebbd27532cc71c7be3cd41357fb13c03ddf8cffce348eda396caf45e2fc2` (an OCI index with `linux/arm64`; checked 2026-12-08).
- Registration off, federation off, encryption off: `allow_registration = false`, `allow_federation = false`, `allow_encryption = false`.
- Home network only. No router, DNS or tunnel changes. No AWS or Neon resources.
- Wipe-and-retry only under the throwaway server name `scratch.test` in `/srv/maple/matrix-scratch/` on port 8018. The real data folder `/srv/maple/matrix/data/` is never wiped once the real first start has happened.
- Account order on the real server: Jordan's account (name from `.env`, `MATRIX_ADMIN_USER`) first, then `test-a`, `test-b`. No other real account.
- Appservice names: id `test-bot`, sender localpart `test-bot`, exclusive user namespace `@_test_.*`.
- On the Orin, `sudo` is Jordan's: the builder never runs `sudo`. Ask Jordan before installing anything beyond `docker-compose-v2` and the unit, or removing anything.
- Do not touch the main checkout, the `durable-functions` branch, `apps/durable-functions`, `docs/strategy/` or `docs/architecture/`.
- Push only when Jordan says.

## Review Focus

1. **A restart re-runs startup commands.** Expect re-registering the appservice to replace it, not fail or duplicate. Test: Task 3 restarts twice and lists appservices.
2. **The Orin's address changes (DHCP).** Expect the web page to reach the server by `orin.local`-style hostname, not an IP. Test: Task 5 uses the hostname in `VITE_MATRIX_HOMESERVER_URL`.
3. **The deploy run over an existing install.** Expect `.env`, `data/` and `backups/` untouched. Test: Task 2's deploy test checks they survive a second deploy.
4. **Restore pointed at the live data folder or a non-empty one.** Expect a refusal. Test: Task 6's restore test.
5. **The browser and CORS.** A page on `http://localhost:3000` calling `http://<orin>:8008`. Expect continuwuity's CORS headers to allow it. Test: Task 5's manual check reads the network panel for no CORS errors.

---

### Task 1: The box files and config rendering

**Files:**
- Create: `apps/matrix/compose.yaml`, `apps/matrix/continuwuity.toml.tmpl`, `apps/matrix/.env.example`, `apps/matrix/render-config.sh`
- Test: `apps/matrix/test/render-config.test.sh`

**Interfaces:**
- Produces: `.env` variables `MATRIX_SERVER_NAME`, `MATRIX_PORT` (default 8008), `COMPOSE_PROJECT_NAME`, `MATRIX_ADMIN_USER`, `MATRIX_ADMIN_PASSWORD`, `MATRIX_TEST_A_PASSWORD`, `MATRIX_TEST_B_PASSWORD`, `MATRIX_AS_TOKEN`, `MATRIX_HS_TOKEN`, `MATRIX_AS_URL`, `MATRIX_BACKUP_DEST`.
- Produces: `render-config.sh <box-dir>` writes `<box-dir>/generated/continuwuity.toml` (mode 600) from the template and `<box-dir>/.env`; exits non-zero if any `${...}` remains or a required variable is empty.
- Produces: Compose service `continuwuity`, mounting `./generated/continuwuity.toml` read-only at `/etc/continuwuity.toml`, `./data` at `/var/lib/continuwuity`, `./db-backups` at `/var/lib/continuwuity-backups`; publishes `${MATRIX_PORT}:8008`; `restart: unless-stopped`; `CONTINUWUITY_CONFIG=/etc/continuwuity.toml`.

- [ ] **Step 1: Write the failing test** `render-config.test.sh`: in a temp dir with `.env.example` copied to `.env`, run `render-config.sh`; assert the output contains `server_name = "example.org"`, `allow_registration = false`, `allow_federation = false`, `allow_encryption = false`, `appservices register`, `id: test-bot`, `regex: "@_test_.*"`, file mode `600`, and no `${`. Second case: blank `MATRIX_AS_TOKEN` makes it exit non-zero.
- [ ] **Step 2: Run** `bash apps/matrix/test/render-config.test.sh`. Expected: FAIL (script missing).
- [ ] **Step 3: Write the template and script.** The template sets `server_name`, `address = ["0.0.0.0"]`, `port = 8008`, `database_path = "/var/lib/continuwuity"`, `database_backup_path = "/var/lib/continuwuity-backups"`, `database_backups_to_keep = 2`, the three `allow_*` keys, `admin_signal_execute = ["server backup-database"]`, and `admin_execute` holding one TOML multi-line string: `appservices register` followed by a fenced YAML block (id, url, as_token, hs_token, sender_localpart, `namespaces.users: [{exclusive: true, regex: "@_test_.*"}]`, `rate_limited: false`). Rendering uses `envsubst` with an explicit variable list so nothing else is substituted.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Check the workspace still installs:** `npm ci --dry-run` and `npx turbo run typecheck --dry-run` from the repo root. If a folder with no `package.json` under `apps/` breaks either, add `apps/matrix/package.json` with only `{"name": "@maple/matrix", "private": true}`.
- [ ] **Step 6: Commit** `apps/matrix: compose, config template and rendering`.

### Task 2: Setup, systemd and deploy

**Files:**
- Create: `apps/matrix/setup-orin.sh`, `apps/matrix/maple-matrix.service`, `apps/matrix/deploy.sh`, `apps/matrix/init-env.sh`
- Test: `apps/matrix/test/deploy.test.sh`

**Interfaces:**
- Consumes: Task 1's files and `render-config.sh`.
- Produces: `setup-orin.sh <user>` (run by Jordan with sudo, idempotent): installs `docker-compose-v2`; `mkdir -p /srv/maple/matrix /srv/maple/matrix-scratch` owned by `<user>`; `usermod -aG docker <user>`; installs the unit to `/etc/systemd/system/maple-matrix.service`; `systemctl daemon-reload && systemctl enable maple-matrix`. Does not start it.
- Produces: the unit: `After=docker.service network-online.target`, `Requires=docker.service`, `WorkingDirectory=/srv/maple/matrix`, `ExecStartPre=/srv/maple/matrix/render-config.sh /srv/maple/matrix`, `ExecStart=/usr/bin/docker compose up --remove-orphans`, `ExecStop=/usr/bin/docker compose down`, `Restart=on-failure`, `User=<user>` (written in by `setup-orin.sh`).
- Produces: `deploy.sh <ssh-target> <remote-dir>`: `rsync -a --delete` of `apps/matrix/` to the remote dir excluding `.env`, `data/`, `db-backups/`, `backups/`, `generated/`, `test/`. Prints what changed.
- Produces: `init-env.sh <box-dir> <server-name> <admin-user>`: refuses if `.env` exists; writes `.env` (mode 600) from `.env.example`, filling tokens and passwords with `openssl rand -hex 32` / `-base64 18`.

- [ ] **Step 1: Write the failing test** `deploy.test.sh`: using a local temp dir as the "remote" (`deploy.sh "" <dir>` means local), deploy; create `.env`, `data/x`, `backups/y`; deploy again; assert all three survive and `compose.yaml` is present. And `init-env.sh` on a dir with `.env` exits non-zero and leaves it unchanged.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Write the four files.**
- [ ] **Step 4: Run the test.** Expected: PASS. Also `shellcheck apps/matrix/*.sh` if available.
- [ ] **Step 5: Commit** `apps/matrix: setup script, systemd unit and deploy`.
- [ ] **Step 6: Checkpoint with Jordan.** Deploy to the Orin, then ask Jordan to run `sudo /srv/maple/matrix/setup-orin.sh <his user>` in a terminal on the Orin (or `! ssh -t … sudo …`), and to log out and back in if needed. Verify over SSH: `docker compose version` and `docker ps` work without sudo; `systemctl is-enabled maple-matrix` is `enabled`.

### Task 3: Prove the appservice registers from config (spec item 2), under `scratch.test`

**Files:**
- Modify: whatever Task 1's template needs if the first approach fails.
- Create: `apps/matrix/check-appservice.sh`

**Interfaces:**
- Produces: `check-appservice.sh <box-dir>`: reads `.env`; calls `GET /_matrix/client/v3/account/whoami?user_id=@test-bot:<server>` with `Authorization: Bearer $MATRIX_AS_TOKEN` on `localhost:$MATRIX_PORT`; prints the user id and exits 0 when it matches.

- [ ] **Step 1:** On the Orin, deploy to `/srv/maple/matrix-scratch/`, `init-env.sh` it with `scratch.test` and `admin-scratch`, set `MATRIX_PORT=8018` and `COMPOSE_PROJECT_NAME=matrix-scratch`, render, and `docker compose up -d` by hand (no unit).
- [ ] **Step 2:** `check-appservice.sh`. Expected: prints `@test-bot:scratch.test`. Read the logs for the startup command's output.
- [ ] **Step 3: If it fails,** try in order, wiping `data/` between tries: (a) a different multi-line quoting in TOML; (b) the server's command-line startup option (check `docker compose run --rm continuwuity --help` for `--execute`); (c) `admin_execute` reading the YAML through a shell-free single line if the parser accepts one. Stop after these; if none work, item 2 **fails** and is reported, with no manual admin-room step added.
- [ ] **Step 4:** Restart twice (`docker compose restart`); `check-appservice.sh` still passes; logs show no duplicate-registration error.
- [ ] **Step 5:** Work out the account creation route here, on scratch: try the command-line startup option or a one-shot `admin_execute` for `users create-user <name> <password>` (exact syntax from `--help` / the admin help). Fallback: register the first account with the one-time registration token printed in the first-start logs (`POST /_matrix/client/v3/register` with `m.login.registration_token`), then create the rest by admin command. Record which worked.
- [ ] **Step 6: Commit** the template change (if any) and `check-appservice.sh`: `apps/matrix: verify appservice registration from config`.

### Task 4: Accounts script, and the real first start

**Files:**
- Create: `apps/matrix/create-accounts.sh`

**Interfaces:**
- Consumes: the account creation route found in Task 3 Step 5.
- Produces: `create-accounts.sh <box-dir>`: creates `MATRIX_ADMIN_USER` first, then `test-a`, `test-b`, with passwords from `.env`; skips existing accounts; confirms each by `POST /_matrix/client/v3/login` and prints only user ids.

- [ ] **Step 1:** Write `create-accounts.sh`; run it twice on scratch. Expected: three logins succeed; the second run creates nothing. Confirm the first account is server admin (`server` admin commands or the admin room membership).
- [ ] **Step 2:** Stop and remove the scratch container (keep its folder until the end of the pass).
- [ ] **Step 3: Real first start.** `init-env.sh /srv/maple/matrix <family domain> <Jordan's account name>` (values from this session, never written into the repo). Ask Jordan to run `sudo systemctl start maple-matrix` (starting a unit needs sudo even with the `docker` group). Then `check-appservice.sh /srv/maple/matrix` and `create-accounts.sh /srv/maple/matrix`. From here `/srv/maple/matrix/data/` is never wiped.
- [ ] **Step 4:** Tell Jordan where his initial password is (`/srv/maple/matrix/.env`, `MATRIX_ADMIN_PASSWORD`) and that he should change it.
- [ ] **Step 5: Commit** `apps/matrix: account creation script`.

### Task 5: The web proof (spec item 3)

**Files:**
- Create: `apps/web/app/domains/matrix/CLAUDE.md`, `apps/web/app/domains/matrix/index.ts`, `apps/web/app/domains/matrix/hooks/useMatrixRoom.ts`, `apps/web/app/domains/matrix/ui/MatrixProbePage.tsx`, `apps/web/app/routes/dev.matrix.tsx`, `apps/web/.env.example`
- Modify: `apps/web/package.json` (add `matrix-js-sdk` `^45.2.0`), `apps/web/app/domains/CLAUDE.md` (add the `matrix` row)

**Interfaces:**
- Produces: `useMatrixRoom(homeserverUrl: string)` returning `{ status: "signed-out" | "signing-in" | "ready" | "error", error?: string, userId?: string, messages: { id: string; sender: string; body: string; ts: number }[], signIn(user: string, password: string): Promise<void>, send(body: string): Promise<void>, signOut(): void }`. On sign-in it starts the client (`initialSyncLimit: 50`, no crypto), joins the room alias `#probe:<server>` or creates it (public within the server, the other test account can join), and listens to `RoomEvent.Timeline` for `m.room.message`.
- Produces: route `/dev/matrix` (not under `_layout`, no sign-in), reading `import.meta.env.VITE_MATRIX_HOMESERVER_URL`; shows a clear message when it is unset.

- [ ] **Step 1:** `npm install matrix-js-sdk@^45.2.0 --workspace=@maple/web`.
- [ ] **Step 2:** Write the hook, page, route and domain docs. Use Chakra components the chat domain already uses. The domain imports only from `~/lib` and `@maple/*`.
- [ ] **Step 3:** `npm run typecheck && npm run lint && npm run build`. Expected: all pass.
- [ ] **Step 4: Live check.** Write `apps/web/.env.local` with `VITE_MATRIX_HOMESERVER_URL=http://<Orin hostname>:8008`; `npm run dev`; in two browser contexts (Playwright, or Chrome plus a private window) sign in as `test-a` and `test-b`, send from each; each sees the other's message within two seconds; the network panel shows no CORS errors. Take one screenshot for the report (no household values visible).
- [ ] **Step 5: Commit** `web: dev-only Matrix probe page`.

### Task 6: Backup and restore (spec item 4)

**Files:**
- Create: `apps/matrix/backup.sh`, `apps/matrix/restore.sh`
- Test: `apps/matrix/test/restore.test.sh`

**Interfaces:**
- Produces: `backup.sh <box-dir>`: writes `$MATRIX_BACKUP_DEST/matrix-<UTC timestamp>.tar.gz` (mode 600) containing a consistent copy of the database, the media folder, `.env` and the rendered config; prints the path. Default `MATRIX_BACKUP_DEST=<box-dir>/backups`.
- Produces: `restore.sh <archive> <empty-dir>`: refuses if the target exists and is non-empty, or is the live `data/` of a running box; unpacks a box folder ready to `render-config.sh` and start.

- [ ] **Step 1: Write the failing test** `restore.test.sh` (local, no Docker): restore into a non-empty dir exits non-zero and changes nothing; restore of a fake archive into an empty dir produces `data/`, `.env`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Decide the consistent-copy method on scratch first.** Try the online route: `docker compose kill -s SIGUSR2 continuwuity` triggers `server backup-database`; then check whether the RocksDB backup directory can be restored with what the image ships. If it cannot within an hour of trying, use the offline route: `docker compose stop`, tar `data/`, `docker compose start`. Record the choice and the downtime in the runbook.
- [ ] **Step 4:** Write `backup.sh` and `restore.sh`. Run the test. Expected: PASS.
- [ ] **Step 5: The live proof.** With messages in `#probe` on the real server: `backup.sh /srv/maple/matrix`; `restore.sh <archive> /srv/maple/matrix-restore`; in that folder set `MATRIX_PORT=8028`, `COMPOSE_PROJECT_NAME=matrix-restore`, render, `docker compose up -d`; log in as `test-a` on port 8028 and read `/rooms/<id>/messages`: the earlier messages are there. Then `docker compose down` and remove `/srv/maple/matrix-restore`.
- [ ] **Step 6: Commit** `apps/matrix: backup and restore`.

### Task 7: Reboot, idle use, runbook (spec items 1 and 5)

**Files:**
- Create: `apps/matrix/README.md`
- Modify: `apps/web/app/domains/CLAUDE.md` already done in Task 5; root `README.md` layout table (add `apps/matrix`)

- [ ] **Step 1:** Ask Jordan to run `sudo reboot` on the Orin. After it is back: `systemctl is-active maple-matrix` is `active`, `curl -s localhost:8008/_matrix/client/versions` answers, `docker inspect` shows architecture `arm64`, and `test-a` can still log in.
- [ ] **Step 2:** After ten idle minutes: `docker stats --no-stream`, `du -sh /srv/maple/matrix/data`, `docker image ls` size. Record the numbers.
- [ ] **Step 3:** Write the runbook: what lives where, first setup, deploy, start and stop (`sudo systemctl stop maple-matrix`), accounts, backup and restore, upgrading the pinned image (new digest, deploy, restart), moving to the NVMe drive (stop, move `/srv`, start), removing everything. Placeholders only.
- [ ] **Step 4:** Remove `/srv/maple/matrix-scratch` (its container is already gone).
- [ ] **Step 5:** Run `git grep -n -i -E '<domain>|<hostname>|<login>|<admin account name>'` with the real values typed into the shell, over the branch and `git log -p main..`. Expected: no matches.
- [ ] **Step 6: Commit** `apps/matrix: runbook`, then report to Jordan and chief-of-staff and open the PR when Jordan says.
