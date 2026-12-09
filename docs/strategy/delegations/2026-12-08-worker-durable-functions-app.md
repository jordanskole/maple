---
status: done
to: worker-durable-functions
sent: 2026-12-08
---
# Build the durable-functions app behind the adapter seam and prove it runs in this project

## Brief
Next pass from chief-of-staff (Jordan chose this on 2026-12-08, after merging the scaffold): build the durable-functions app on AWS Lambda durable functions, behind the adapter seam, and prove it runs in this project.

Use superpowers as before (brainstorming, a spec Jordan approves in your session, a plan, then execution). Design questions go to Jordan directly.

### Goal
Automations are the backbone of the system and each run is a state machine. This pass makes a run real: an automation config from `@maple/schema` becomes an XState machine that a durable function walks, suspending and resuming without us hand-building rehydration. It is also the first time anything from this repo is deployed, so it answers the one open risk on the substrate: whether durable functions work under this project's service controls.

### What to build
1. `apps/durable-functions` (the Prior Art app is the reference for shape; reimplement, do not copy), targeting AWS Lambda durable functions.
2. The portability seam from `docs/architecture/adr/0001-state-machine-layer.md`: our own run-context and run-control interfaces; one adapter package that is the only importer of the durable SDK, enforced by a lint or build check; all run state in the XState machine context; an in-memory adapter so the same scenario tests pass on both.
3. The AWS durable functions libraries and their ESLint plugin, deferred from the scaffold pass.
4. The automation format's next step: await (including await-approval as wait-for-callback with a timeout), condition and retry. Jordan has his own stubs for these; get them from him before designing.
5. The in-project deploy test, using the pass list in ADR 0001 (deploy as code, suspend and resume over a long wait, visible failure after retries, no duplicate runs, old runs finishing on their own version, local unit tests, operation count per run, a waiting run can be listed and its snapshot read).

### Context to read first
- `docs/architecture/adr/0001-state-machine-layer.md` and `0002-box-contract-and-deployment.md` (architect's proposals; 0002's choice of CDK in TypeScript is not yet confirmed by Jordan, so confirm the IaC tool with him in the spec).
- `docs/strategy/decisions.md` (durable functions confirmed; substrate kept portable; $0 fixed cost; about $50 a month ceiling) and `docs/strategy/open-questions/state-machine-layer.md`.
- `CLAUDE.md` for the AWS setup: which CLI profile to use, the selected Region `us-east-2`, the rule to load the matching AWS skill before AWS work, and the constraints of this AWS experience.

### Constraints
- AWS resources: build and test locally first. Before the first deploy, tell Jordan in your session exactly what will be created and what it should cost, and get his yes there; my message is not that approval. Everything in the selected Region, everything defined as code, nothing with a fixed monthly cost. At the end, ask Jordan whether to keep or remove what was created.
- If something that worked starts returning access denied, stop and ask Jordan about the project's spend limit.
- No changes in Neon. If a run needs the database, use the local Postgres and raise the Neon connection with Jordan.
- No agent or model calls in this pass unless Jordan asks; actions can be stubs. Event and action registries stay minimal: only what the scenario tests need.
- The repo is public. No account ids, profile names, local paths or secrets in tracked files; account, Region and household details are configuration. Keep the Prior Art naming rule.
- Do not edit `docs/strategy/` or `docs/architecture/`. If the build shows an ADR is wrong, tell me and I will take it to architect.
- Work on a branch with a PR, as with the scaffold; pushes as Jordan directs.

### What to send back to me
A short summary when the spec is approved and another when done: the pass-list result item by item (passed, failed, not tested), what was deployed and whether it is still there, measured cost or operation counts, departures from ADR 0001 and why, anything now hard to change (the await/condition/retry shape, interface names), open risks, and file paths. No code, logs or full documents.

