# Matrix homeserver on the Orin: first pass

- **Date:** 2026-12-08
- **Status:** draft, awaiting Jordan's approval
- **Tests:** ADR 0008, "Family chat on the Matrix spec" (proposed 2026-12-08; not yet on `main` when this was written), on the Orin instead of EC2
- **Branch:** `matrix-orin`

## Why

The family chat is the system's core interface, built on the Matrix spec: our own homeserver, the Matrix JavaScript SDK inside `apps/web`, no hosted service, no federation yet. ADR 0008 proposes continuwuity and lists points it could not verify. Jordan chose to stand the homeserver up on the Orin first, at no fixed cost, while the pieces are fitted together. This pass makes the homeserver real and answers ADR 0008's unverified points with evidence.

## Goals

Report each as passed, failed or not tested:

1. The ARM64 continuwuity image runs on the Orin and comes back by itself after a reboot.
2. An appservice is registered from config at startup, with no step typed into the admin room.
3. Two test accounts sign in and exchange messages live from `apps/web`, on the home network, through the Matrix JavaScript SDK.
4. A backup restores into a clean data folder with history intact.
5. Memory and disk used at idle are measured.

## Non-goals

- Sign-in through an identity provider (none is chosen). Password sign-in for test accounts only.
- Agents, appservice logic, typed events for the runner, archiving to S3.
- Wiring the real chat screen to Matrix.
- TLS. Let's Encrypt through the domain's DNS needs DNS changes, which this pass rules out. Named follow-up.
- Anything reachable from outside the house. No open ports on the router, no DNS changes, no tunnels.
- Any AWS or Neon resource.

## Anti-goals (would make this a failure even if it works)

- The family domain, the Orin's hostname or login, tokens or passwords in any tracked file or commit message.
- A manual admin-room step quietly added to make item 2 pass.
- A real family account created on the real server name without Jordan's yes.
- Disturbing the other session's work (main checkout, `durable-functions` branch, `apps/durable-functions`).

## Constraints and decisions so far

| Topic | Decision | By |
| --- | --- | --- |
| Server name | The family's real root domain, from configuration only. Permanent once accounts exist. | Jordan (decisions.md) |
| Registration, federation, encryption | All off | Brief |
| Data from this pass | **Kept.** Carries over to the NVMe drive and later hosts. | Jordan |
| Storage | The Orin has only the SD card today. The NVMe drive arrives today; Jordan will move everything from the SD card to it. Loss before then is acceptable. | Jordan |
| Backups | To a folder on the Orin for now; the destination is configuration, so moving it later is one value. | Jordan |
| Docker access | The one-time setup script adds Jordan's account to the `docker` group (effectively root on the Orin; accepted on a vanilla JetPack install). | Jordan |
| Test accounts | Obvious test names (e.g. `test-a`, `test-b`), never a first name; deactivated once real accounts exist. A deactivated name can never be reused. | Agreed in conversation |
| Transport | Plain HTTP on the home network. Test-account passwords cross the Wi-Fi in the clear; acceptable for throwaway accounts only. | Agreed in conversation |
| When the kept data starts | Getting the startup registration right, and any wipe-and-retry, happens under a **throwaway server name** in a separate scratch folder on the Orin. Then one first start under the real name; that data folder is kept from then on and never wiped. The restore test's second copy runs under the real name (a backup restores only under its own name), in its own folder on another port, and is deleted afterwards. | Jordan |
| Appservice names | **Throwaway:** id, sender account and reserved prefix are obvious test names (e.g. `test-bot`, prefix `_test_`). They stay in the kept database as dead entries. Real agent naming is a later, separate decision ("hatching an agent", which Jordan wants to be fun for the kids). | Jordan |
| First account and server admin | Jordan's real account (first-name form; the name comes from the Orin's `.env`, not the repo) is created first on the real server name, before any test account, so it becomes the server admin. Its initial password is generated into the Orin's `.env` and Jordan changes it after. Test accounts come after it. | Jordan |
| Who does what on the Orin | Jordan runs the `sudo` setup script and the reboot. After setup the builder deploys, runs Docker and reads logs over SSH, generates passwords into the Orin's `.env` and reads them from there to run items 3 and 4 itself. | Builder's call, from Jordan's answers |

### What the Orin looks like today (checked 2026-12-08, read only)

