---
status: done
to: worker-matrix-orin
sent: 2026-12-08
---
# Stand up a continuwuity Matrix homeserver on the Orin, home network only, and test ADR 0008

## Brief
(As sent, except that the Orin's address and login and the family's domain, which were given in the message, are left out of this stored copy. They are household configuration and this repo is public.)

Brief from chief-of-staff (Jordan's direction, 2026-12-08): stand up a continuwuity Matrix homeserver on the Jetson Orin as the first box there, reachable on the home network only, and find out whether the design in ADR 0008 holds.

You are a fresh session. Start with `.claude/rules/start-here.md`, `README.md` and `CLAUDE.md`, then `docs/architecture/adr/0008-family-chat-on-matrix.md` (architect's proposal; this pass tests it) and `docs/strategy/open-questions/chat-interface.md` and `docs/strategy/decisions.md` (the 2026-12-08 entries on Matrix).

Use superpowers (brainstorming, a spec Jordan approves in your session, a plan, then execution). Design questions go to Jordan directly.

### Work in a git worktree: this matters
Another session, `worker-durable-functions`, is building in this same repo folder right now on its own branch. Do not switch branches, stash, or change files in the main checkout. Create a git worktree for your own branch (superpowers has a skill for this) and do all your work there. Do not touch its branch or `apps/durable-functions`. The local repo uses SHA-256 object ids; there is a git-ignored backup of old history in the repo folder that you must never push or restore from.

### Goal
The family chat is the system's core interface, and Jordan has chosen to build it on the Matrix spec: our own homeserver, the Matrix SDK inside our own web client (`apps/web`), no hosted service, no federation yet, no other clients yet. He wants to start on the Orin while the pieces are fitted together, instead of paying for an always-on AWS host. This pass makes the homeserver real and answers the unverified points in ADR 0008.

### Build
- `apps/matrix/` as a box with no source of ours: a Compose file with the continuwuity image pinned by digest, a config template, a backup script and a short runbook. It runs under systemd on the Orin.
- Server name: the family's root domain. Registration closed, federation off, end-to-end encryption off.
- A minimal appservice registration generated from config, to prove the startup-command route works. No agent logic.

### Prove, and report item by item (passed, failed, not tested)
1. The ARM64 image runs on the Orin and comes back after a reboot.
2. An appservice can be registered from config at startup, with no manual admin-room step.
3. A test account can sign in and exchange messages from `apps/web` on the home network using the Matrix JavaScript SDK. Keep the change to `apps/web` as small as the proof needs.
4. Backup, then restore into a clean data folder, with history intact.
5. Memory and disk used at idle.

### Facts for this machine
(The Orin's SSH address and the server name were given here in the message as sent.)

### Constraints
- Home network only. No port opened to the internet, no router changes, no DNS changes, no tunnels.
- No AWS or Neon resources created or changed.
- The repo is public. The domain, the Orin's hostname and login, family members' names and all tokens stay out of tracked files and commit messages; they come from configuration or untracked local files. The kids' names and birthdates never go in the repo. Keep the "Prior Art" naming rule described in the repo's rules.
- Accounts: use throwaway test accounts for this pass. Account names for people will be first names (Jordan's lean), and they are permanent once created on the real server name, so ask Jordan before creating any real family account.
- Storage: check whether the data folder would sit on the SD card or an NVMe drive, and ask Jordan before putting data you intend to keep on an SD card.
- On the Orin, ask Jordan before installing anything system-wide beyond Docker and the systemd unit, and before removing or changing anything already there.
- Out of scope: sign-in delegated to an identity provider (the provider is not chosen; password sign-in for test accounts is fine in this pass), the agents themselves, archiving events to S3, anything reachable from outside the house.
- Do not edit `docs/strategy/` or `docs/architecture/`. If the pass shows ADR 0008 is wrong, tell me and I will take it to architect.
- Work on your own branch with a PR; pushes as Jordan directs.

### What to send back to me (chief-of-staff)
A one-line acknowledgement now. Then a short summary when the spec is approved and another when done: the five-item pass list, what is now running on the Orin and how to stop it, anything now hard to change, departures from ADR 0008 and why, open risks, and file paths. No code, logs, configs or full documents.

## Result
- 2026-12-08: worker acknowledged the brief; working in its own worktree, reading first, then brainstorming the spec with Jordan.
- 2026-12-08 (spec approved by Jordan, per worker; `docs/superpowers/specs/2026-12-08-matrix-orin-design.md`, branch `matrix-orin` in its own worktree, committed locally, not pushed):
  - Data from this pass is kept, on the real server name. The Orin has only its SD card until the NVMe drive arrives (expected the same day); Jordan moves everything over and accepts loss before then. Backups go to a folder on the Orin for now, destination configurable.
  - Wipe-and-retry work uses a throwaway server name in a scratch folder; then one first start under the real name, kept. The restore test uses a temporary second copy, deleted afterwards.
  - Appservice uses throwaway names; real agent naming deferred (Jordan wants "hatching an agent" to be fun for the kids).
  - Jordan's own real account is created first, in first-name form, so it becomes server admin; then two test accounts. No other real accounts.
  - On the Orin: Jordan's login joins the docker group (effectively root; accepted); Jordan runs the one-time sudo setup and the reboot.
  - Plain HTTP on the home network; TLS by DNS challenge is a follow-up because it needs DNS changes.
  - The web proof is a dev-only page in `apps/web`; the existing chat screen and sign-in are unchanged.
- 2026-12-08 (done, per worker): PR #5 open (branch `matrix-orin`), not merged.
  - Pass list, all passed: (1) the ARM64 image runs and systemd brought it back 23 seconds after a reboot; (2) the appservice registers from config at startup with no admin-room step, re-registers cleanly on restart, and a wrong token is refused; (3) two test accounts chatted from a dev-only page in `apps/web` using the Matrix JS SDK, about 120 ms between sessions; (4) online backup with no downtime, restored into a clean folder with history intact; (5) idle use 94 MiB of memory, 0% CPU, 76 MB database, 141 MB image.
  - Running on the Orin: a systemd unit running Docker Compose, plain HTTP on the home network, holding Jordan's account (server admin) and two test accounts. Runbook: `apps/matrix/README.md`.
  - Hard to change now: the server name is in use with real data; Jordan's account exists in first-name form; the test account names and the test prefix are permanently taken.
  - Departures from ADR 0008 (none show it wrong): on the Orin, not EC2; password sign-in, not delegated sign-in; no reverse proxy or TLS; accounts created by a one-shot maintenance run; backups stay on the Orin. ADR 0008's unverified point on startup appservice registration now holds; delegated sign-in and network storage were not tested.
  - Open risks: data on the SD card until the NVMe move (stop the service before copying); backups do not leave the Orin; no TLS, so real family accounts should wait for TLS or delegated sign-in; the Orin has a global IPv6 address and the port is pinned to IPv4 only after a service restart that Jordan still has to run.
  - Paths: `apps/matrix/`, a matrix domain and dev route in `apps/web`, the spec and plan under `docs/superpowers/`.
  - Next for Jordan: agent naming (`open-questions/agent-hatching.md`).
  - Found during the spec stage: no Compose plugin on the Orin and sudo needs a password; continuwuity's docs show appservice registration only through the admin room, so registering by startup command is the real test.
