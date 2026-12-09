# Durable-functions app: design

- **Date:** 2026-12-08
- **Status:** approved by Jordan, 2026-12-08
- **Related:** ADR 0001 (state-machine layer), ADR 0002 (box contract and deployment), the scaffold spec `2026-12-08-repo-scaffold-design.md`

## Intent

Automations are the backbone of Maple, and each run is an XState machine. This pass makes a run real: an automation config from `@maple/schema` becomes a machine that an AWS Lambda durable function walks, through waits that last hours, and it is the first thing this repo deploys. It answers the open risk on the substrate: do durable functions work under this project's service controls?

**This pass is a 1-to-1 port of Prior Art's automation runner** (its `apps/durable-functions` activity subscriber and reactor), moved from Azure Durable Functions to AWS Lambda durable functions. Where AWS lacks an Azure feature, the closest AWS equivalent is used and the difference is written down here. Reimplemented, never copied.

## Goals

1. `apps/durable-functions` (`@maple/durable-functions`): Prior Art's three layers (a timer client, a per-household dispatcher, a per-run reactor) on Lambda durable functions.
2. Run state persisted the way Prior Art does it: the XState snapshot saved to an `AutomationInstance` row after every machine step.
3. The portability seam from ADR 0001, kept thin: our own run interfaces, the durable SDK imported in one folder only (lint-enforced), and an in-memory adapter that passes the same scenarios.
4. The durable SDK, its testing library and its ESLint plugin.
5. Infrastructure as code with AWS CDK in TypeScript.
6. The in-project deploy test (ADR 0001's pass list, as scoped below), run once Jordan approves the deploy.

## Non-goals

- **Await, condition and retry in the automation format.** Prior Art has none of them; they are left for a later pass. The only step kind beyond plain actions is Prior Art's `wait`.
- Real actions (mail, calendar, chat), agents or model calls. Actions are stubs.
- Prior Art's collector machine (disabled there too).
- UI changes. The automations screen is untouched.
- The router, queues and box contract from ADR 0002.

## Anti-goals

- A design that only works on durable functions: the reactor must not reach the SDK directly.
- Anything with a fixed monthly cost, or anything created by hand in AWS.
- Account ids, profile names, local paths, connection strings or household details in tracked files.
- Keeping Neon awake around the clock.

## Constraints

- Selected Region `us-east-2`; every Regional resource there. AWS CLI profile and account come from local, gitignored config.
- Spend: about $50 a month in total, $0 fixed. Before the first deploy Jordan approves, in this session, the exact list of resources and their expected cost. At the end Jordan chooses whether to keep or remove them.
- Database: Prisma 7 on Postgres. **Local Docker Postgres locally, Neon when deployed** (Jordan, 2026-12-08). The difference is only `DATABASE_URL`. Schema changes go through Prisma migrations; the Neon MCP tools are not used.
- The scaffold's rules hold: event types `Product.Subject.Verb`, action types lowerCamelCase, automation shape `{ trigger: { eventType }, actions: [{ order, action }] }`, ids UUID v7 from Postgres, `@maple/schema` pure TypeScript and Zod.
- `docs/strategy/` and `docs/architecture/` are not edited in this pass.

## Approaches considered

| Approach | Trade-off | Verdict |
| --- | --- | --- |
| **A. Faithful port: timer client, dispatcher, reactor** | Proves the whole path from "event recorded" to "run finished". Three functions and one schedule. | **Chosen by Jordan** |
| B. Reactor only, started by a script | Quicker, fewer resources; leaves the event-to-run path unproven. | Not chosen |
| C. Rely on replay alone and drop the snapshot table | Less code, but not how Prior Art works, and the seam then has nothing to load from. | Not chosen: Jordan asked for 1-to-1 |

IaC: **CDK in TypeScript** (Jordan, 2026-12-08), confirming ADR 0002's proposal. SAM was the alternative; it would mean hand-written YAML per function.

## How Prior Art maps to AWS

| Prior Art (Azure) | This pass (AWS) |
| --- | --- |
| Timer client, cron every 10 minutes, `since` = last schedule time | Scheduled Lambda (EventBridge rule, 10 minutes), `since` = the scheduled time minus the interval. **Rule disabled by default** (see Cost) |
| Activities read from Arrow blobs per institution | Events read from JSON objects in S3 per household (see Events) |
| FI orchestrator: dispatcher per institution | Dispatcher durable function per household |
| `callSubOrchestrator` with id `reactor-{versionId}-{activityId}`, `Task.all` on the trigger phase | A step that starts each reactor run asynchronously (`Invoke`, `InvocationType: Event`) with `DurableExecutionName` = `reactor-{versionId}-{eventId}`. The dispatcher does not wait for reactors |
| Reactor: eternal orchestrator, `continueAsNew` after each action | Reactor durable function: **one execution per run**, all phases in it. AWS has no `continueAsNew`; a run here is about 10 to 20 operations, so replay history stays small |
| Activities `load-instance`, `run-machine`, `save-snapshot` | The same three, as named steps |
| One activity per action type | One step per action, through an action handler map |
| `wait` action as `createTimer` | `wait` action as a durable wait (`context.wait`) |
| Dedup: deterministic instance id plus `@@unique([versionId, triggerActivityId])` | Dedup: deterministic execution name plus `@@unique([versionId, triggerEventId])` |
| Version pinning: definition in the replay log | The same: the version config is the reactor's input. Function code is pinned by invoking a published version through an alias |
| `context.df.currentUtcDateTime` | Time only inside steps; the wait duration is relative so no clock read is needed outside one |

**Matching and versions (from Prior Art):** the timer client loads every enabled `AutomationDefinition` with its highest `version`, groups them by household, and passes `{ householdId, definitions, since }` to one dispatcher per household. The dispatcher matches an event to a definition when `event.type === config.trigger.eventType` (exact match; Prior Art's glob patterns are not ported). Publishing a new version changes what future runs use; a started run keeps the version it was given.

Prior Art's rules carry over: the orchestrating code does no I/O outside steps; XState runs only inside the `run-machine` step, as an ephemeral actor (created, fed one event, snapshotted, stopped); the snapshot is saved after every `run-machine`; the machine is the progress tracker (`idle → action_0 → … → done`).

### Reactor walk-through

```
input: { householdId, definition: { id, name }, version: { id, config }, event }

step load-instance   → find or create AutomationInstance (versionId, triggerEventId)
step run-machine     → snapshot + { type: "trigger.received", event } → state action_0
step save-snapshot   → status running
loop while state is action_n:
  action = getActionForState(state, config)
  if action.type == "wait":  wait(action.durationMs)
  else:                      step action-{n}-{type}  (SDK default retries)
  on success: step run-machine "action.completed";  step save-snapshot
  on failure after retries: step run-machine "action.failed";  step save-snapshot (status failed);  rethrow
return { instanceId, status }
```

A resumed run replays the earlier steps from their checkpoints, so `load-instance` and the others are not re-executed. Step names include the action index so they stay stable across replays.

## Changes to `@maple/schema`

- **Machine:** gains an `action.failed` event and a `failed` final state reachable from any action state, so a run that fails is visible in its snapshot. Context gains nothing else; the snapshot is the whole run state.
- **Registries.** The shipped registries stop being empty, with only what the scenarios need:
  - event `Maple.Test.Triggered` (payload `{ note?: string }`), for test runs;
  - action `wait` (`{ durationMs: positive integer }`), Prior Art's wait, kept;
  - action `logNote` (`{ text }`), a stub that logs and returns;
  - action `failAlways` (`{ message }`), a stub that always throws, for the failure scenario.
  The two stubs and the test event are marked in their descriptions as test-only and are removed when real boxes register actions. Their permission is `create:automation@household`, as the scaffold's test fixtures use. The automations screen's pickers will now list them; that is accepted for this pass.
- An `AutomationInstanceStatus` enum (`running`, `done`, `failed`) and a stored-event schema (`{ id, type, householdId, occurredAt, payload }`), both Zod.

## Changes to `@maple/prisma`

New model, one migration:

```
AutomationInstance
  id              uuid v7
  versionId       → AutomationVersion
  householdId     → Household
  triggerEventId  string
  snapshot        Json      (XState persisted snapshot)
  status          string    (running | done | failed)
  executionName   string    (the durable execution name, for run control)
  createdAt, updatedAt
  @@unique([versionId, triggerEventId])
```

Events are not a Prisma table: the package rule says event and run history go to object storage, not Postgres.

## Events

Prior Art's poll system wrote events to blob storage and the subscriber read them. Here, a stored event is a JSON object at `events/{householdId}/{yyyy}/{mm}/{dd}/{eventId}.json` in one S3 bucket. A small script (`npm run event:put`) writes one, which stands in for a box publishing. The timer client lists objects newer than `since - 30 minutes` per household with enabled automations (Prior Art's 30-minute lookback). An event's id is a UUID v7 assigned once, when it is written; it is also the object's file name. Re-reading the same object gives the same id, so a re-read event dedups at the reactor. (Prior Art built ids from type, subject and time because it re-derived events from source tables on every poll; events here are written once, so that scheme is not needed. My call.)

**Execution names** are `reactor-{versionId}-{eventId}`, two UUIDs, letters, digits and hyphens only (about 81 characters). If the API's documented name limit is shorter, the name becomes `reactor-` plus a hex SHA-256 of `{versionId}:{eventId}`, truncated to fit; the readable ids stay on the `AutomationInstance` row. The builder checks the limit before the first test. Dispatcher runs are named `dispatch-{householdId}-{scheduled time}`.

Parquet and the router come later; this is the smallest store that is 1-to-1 with Prior Art's.

## The portability seam

In `apps/durable-functions/src/run/`:

```ts
interface RunContext {
  step<T>(name: string, fn: () => Promise<T>): Promise<T>;   // checkpointed, retried by the adapter's default policy
  wait(name: string, durationMs: number): Promise<void>;
}
interface RunControl {
  start(executionName: string, input: ReactorInput): Promise<{ started: boolean }>;  // false if the name already exists
  list(filter?: { status?: "running" | "done" | "failed" }): Promise<RunSummary[]>;
  getSnapshot(instanceId: string): Promise<{ status: string; snapshot: unknown }>;
}
```

- The reactor and dispatcher are plain functions over `RunContext` and their input. They never import the SDK.
- `src/adapters/aws-durable/` wraps them with `withDurableExecution`, and implements `RunControl` with the Lambda client (`Invoke` with `DurableExecutionName`, `ListDurableExecutionsByFunction`) plus the `AutomationInstance` table for `getSnapshot`.
- `src/adapters/in-memory/` runs the same functions in-process: steps memoised by name, waits on an injected clock, and the same `RunControl`.
- An ESLint `no-restricted-imports` rule forbids `@aws/durable-execution-sdk-js*` everywhere except `src/adapters/aws-durable/**` and test files that use the SDK's runner. ADR 0001 says "adapter package"; a folder with a lint rule gives the same guarantee with less packaging. Departure noted.

## Testing

- **Unit:** schema machine (`action.failed`, `failed` state), registries, action handlers, `getActionForState` over the new states.
- **Scenarios, written once** and run on three runners:
  1. **in-memory adapter**, on every `npm test`;
  2. **`LocalDurableTestRunner`** (`skipTime: true`) on the real handler, on every `npm test`;
  3. **`CloudDurableTestRunner`** against the deployed function, run by hand (`npm run test:cloud`), not in CI.

  The scenarios: (a) actions then done; (b) a `wait` then done; (c) `failAlways` retries then fails, snapshot status `failed`; (d) the same execution name started twice gives one run and one instance row; (e) a waiting run is listed and its snapshot read; (f) interruption mid-run (local runner pause/resume) replays without re-running finished steps.
- Database in tests: steps that touch Prisma go through a small repository interface; scenarios use an in-memory repository, and one integration test runs `load-instance`/`save-snapshot` against the local Docker Postgres.
- ESLint: the durable SDK's plugin is enabled for `apps/durable-functions`.

## Infrastructure (`packages/infra`, `@maple/infra`, CDK in TypeScript)

One stack, all in `us-east-2`:

- **Reactor** function: Node 24, ARM64, durable config on (execution timeout up to the platform limit; history retention 7 days), published version plus alias `live`.
- **Dispatcher** function: durable, same settings, alias `live`.
- **Timer client** function: plain Lambda.
- **EventBridge rule**, every 10 minutes, targeting the timer client. **Created disabled.** A context flag (`-c timer=on`) enables it.
- **S3 bucket** for events: private, encrypted, blocks public access, lifecycle expiry after 30 days.
- **SSM parameter** (SecureString, standard tier) holding the Neon `DATABASE_URL`. CDK cannot write a SecureString value, so a script (`npm run deploy:secrets`) puts it from the local gitignored env; the stack only grants read.
- **Log groups** with 1-week retention.
- IAM roles scoped to these resources (invoke the reactor alias, read the bucket, read the parameter, the durable checkpoint permissions).
- Account and Region come from the environment (`CDK_DEFAULT_ACCOUNT` from the active profile; Region pinned to `us-east-2` in local config), never from tracked files. `cdk bootstrap` runs once and is part of the approved deploy list.

**Neon** (Jordan, 2026-12-08): the project exists on Postgres 18. Its two connection strings live only in the local gitignored `.env`: `NEON_DATABASE_URL` (direct) for migrations and seeding, `NEON_DATABASE_URL_POOLED` for the functions, copied into the SSM parameter by `deploy:secrets`. As steps in the deploy Jordan approves, `prisma migrate deploy` runs against Neon from the laptop, then a seed adds only the placeholder household and the test automations. No real family data.

Prisma on Lambda uses the existing `@prisma/adapter-pg` with Neon's pooled connection string; the client is created once per container.

## Cost (to be re-checked before the deploy request)

| Item | Expected |
| --- | --- |
| Lambda requests and compute | Within the free allowance for test traffic |
| Durable operations | ~20 per run at $8 per million: effectively $0 |
| EventBridge rule | $0 (scheduled rules on the default bus are free); disabled by default |
| S3 events bucket, CDK bootstrap bucket | Cents |
| SSM standard parameter | $0 |
| CloudWatch logs | Cents at 1-week retention |
| **Neon** | Paid plan with a $10 monthly limit (Jordan, 2026-12-08). A query every 10 minutes keeps Neon awake about half the time: roughly $10–15 a month if the timer is left on, which would reach that limit. Hence off by default and on only for tests |

## Deploy test (after Jordan's yes)

| ADR 0001 item | How it is tested here |
| --- | --- |
| 1. Deploys as code and runs | `cdk deploy`; scenario (a) on the cloud runner |
| 2. Suspend and resume over a long wait | A run with `wait` of 3 hours, checked after it ends. The callback and timeout half is **not tested**: await-approval is out of scope |
| 3. Visible failure after retries | Scenario (c) on the cloud runner; failure readable through `GetDurableExecution` and the snapshot |
| 4. No duplicate runs | Scenario (d) on the cloud runner |
| 5. Old runs finish on their own version | Start a run with a 1-hour wait, deploy a changed function, confirm the run completes on the original version |
| 6. Local unit tests | The in-memory and local-runner suites |
| 7. Operation count per run | Read from `GetDurableExecutionHistory` for a typical run |
| 8. Same scenarios on two adapters | in-memory and durable (local and cloud) |
| 9. Build check on SDK imports | The lint rule, with a test fixture showing it fails |
| 10. Waiting run listed, snapshot read | Scenario (e) on the cloud runner |
| End to end | Enable the timer, put one event, watch the timer → dispatcher → reactor run finish; disable the timer |

## Left to the builder

- Package layout inside `apps/durable-functions` beyond `run/` and `adapters/`, file names, and how handlers are bundled (esbuild through CDK's `NodejsFunction` is the expected route).
- Exact SDK retry defaults for actions, as long as the failure scenario finishes in under a minute on the cloud runner.
- How `since` is computed from the EventBridge event.
- The deploy and test npm scripts' names.

## Hard to change later

- The reactor's execution name scheme `reactor-{versionId}-{eventId}` and the `AutomationInstance` uniqueness rule.
- The `RunContext` and `RunControl` names and methods.
- The stored-event shape and S3 key layout.
- The `failed` state in the machine.