- JetPack 7 (L4T R39.2), Ubuntu 24.04, aarch64, 7.3 GB RAM, no swap.
- One 233 GB SD card, 5 % used. No NVMe yet.
- Docker 29.1 (Ubuntu's package) is installed and running, with the NVIDIA runtime configured. **The Compose plugin is not installed** (`docker-compose-v2` is available from Ubuntu).
- `sudo` needs Jordan's password. Jordan's account is not in the `docker` group.
- On Wi-Fi with a DHCP address. Only SSH is listening.

## Approaches

### Registering the appservice

| Approach | Trade-off | Chosen |
| --- | --- | --- |
| **The startup admin-command list (`admin_execute`) carries `appservices register` with the registration YAML, rendered from `.env`** | Exactly what ADR 0008 proposes. Unknown whether the startup list accepts a multi-line command with a code block; this pass is the test. | **Yes** |
| The same command passed with the server's `--execute` command-line option | Same command, different entry point. A fallback if the config list rejects multi-line text. | Fallback |
| A one-time bootstrap that sends the command to the admin room | Works for certain, but it is the manual step item 2 is meant to rule out. | No. If both routes above fail, item 2 is reported as failed. |

### The web proof

| Approach | Trade-off | Chosen |
| --- | --- | --- |
| **A small dev-only page in `apps/web` using the Matrix JavaScript SDK** | Smallest change that proves the client side. Leaves the chat screen and sign-in untouched. | **Yes** (Jordan: identity and single sign-on are out of scope) |
| Wire the existing chat screen to Matrix | More useful, but pulls in identity and is much larger than the proof needs. | No |

### Running on the Orin

| Approach | Trade-off | Chosen |
| --- | --- | --- |
| **Docker Compose under a systemd unit, files under `/srv/maple/matrix/`, deployed by copying `apps/matrix/` over SSH** | The box pattern ADR 0002 names for the Orin. Systemd brings it back after a reboot. | **Yes** |
| Plain `docker run` with a restart policy | No Compose dependency, but not the shared box pattern and harder to restore from. | No |
| Systems Manager-driven deploy (ADR 0002's end state) | Needs AWS resources, which this pass rules out. | Later |

## Design

### `apps/matrix/` (tracked, no household values)

A box with no source code of ours:

- `compose.yaml`: one service, the continuwuity image **pinned by digest** (the digest of an image index that includes `linux/arm64`). Publishes the client port on the home network. Mounts the data folder, the backup folder and the rendered config. `restart: unless-stopped`.
- `continuwuity.toml`: the config template. Registration, federation and encryption off; listen address for a container; database path; online backup path and retention; nothing household-specific. Household values come from environment variables (continuwuity reads every key as `CONTINUWUITY_<KEY>`, e.g. `CONTINUWUITY_SERVER_NAME`).
- `.env.example`: every variable with a placeholder (`example.org`, `changeme`). The real `.env` lives only on the Orin and is git-ignored.
- Appservice registration: a minimal registration (id, URL, the two tokens, a reserved account-name prefix, a sender account) **generated from `.env` values at start** and fed to the startup admin command. No agent logic; the URL may point at nothing.
- `maple-matrix.service`: the systemd unit. Starts Compose after Docker and the network are up; stops it cleanly.
- `setup-orin.sh`: run once by Jordan with `sudo`. Installs `docker-compose-v2`, creates `/srv/maple/matrix/` owned by Jordan, adds Jordan to the `docker` group, installs and enables the unit. Changes nothing else.
- `backup.sh`: makes an online backup (or, if online backup cannot be triggered from a script, stops the container, copies, starts it), then writes one dated archive of the database backup, the media folder and the rendered config to a destination taken from `.env`. Prints what it wrote.
- `restore.sh`: unpacks an archive into an empty data folder given as an argument. Refuses a non-empty folder.
- `README.md`: the runbook. Setup, deploy, start and stop, creating test accounts, backup, restore, upgrading the pinned image, what lives where, and how to remove everything.

### On the Orin

```
/srv/maple/matrix/
  compose.yaml, continuwuity.toml, scripts   copied from apps/matrix/
  .env                                       household values and tokens, mode 600
  data/                                      the database and media
  backups/                                   dated archives
```

The data folder is under `/srv`, so Jordan's move of everything to the NVMe drive carries it without a path change.

### The web proof in `apps/web`

- A new route, `/dev/matrix`, outside the signed-in layout.
- A small `matrix` domain (`app/domains/matrix/`, with its own `CLAUDE.md` and `index.ts`) holding a hook around the Matrix JavaScript SDK and one page component: sign in with account and password, join or create one test room, show the room's messages as they arrive, send a message.
- The homeserver address comes from a Vite variable (`VITE_MATRIX_HOMESERVER_URL`) in the git-ignored `apps/web/.env.local`. The page never needs the server name.
- No end-to-end encryption setup in the SDK. No change to the existing chat screen, sign-in or schema.

### How each item is proven

1. **Runs and survives a reboot:** the container's image architecture is `arm64`; Jordan reboots the Orin; afterwards the unit is active and the versions endpoint answers without anyone touching it.
2. **Appservice from config:** after a cold start with an empty database, `appservices list` (read through logs or the server's command-line option, not typed in the room) shows the registration, and the appservice token authenticates as its sender account on the whoami endpoint. Restarting again does not duplicate or break it.
3. **Messages from the web:** two browser windows on the Mac, signed in as `test-a` and `test-b`, exchange messages in one room and each sees the other's within a second or two.
4. **Backup and restore:** with messages in the room, run the backup; restore the archive into a new empty folder; start a second container from it on another port under the same server name; sign in as a test account through the SDK (or the client API) and read the earlier messages. Then remove the second container and its folder.
5. **Idle resources:** container memory from `docker stats` after ten idle minutes, and disk used by the data folder and image.

### Accounts

Created by admin command through the same startup or command-line route, with generated passwords that live only in the Orin's `.env`. Order: Jordan's account first (the server admin), then `test-a` and `test-b`. Test names are obvious test names, never first names. No other real account is created in this pass.

## Left to the builder

- The exact admin command names (`appservices register`, `users create-user`, the online-backup command) from continuwuity's command reference, and how to pass a multi-line command at startup.
- How the config is rendered from template plus `.env` (environment variables directly, a rendered file, or both), as long as no household value is tracked.
- Whether the image's published registry and digest include `arm64`, and which registry to pin.
- Whether a folder without `package.json` under `apps/` disturbs npm workspaces or Turborepo; add a minimal `package.json` only if it does.
- The Matrix JavaScript SDK version and its import shape in Vite.

## Reporting

At the end, report to Jordan and to chief-of-staff: the five items (passed, failed, not tested, with the evidence in a line each), what runs on the Orin and how to stop it, what is now hard to change, departures from ADR 0008 and why, open risks, and file paths. ADR 0008 itself is not edited here; if the pass shows it is wrong, chief-of-staff takes that to architect.
