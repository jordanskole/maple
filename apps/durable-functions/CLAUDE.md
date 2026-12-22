# @maple/durable-functions

The automation runner: Prior Art's three layers (timer client → per-household dispatcher → per-run reactor), ported to AWS Lambda durable functions. Schedules come in another way: EventBridge Scheduler (or "Run now" in the app) → `starter.ts` → reactor. Design: `docs/superpowers/specs/2026-12-08-durable-functions-design.md`.

## Rules

- **The seam.** The reactor and dispatcher are plain functions over `RunContext` (`src/run/types.ts`). Only `src/adapters/aws-durable/**` (and the local-runner and cloud test folders) may import `@aws/durable-execution-sdk-js*`; ESLint enforces it.
- **Determinism.** Outside `ctx.step`, no I/O, no clock reads, no random ids. Step names must be stable across replays.
- **Test entries stay in the runner.** `src/test-entries.ts` holds the `Maple.Test.Triggered` event and the `logNote`/`failAlways` stubs. `runnerLibraries({ testEntries })` adds them for tests and for a stack deployed with `-c testEntries=on`; the shipped libraries (`@maple/library`), which drive the builder, never contain them. The reactor runs an action with its own `run`, and fails one whose result doesn't match its `output`.
- **Filling.** Before a step runs, the reactor fills its params from a scope of `trigger` (the event's data and `time`) and each earlier named step's saved result, then parses them with the action's `filledParams`, or its `params` if it has none, so a filled value meets the action's limits too. A failure to fill or parse fails that step with the placeholder named. The scope is built only from the run's input and saved results, so a replay rebuilds it.
- **Household access.** `deps.household(input)` gives an action `ctx.household` (`src/household/access.ts`). It does no I/O until an action asks, because the reactor calls it on every replay. `postMessage` posts as the automation's principal through `@maple/chat`, with a `clientId` that is a UUID v5 of the idempotency key (never change `CLIENT_ID_NAMESPACE`), so a retry posts once.
- **The post check.** Each post checks that whoever saved the run's version (`AutomationVersion.createdById`, else the definition's creator) is still a current member of the household and still holds `create:message@self`; if not, the step fails with a reason and nothing is posted. That person's access to the room is not checked again: a post is an announcement and may reach a room its author has left. The automation itself must still have joined the room. An automation with no principal yet fails the step too.
- **Reading mail.** `searchMail` and `newMail` read a mailbox of whoever saved the run's version (the same person as the post check), never the automation's or another member's. Each call refuses, in this order: a saver no longer in the household, one without `read:mail@self`, a mailbox that isn't theirs, is missing or is disconnected (all three in the same words), and a deployment with no Google client. A mailbox already marked "needs reconnecting", a missing token parameter and Google's `invalid_grant` all fail with "This mailbox needs reconnecting in Connections", and the last two mark the mailbox. A token or Google client that Parameter Store won't give (access denied, throttling: anything but not found) fails with "The mailbox's token couldn't be read." or "Gmail's settings couldn't be read.", with the store's error, which names ARNs, only as `cause`. A step's error leaves the step as its message alone (the durable SDK and the in-memory runner both keep only that), so the run log (`messageOf`) never sees the cause. They return message IDs only. No error holds an address, a search, a token or Google's reply; one may name the mailbox id. The search is checked with `isSafeSearch` first.
- **"New" mail** runs from the `createdAt` of this automation's latest `done` instance before this run, else one day back, to this run's own instance's `createdAt`, so a retried step ends at the same time (its start can only move later, if an overlapping run finishes between attempts, and that run read the rest). At most 500 IDs; `hasMore` says there were more.
- **Secrets.** On AWS the reactor reads mailbox tokens and the Google client from Parameter Store (`ssmSecretStore`, `readGoogleClient`); `./local` takes the store and client from its caller, the local API, so both read the same dev tokens.
- **The reactor's role may only put files under the chat prefix** (`s3:PutObject`, in `@maple/infra`): a post is a new file, never a reply.
- **The run log.** The reactor appends a record when a run starts, after each action and when it ends (`records/recorder.ts`), each in its own step, so a retried write never repeats an action. A write that fails for good never stops the automation: the app still shows the run as done, and the Lambda execution fails at the end with "Run log incomplete", so we notice.
- **After a wait, the reactor asks whether the automation is still on** (`InstanceStore.isEnabled`) and fails the wait step if not, so switching one off also stops its waiting runs. A run started by hand carries on, because "Run now" works while an automation is off.
- **The starter asks the database, not the schedule**, so a schedule left behind does nothing.
- **Only the reactor may import `@maple/datasets`** (through `reactor-deps.ts`): it brings DuckDB, which the other Lambdas don't have.
- **`./local` is for the local API**: the same starter and reactor in its process, with waits that finish at once.
- **XState runs only in `runMachine`** (`src/machine/run-machine.ts`), as an ephemeral actor. The snapshot is saved to `AutomationInstance` after every machine step.
- **Execution names** are limited by Lambda to 1–64 characters of `[A-Za-z0-9_-]`. Reactor runs are `reactor-` plus a SHA-256 prefix of `{definitionId}:{eventId}`, so an edit never runs an event again; dispatcher runs are `dispatch-{householdId}-{epochSeconds}`.

## Tests

- `npm test --workspace=@maple/durable-functions`: unit tests, the in-memory and local-runner scenarios, and the Prisma store against the local Docker Postgres (`npm run db:up`; skipped when `DATABASE_URL` is unset).
- The same scenarios (`test/scenarios/`) run on the in-memory adapter (`test/in-memory/`) and on the SDK's `LocalDurableTestRunner` with `skipTime` (`test/local-runner/`). The local runner does not deduplicate execution names, so scenario (d) runs only where names are deduplicated (in memory, and the deployed function).
- The durable SDK's ESLint plugin applies to `src/reactor.ts`, `src/dispatcher.ts` and `src/adapters/aws-durable/**`: the code that replays.

## Scripts (repo-root `.env`; never print its values)

| Script | What it does | Touches AWS? |
| --- | --- | --- |
| `seed:test-automations -- --target local\|neon` | Upserts the placeholder household and the test automations (fixed ids, enabled, version 1) | No |
| `deploy:secrets` | Writes `NEON_DATABASE_URL_POOLED` to the SecureString `/maple/runner/database-url` (the functions) and `NEON_DATABASE_URL` to `/maple/deploy/migrate-database-url` (migrations in the Deploy workflow); when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, also the live Google client as JSON to `/maple/google/oauth-client` (Gmail; the `GOOGLE_DEV_*` pair is never uploaded) | Yes |
| `event:put -- [--household <id>] [--note <text>]` | Puts one `Maple.Test.Triggered` event in the deployed events bucket | Yes |
| `run:start -- --automation "<test automation name>"` | Starts one reactor run on the deployed function | Yes |
| `test:cloud` | The shared scenarios plus an operation count, against the deployed `MapleRunner` stack | Yes |

The cloud suite is never part of `npm test`. It needs `AWS_PROFILE` set to the project's profile and the stack deployed.