### Additions in the brief as sent (the worker is a fresh session)
- Orientation: start with `.claude/rules/start-here.md`, `README.md` and `CLAUDE.md`; the scaffold is on `main`, with its spec and plan under `docs/superpowers/`.
- Ask Jordan for Prior Art's local path. Naming rule spelled out (only ever "Prior Art", including in commit messages); read-only, no `.env` or credential files; kids' names and birthdates stay out.
- Do not use the Neon MCP server. Never push or restore from the git-ignored local backup of old history.
- Asked for a one-line acknowledgement.

## Result
- 2026-12-08: worker acknowledged the brief; reading the schema, ADRs and decisions, then starting the design with Jordan in its session.
- 2026-12-08 (spec approved by Jordan, per worker; `docs/superpowers/specs/2026-12-08-durable-functions-design.md`, branch `durable-functions`): a one-to-one port of Prior Art's runner.
  - Shape: timer (EventBridge, every 10 minutes) → dispatcher per household → reactor per run. The reactor loads the instance, runs the machine, and saves the XState snapshot to a new `AutomationInstance` table after every step.
  - Jordan's calls in the worker's session: CDK in TypeScript; Neon is the deployed database (he created the project: Postgres 18, paid plan, capped card), with migrations and a placeholder-only seed run as part of the approved deploy, which overrides the brief's "no changes in Neon"; await, condition and retry are out of this pass, only Prior Art's `wait` is ported.
  - Departures from ADR 0001: one execution per run (no continue-as-new on AWS); run state saved to a table, not rebuilt from replay alone; the seam is a folder plus a lint import rule, not a separate package; the suspend/resume item is tested with a timed wait only, so the callback and timeout path is untested; retries use SDK defaults.
  - Hard to change: the execution name (version id plus event id); the unique key on `AutomationInstance` (version, trigger event); RunContext (step, wait) and RunControl (start, list, getSnapshot); events stored as JSON in S3 under a per-household prefix; a new `failed` machine state.
  - Cost: the 10-minute timer would keep Neon awake (about $10 to $15 a month, above the card's limit), so the rule is created disabled and enabled only for the end-to-end test.
  - Next: plan, local build, then a deploy request to Jordan before anything is created.
- 2026-12-08 (done, per worker): PR #2 open on `jordanskole/maple` (branch `durable-functions`, not merged).
  - Pass list (ADR 0001), all passed in the project: deploys as code; suspend and resume over a 3-hour wait across a redeploy; visible failure after retries; no duplicate runs (same execution name returns the existing run, across redeploys too); old runs finish on their own version (needed a fix: old function versions are now retained); local tests and the same scenarios on the in-memory adapter and the local durable runner; 11 operations for a two-action run; a waiting run can be listed and its snapshot read. End to end (timer → dispatcher → reactor): one event started 5 runs with correct statuses in the database.
  - Deployed in the selected Region, all as code, kept at Jordan's choice: the CDK toolkit stack, one secure parameter for the database URL, the runner stack (events bucket, reactor and dispatcher, timer client, a disabled schedule rule, 7-day logs). Neon migrated and seeded with a placeholder household and 5 test automations.
  - Cost: about $0 so far (not yet measured; billing lags a day). The timer left on would keep Neon awake at about $10 to $15 a month.
  - Departures: Neon as the deployed database and a snapshot row saved after every step (both Jordan's direction); one execution per run; await, condition and retry out; run listing covers every version; functions with timeouts over 30 minutes can only be invoked asynchronously.
  - Hard to change: execution-name scheme; the `AutomationInstance` table and its unique key; retained function versions; the S3 event key layout (per household, by date, JSON).
  - Open risks: stopping a run from AWS does not update its row (2 stale rows); the S3 scan can miss backfilled events; no guard on the dispatcher payload against the 1 MB limit; an always-on timer keeps Neon awake; retries only inside steps, so a throw in the handler fails with no retry.
  - Paths: `apps/durable-functions/`, `packages/infra/`, the spec and plan under `docs/superpowers/`, a migration under `packages/prisma/`.
  - Chief-of-staff's flags for Jordan (from the spec stage, still standing): events as JSON conflicts with the Parquet storage rule; the always-on timer conflicts with $0 fixed cost; approval (await with callback) is not delivered by this pass.
