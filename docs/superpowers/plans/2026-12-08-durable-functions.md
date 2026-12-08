# Durable-functions app Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port Prior Art's automation runner (timer client → per-household dispatcher → per-run reactor) to AWS Lambda durable functions behind our own run interfaces, test it locally three ways, and prepare (not perform) its deploy.

**Architecture:** The reactor and dispatcher are SDK-free functions over a `RunContext`; one folder (`src/adapters/aws-durable/`) wraps them with the durable SDK, and an in-memory adapter runs them in-process. XState runs only inside the `run-machine` step; the snapshot is saved to an `AutomationInstance` row after every machine step. Events are JSON objects in S3. Infrastructure is one CDK stack.

**Tech Stack:** TypeScript 6, Node 24, npm workspaces + Turborepo, XState 5, Zod 4, Prisma 7 (`@prisma/adapter-pg`), `@aws/durable-execution-sdk-js` 3.x, `@aws/durable-execution-sdk-js-testing` 1.x, `@aws/durable-execution-sdk-js-eslint-plugin` 2.x, `@aws-sdk/client-lambda`, `@aws-sdk/client-s3`, `@aws-sdk/client-ssm`, `aws-cdk-lib` 2.x, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-08-durable-functions-design.md` (read it first; this plan argues from it).

## Global Constraints

- Selected Region `us-east-2` only. AWS profile and account come from the environment, never from tracked files.
- **No AWS resource is created by any task in this plan.** Task 10 stops and asks Jordan; deploy happens only after his explicit yes in the session.
- No account ids, profile names, local paths, connection strings, real family names or birthdates in tracked files. Prior Art is only ever "Prior Art"; read-only; never copy files from it.
- Neon: connection strings only from the repo-root `.env` (`NEON_DATABASE_URL` direct, `NEON_DATABASE_URL_POOLED` for functions). Never use the Neon MCP tools. Locally, `DATABASE_URL` is the Docker Postgres.
- Do not edit `docs/strategy/` or `docs/architecture/`. Do not stage the uncommitted files already in `docs/strategy/`.
- Event types `Product.Subject.Verb`; action types lowerCamelCase; ids UUID v7; `@maple/schema` stays pure TypeScript + Zod (no AWS, Prisma or React imports).
- Only `apps/durable-functions/src/adapters/aws-durable/**` and test files under `apps/durable-functions/test/local-runner/**` and `test/cloud/**` may import `@aws/durable-execution-sdk-js*`.
- Orchestrating code (reactor, dispatcher) does no I/O and reads no clock or randomness outside `ctx.step`.
- Execution names: `reactor-{versionId}-{eventId}`; dispatcher `dispatch-{householdId}-{scheduledTimeEpochSeconds}`.
- Everything in CDK has $0 fixed cost; the EventBridge rule is created **disabled**; log retention 1 week; S3 events expire after 30 days.

## Review Focus

1. **An event whose type matches no enabled automation** → dispatcher starts nothing and succeeds. Test in Task 6.
2. **The same event read on two timer ticks** (inside the 30-minute lookback) → one reactor run, one `AutomationInstance` row. Test in Tasks 6 and 7.
3. **An action that throws once then succeeds** → the run finishes `done`; the action ran twice, `run-machine` advanced once. Test in Task 4.
4. **A version whose config fails `validateAutomationConfig` at run time** (e.g. an action removed from the registry) → reactor marks the instance `failed` with the issues as the error, no action runs. Test in Task 4.
5. **A `wait` with `durationMs` under 1000** → waits at least 1 second (durable waits are in whole seconds), no crash. Test in Task 5.

---

## File map

```
packages/schema/src/automations/
  machine.ts              modify: action.failed event, failed final state, error in context
  registry-entries.ts     create: Maple.Test.Triggered, wait, logNote, failAlways
  events.ts, actions.ts   modify: shipped registries use registry-entries
  stored-event.ts         create: StoredEventSchema, AutomationInstanceStatus
packages/prisma/prisma/schema.prisma   modify: AutomationInstance
packages/prisma/prisma/migrations/…    create (generated)
apps/durable-functions/
  package.json, tsconfig.json, vitest.config.ts, CLAUDE.md
  src/run/types.ts                RunContext, RunControl, ReactorInput, ReactorResult, DispatcherInput
  src/run/execution-name.ts       reactorExecutionName, dispatcherExecutionName
  src/instances/store.ts          InstanceStore interface
  src/instances/memory-store.ts   in-memory InstanceStore
  src/instances/prisma-store.ts   Prisma InstanceStore
  src/machine/run-machine.ts      runMachine (the only XState use)
  src/actions/handlers.ts         ActionHandlers map: logNote, failAlways
  src/reactor.ts                  runReactor
  src/dispatcher.ts               runDispatcher, matchEvents
  src/timer-client.ts             runTimerClient
  src/events/store.ts             EventStore interface + memory impl
  src/events/s3-store.ts          S3 EventStore
  src/adapters/in-memory/run-context.ts   InMemoryRunContext, InMemoryRunner
  src/adapters/in-memory/run-control.ts   InMemoryRunControl
  src/adapters/aws-durable/run-context.ts toRunContext(DurableContext)
  src/adapters/aws-durable/run-control.ts LambdaRunControl
  src/adapters/aws-durable/handlers/{reactor,dispatcher,timer-client}.ts
  src/adapters/aws-durable/config.ts      env + SSM loading, per-container clients
  test/scenarios/harness.ts       ScenarioHarness interface
  test/scenarios/scenarios.ts     defineScenarios(harness)
  test/in-memory/scenarios.test.ts
  test/local-runner/scenarios.test.ts
  test/cloud/scenarios.cloud.test.ts
  test/fixtures.ts                test automations (fixed UUIDs), events
  scripts/put-event.ts, scripts/seed-test-automations.ts, scripts/put-secrets.ts
packages/infra/  (@maple/infra)
  package.json, tsconfig.json, cdk.json, bin/app.ts, lib/runner-stack.ts, test/runner-stack.test.ts
eslint.config.js                  modify: import restriction + durable plugin
```

---

### Task 1: Schema — failure state, shipped registry entries, stored events

**Files:**
- Modify: `packages/schema/src/automations/machine.ts`, `events.ts`, `actions.ts`, `index.ts`
- Create: `packages/schema/src/automations/registry-entries.ts`, `stored-event.ts`
- Test: `machine.test.ts`, `registry-entries.test.ts`, `stored-event.test.ts` beside them

**Interfaces:**
- Produces:
  - `AutomationMachineEvent` adds `{ type: "action.failed"; error: string }`; context becomes `{ trigger: TriggerEvent | null; error: string | null }`; state `failed` (`type: "final"`) reachable from every `action_n` on `action.failed` via action `recordError`.
  - `mapleTestTriggered` (`Maple.Test.Triggered`, payload `z.object({ note: z.string().optional() })`), `waitAction` (`wait`, `{ durationMs: z.number().int().positive() }`), `logNoteAction` (`logNote`, `{ text: z.string().min(1) }`), `failAlwaysAction` (`failAlways`, `{ message: z.string().min(1) }`), each `permission: "create:automation@household"`; descriptions of the test event and the two stubs begin with `"Test only:"`.
  - `eventRegistry` = `[mapleTestTriggered]`; `actionRegistry` = `[waitAction, logNoteAction, failAlwaysAction]`.
  - `StoredEventSchema = z.object({ id: z.uuid(), type: z.string().regex(EVENT_TYPE_PATTERN), householdId: z.uuid(), occurredAt: z.iso.datetime(), payload: z.unknown() })`, `type StoredEvent`.
  - `AutomationInstanceStatusSchema = z.enum(["running", "done", "failed"])`, `type AutomationInstanceStatus`.

- [ ] **Step 1: Write failing tests**
  - `machine.test.ts`: `"action.failed from action_0 goes to failed with the error in context"` — start actor, send `trigger.received`, send `{ type: "action.failed", error: "boom" }`; expect `snapshot.value === "failed"`, `snapshot.status === "done"`, `snapshot.context.error === "boom"`. And `"createMachineConfig lists failed after done"`: keys `["idle","action_0","action_1","done","failed"]` (update the existing keys test).
  - `registry-entries.test.ts`: `validateAutomationConfig({ trigger: { eventType: "Maple.Test.Triggered" }, actions: [{ order: 0, action: { type: "wait", durationMs: 1000 } }, { order: 1, action: { type: "logNote", text: "hi" } }] })` → `ok: true`; `{ type: "wait", durationMs: 0 }` → `ok: false`; every shipped action/event description of the stubs starts with `"Test only:"`.
  - `stored-event.test.ts`: a valid event parses; `type: "bad"` fails; non-UUID `householdId` fails.
- [ ] **Step 2:** `npm test --workspace=@maple/schema` → new tests FAIL.
- [ ] **Step 3: Implement** the interfaces above. Any existing test asserting the shipped registries are empty is updated to assert the new contents.
- [ ] **Step 4:** `npm test --workspace=@maple/schema && npm run build --workspace=@maple/schema && npm run typecheck` → all PASS (the web app's pickers compile against the non-empty registries).
- [ ] **Step 5: Commit** `git commit -m "schema: failed state, test registry entries, stored events"`

### Task 2: Prisma — AutomationInstance

**Files:**
- Modify: `packages/prisma/prisma/schema.prisma`, `packages/prisma/CLAUDE.md` (one line: instances hold live run snapshots)
- Create: migration via `npm run db:migrate -- --name automation_instance`

**Interfaces:**
- Produces model `AutomationInstance` exactly as in the spec: `id` (uuidv7), `versionId` → `AutomationVersion`, `householdId` → `Household`, `triggerEventId String`, `snapshot Json`, `status String`, `executionName String`, `createdAt @default(now())`, `updatedAt @updatedAt`, `@@unique([versionId, triggerEventId])`, `@@index([status])`. Back-relations on `AutomationVersion.instances` and `Household.automationInstances`.

- [ ] **Step 1:** `npm run db:up`, edit schema, `npm run db:migrate -- --name automation_instance` → migration created and applied.
- [ ] **Step 2:** `npm run build --workspace=@maple/prisma && npm run typecheck` → PASS.
- [ ] **Step 3: Commit** `git commit -m "prisma: AutomationInstance for run snapshots"`

### Task 3: App skeleton, run types, instance stores

**Files:**
- Create: `apps/durable-functions/{package.json,tsconfig.json,vitest.config.ts,CLAUDE.md}`, `src/run/types.ts`, `src/run/execution-name.ts`, `src/instances/{store,memory-store,prisma-store}.ts`
- Test: `src/run/execution-name.test.ts`, `src/instances/memory-store.test.ts`, `src/instances/prisma-store.int.test.ts`

**Interfaces:**
- Produces (`src/run/types.ts`):
  ```ts
  export interface RunContext {
    step<T>(name: string, fn: () => Promise<T>): Promise<T>;
    wait(name: string, durationMs: number): Promise<void>;
  }
  export type ReactorInput = {
    householdId: string;
    definition: { id: string; name: string };
    version: { id: string; version: number; config: unknown };
    event: StoredEvent;
  };
  export type ReactorResult = { instanceId: string; status: AutomationInstanceStatus };
  export type DispatcherInput = { householdId: string; definitions: ReactorInput["definition"] & { version: ReactorInput["version"] }[]; events: StoredEvent[] };
  export type RunSummary = { executionName: string; status: "running" | "done" | "failed"; startedAt: string };
  export interface RunControl {
    start(executionName: string, input: ReactorInput): Promise<{ started: boolean }>;
    list(filter?: { status?: RunSummary["status"] }): Promise<RunSummary[]>;
    getSnapshot(instanceId: string): Promise<{ status: AutomationInstanceStatus; snapshot: unknown } | null>;
  }
  ```
  (`DispatcherInput.definitions` is `Array<{ id; name; version: { id; version; config } }>`.)
- `reactorExecutionName(versionId: string, eventId: string): string`, `dispatcherExecutionName(householdId: string, scheduledAt: Date): string`.
- `InstanceStore`:
  ```ts
  loadOrCreate(args: { versionId; householdId; triggerEventId; executionName }): Promise<{ id: string; snapshot: unknown | null; status: AutomationInstanceStatus }>;
  save(id: string, snapshot: unknown, status: AutomationInstanceStatus): Promise<void>;
  get(id: string): Promise<{ status; snapshot } | null>;
  list(status?: AutomationInstanceStatus): Promise<Array<{ id; executionName; status; createdAt: Date }>>;
  ```
  `createMemoryInstanceStore(): InstanceStore`, `createPrismaInstanceStore(prisma: PrismaClient): InstanceStore`. `loadOrCreate` returns the existing row on the unique key (snapshot `null` when stored `{}`).

- [ ] **Step 1: Write failing tests**
  - `execution-name.test.ts`: `reactorExecutionName(v, e)` equals `` `reactor-${v}-${e}` `` for two UUIDs and matches `/^[A-Za-z0-9-]+$/`; `dispatcherExecutionName(h, new Date("2026-12-08T10:00:00Z"))` equals `` `dispatch-${h}-1796724000` ``.
  - `memory-store.test.ts`: `loadOrCreate` twice with the same key returns the same id; `save` then `get` returns the saved snapshot/status; `list("running")` filters.
  - `prisma-store.int.test.ts` (runs against `DATABASE_URL`; skipped with `describe.skipIf(!process.env.DATABASE_URL)`): same three assertions on the Docker Postgres, inserting a definition+version for the placeholder household first and deleting them after.
- [ ] **Step 2:** `npm test --workspace=@maple/durable-functions` → FAIL.
- [ ] **Step 3: Implement.** Before finalising `reactorExecutionName`, look up the `DurableExecutionName` length/character limit in the Lambda `Invoke` API reference. If the limit is under 81 characters, return `` `reactor-${sha256hex(`${versionId}:${eventId}`).slice(0, limit - 8)}` `` instead and change the test accordingly; record the limit in `apps/durable-functions/CLAUDE.md`.
- [ ] **Step 4:** `npm run db:up && npm test --workspace=@maple/durable-functions` → PASS (including the integration test).
- [ ] **Step 5: Commit** `git commit -m "durable-functions: run types, execution names, instance stores"`

### Task 4: Reactor, run-machine, action handlers, in-memory adapter

**Files:**
- Create: `src/machine/run-machine.ts`, `src/actions/handlers.ts`, `src/reactor.ts`, `src/adapters/in-memory/run-context.ts`, `src/adapters/in-memory/run-control.ts`, `test/fixtures.ts`, `test/scenarios/harness.ts`, `test/scenarios/scenarios.ts`, `test/in-memory/scenarios.test.ts`
- Test: `src/machine/run-machine.test.ts`, `src/reactor.test.ts`

**Interfaces:**
- Consumes: Task 1 machine/registries, Task 3 types and stores.
- Produces:
  - `runMachine(args: { config: AutomationConfig; snapshot: unknown | null; event: AutomationMachineEvent }): { snapshot: unknown; stateName: string; status: AutomationInstanceStatus }` — ephemeral actor; status `failed` when `stateName === "failed"`, `done` when snapshot status is `done`, else `running`.
  - `type ActionHandlers = Record<string, (params: Record<string, unknown>, ctx: { event: StoredEvent }) => Promise<unknown>>`; `defaultActionHandlers`: `logNote` logs `[logNote] {text}` and returns `{ logged: true }`; `failAlways` throws `new Error(params.message)`.
  - `runReactor(ctx: RunContext, input: ReactorInput, deps: { instances: InstanceStore; actions: ActionHandlers; executionName: string }): Promise<ReactorResult>` — the spec's walk-through. Step names: `load-instance`, `validate-config`, `run-machine-trigger`, `save-snapshot-trigger`, `action-{n}-{type}` (or wait name `wait-{n}`), `run-machine-{n}`, `save-snapshot-{n}`. On action failure: `run-machine-{n}` with `action.failed`, `save-snapshot-{n}` with `failed`, then throw `new Error(\`Action ${n} (${type}) failed: ${message}\`)`. Invalid config: `save-snapshot-invalid` with status `failed` and return `{ status: "failed" }` without throwing.
  - `class InMemoryRunner` (`run-context.ts`): `constructor(opts?: { maxAttempts?: number /* default 3 */ })`; `run<T>(name: string, fn: (ctx: RunContext) => Promise<T>, opts?: { interruptAfterOps?: number }): Promise<{ status: "SUCCEEDED" | "FAILED"; result?: T; error?: string; ops: string[] }>`; `resume(name)` replays with the recorded log. Steps memoise results by position+name; a mismatch in name at a position throws `Error("non-deterministic replay")`. `wait` records the op and advances a fake clock; `waits` exposes recorded durations.
  - `InMemoryRunControl` implements `RunControl` over an `InMemoryRunner`, `InstanceStore` and a reactor factory; `start` returns `{ started: false }` for a known name.
  - `ScenarioHarness` (`test/scenarios/harness.ts`):
    ```ts
    export interface ScenarioHarness {
      name: string;
      startReactor(input: ReactorInput): Promise<{ executionName: string; status: "SUCCEEDED" | "FAILED"; error?: string; instanceId?: string }>;
      startTwice(input: ReactorInput): Promise<{ firstStarted: boolean; secondStarted: boolean; instanceCount: number }>;
      listRunning(): Promise<string[]>;            // execution names
      getSnapshot(instanceId: string): Promise<{ status: string; snapshot: any } | null>;
      startWaitingAndList?(input: ReactorInput): Promise<{ listed: boolean; status: string }>;
      interruptAndResume?(input: ReactorInput): Promise<{ status: string; logNoteCalls: number }>;
    }
    ```
  - `test/fixtures.ts`: `TEST_HOUSEHOLD_ID = PLACEHOLDER_HOUSEHOLD.id`; fixed-UUID test automations `NOTES` (logNote ×2), `WAIT_SHORT` (wait 2000 ms then logNote), `FAIL` (logNote then failAlways), `WAIT_1H` (wait 3_600_000), `WAIT_3H` (wait 10_800_000); `makeEvent(overrides?)` returns a `StoredEvent` with a fresh UUID v7 (use `uuid` v11 `v7()`), type `Maple.Test.Triggered`; `reactorInputFor(automation, event)`.
  - `defineScenarios(harness: ScenarioHarness)` registers Vitest tests:
    (a) `NOTES` → SUCCEEDED, snapshot status `done`, `value === "done"`;
    (b) `WAIT_SHORT` → SUCCEEDED, `done`;
    (c) `FAIL` → FAILED, error contains `"Action 1 (failAlways) failed"`, snapshot status `failed`, `context.error` contains the message;
    (d) `startTwice(NOTES)` → `firstStarted` true, `secondStarted` false, `instanceCount` 1;
    (e) if `startWaitingAndList`: `WAIT_1H` → `listed` true, `status === "running"`;
    (f) if `interruptAndResume`: `NOTES` → `status === "done"`, `logNoteCalls === 2`.

- [ ] **Step 1: Write failing tests**
  - `run-machine.test.ts`: trigger then two `action.completed` on a 2-action config → `stateName` `done`, status `done`; `action.failed` → status `failed`; snapshot round-trips through `JSON.parse(JSON.stringify())`.
  - `reactor.test.ts` (with `InMemoryRunner`): Review Focus 3 — a handler that throws on first call then succeeds → run SUCCEEDED, handler called twice, `ops` contains `run-machine-0` once. Review Focus 4 — version config `{ actions: [{ order: 0, action: { type: "nope" } }] }` → result status `failed`, no handler called, stored instance status `failed`.
  - `test/in-memory/scenarios.test.ts`: `defineScenarios(inMemoryHarness)` with all optional methods.
- [ ] **Step 2:** `npm test --workspace=@maple/durable-functions` → FAIL.
- [ ] **Step 3: Implement** the interfaces.
- [ ] **Step 4:** tests → PASS.
- [ ] **Step 5: Commit** `git commit -m "durable-functions: reactor, run-machine, in-memory adapter, shared scenarios"`

### Task 5: AWS durable adapter, local runner scenarios, lint rules

**Files:**
- Create: `src/adapters/aws-durable/run-context.ts`, `src/adapters/aws-durable/config.ts`, `src/adapters/aws-durable/handlers/reactor.ts`, `test/local-runner/scenarios.test.ts`, `test/lint/forbidden-import.fixture.ts`, `test/lint/import-rule.test.ts`
- Modify: `eslint.config.js`, root and app `package.json` (deps)

**Interfaces:**
- Produces:
  - `toRunContext(ctx: DurableContext, opts?: { retryStrategy?: StepConfig["retryStrategy"] }): RunContext` — `step` → `ctx.step(name, fn, { retryStrategy })` with default `createRetryStrategy({ maxAttempts: 3, initialDelay: { seconds: 2 }, maxDelay: { seconds: 10 }, backoffRate: 2 })`; `wait(name, ms)` → `ctx.wait(name, { seconds: Math.max(1, Math.ceil(ms / 1000)) })`.
  - `createReactorHandler(deps: () => Promise<{ instances: InstanceStore; actions: ActionHandlers }>)` returning `withDurableExecution(async (input: ReactorInput, ctx) => runReactor(toRunContext(ctx), input, { ...await deps(), executionName: reactorExecutionName(input.version.id, input.event.id) }))`; `export const handler = createReactorHandler(loadReactorDeps)`.
  - `loadReactorDeps()` in `config.ts`: once per container, reads `DATABASE_URL` from SSM parameter named by env `DATABASE_URL_PARAMETER` (with decryption) unless `DATABASE_URL` is set, and builds `createPrismaInstanceStore(createPrismaClient(url))`.

- [ ] **Step 1: Write failing tests**
  - `test/local-runner/scenarios.test.ts`: `LocalDurableTestRunner.setupTestEnvironment({ skipTime: true })`; harness built from `createReactorHandler(async () => ({ instances: memStore, actions: defaultActionHandlers }))`; `startTwice` uses a name→run map plus the store (the local runner has no name dedup; the test documents that dedup is proven on the cloud runner and by the unique key); `startWaitingAndList` omitted; `interruptAndResume` uses `runner.pauseExecution()`/`resumeExecution()` (experimental; if it throws "not supported", mark the scenario `it.skip` with a comment). Call `defineScenarios`.
  - Review Focus 5 in the same file: a version with `wait` `durationMs: 500` → SUCCEEDED and `runner.getOperation("wait-0")` exists.
  - `import-rule.test.ts`: runs ESLint's Node API on `forbidden-import.fixture.ts` (which imports `@aws/durable-execution-sdk-js` from outside the adapter) and expects one `no-restricted-imports` error.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** In `eslint.config.js`: for `apps/durable-functions/**/*.ts`, `no-restricted-imports` with `patterns: [{ group: ["@aws/durable-execution-sdk-js*"], message: "Only src/adapters/aws-durable may import the durable SDK (ADR 0001 seam)." }]`; an override turning it off for `src/adapters/aws-durable/**`, `test/local-runner/**`, `test/cloud/**`; the durable plugin's recommended config for `apps/durable-functions/src/**`. Exclude `test/lint/*.fixture.ts` from the normal lint run.
- [ ] **Step 4:** `npm test --workspace=@maple/durable-functions && npm run lint` → PASS.
- [ ] **Step 5: Commit** `git commit -m "durable-functions: AWS durable adapter, local-runner scenarios, SDK import rule"`

### Task 6: Events, dispatcher, timer client

**Files:**
- Create: `src/events/store.ts`, `src/events/s3-store.ts`, `src/dispatcher.ts`, `src/timer-client.ts`, `src/adapters/aws-durable/handlers/dispatcher.ts`, `src/adapters/aws-durable/handlers/timer-client.ts`
- Test: `src/dispatcher.test.ts`, `src/timer-client.test.ts`, `src/events/s3-store.test.ts`

**Interfaces:**
- Produces:
  - `EventStore { put(event: StoredEvent): Promise<void>; listSince(householdId: string, since: Date): Promise<StoredEvent[]> }`; `createMemoryEventStore()`; `createS3EventStore(s3: S3Client, bucket: string)` with key `events/{householdId}/{yyyy}/{mm}/{dd}/{eventId}.json` (UTC from `occurredAt`); `listSince` lists the date prefixes from `since` to now, filters by `LastModified >= since` and parses with `StoredEventSchema` (invalid objects are logged and skipped).
  - `matchEvents(definitions: DispatcherInput["definitions"], events: StoredEvent[]): ReactorInput[]` — exact `event.type === config.trigger.eventType`; pure.
  - `runDispatcher(ctx: RunContext, input: DispatcherInput, deps: { control: Pick<RunControl, "start"> }): Promise<{ started: number; skipped: number }>` — one `ctx.step("start-{executionName}", …)` per match.
  - `runTimerClient(args: { scheduledAt: Date; intervalMinutes: number /* 10 */ }, deps: { loadDefinitions(): Promise<Array<{ householdId } & DispatcherInput["definitions"][number]>>; events: EventStore; startDispatcher(name: string, input: DispatcherInput): Promise<void> }): Promise<{ households: number }>` — `since = scheduledAt − interval − 30 min` (Prior Art's lookback); loads enabled definitions with their highest version; groups by household; skips households with no events.
  - Handlers: dispatcher wraps `runDispatcher` with `LambdaRunControl` (Task 7); timer client is a plain handler reading `event.time` from the EventBridge event.

- [ ] **Step 1: Write failing tests**
  - `dispatcher.test.ts` (in-memory runner): two definitions, one matching event → `started 1`; Review Focus 1: event type `Maple.Test.Other` style mismatch → `started 0`, run SUCCEEDED; Review Focus 2: same event dispatched twice through `InMemoryRunControl` → second `skipped 1`, one instance.
  - `timer-client.test.ts`: `scheduledAt 10:00`, interval 10 → `listSince` called with `09:20`; two households, one with events → `startDispatcher` called once with name `dispatcherExecutionName(h, scheduledAt)`.
  - `s3-store.test.ts` with `aws-sdk-client-mock`: `put` writes the expected key and JSON; `listSince` skips an object that fails the schema.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `git commit -m "durable-functions: event store, dispatcher, timer client"`

### Task 7: LambdaRunControl

**Files:**
- Create: `src/adapters/aws-durable/run-control.ts`
- Test: `src/adapters/aws-durable/run-control.test.ts`

**Interfaces:**
- Produces `class LambdaRunControl implements RunControl` — `constructor(opts: { lambda: LambdaClient; reactorFunction: string /* alias ARN */; instances: InstanceStore })`.
  - `start`: `InvokeCommand({ FunctionName: reactorFunction, InvocationType: "Event", DurableExecutionName: name, Payload: JSON })`; returns `{ started: false }` when Lambda reports the name already exists (identify the exact error name from the SDK's exception classes and match on it), rethrows anything else.
  - `list`: `ListDurableExecutionsByFunctionCommand` with `Statuses` mapped (`running`→`RUNNING`, `done`→`SUCCEEDED`, `failed`→`FAILED`), paginated.
  - `getSnapshot`: `instances.get(id)`.

- [ ] **Step 1: Write failing tests** with `aws-sdk-client-mock`: `start` sends `DurableExecutionName` and `InvocationType: "Event"`; duplicate-name error → `{ started: false }`; other error rethrown; `list({ status: "running" })` sends `Statuses: ["RUNNING"]` and follows `NextMarker`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `git commit -m "durable-functions: Lambda run control"`

### Task 8: CDK stack (`@maple/infra`)

**Files:**
- Create: `packages/infra/{package.json,tsconfig.json,cdk.json,bin/app.ts,lib/runner-stack.ts,test/runner-stack.test.ts,CLAUDE.md}`; add `cdk.out/` to `.gitignore`.

**Interfaces:**
- Produces `RunnerStack` with props `{ timerEnabled: boolean }` (from context `timer`, default off). Resources per the spec: `NodejsFunction`s (Node 24, ARM64, 512 MB, esbuild bundling of the three handlers) — Reactor and Dispatcher with `durableConfig` (execution timeout 1 year or the documented maximum, retention 7 days), each with `currentVersion` and alias `live`; TimerClient plain; `events.Rule` (`rate(10 minutes)`, `enabled: timerEnabled`); S3 bucket (block public access, S3-managed encryption, enforce SSL, 30-day expiry, `RemovalPolicy.DESTROY` + `autoDeleteObjects: false`); log groups 1 week; env vars `DATABASE_URL_PARAMETER=/maple/runner/database-url`, `EVENTS_BUCKET`, `REACTOR_FUNCTION`, `DISPATCHER_FUNCTION`; grants: SSM `GetParameter` on that parameter + `kms:Decrypt` via the SSM-managed key, bucket read, `lambda:InvokeFunction` on the reactor/dispatcher aliases, `lambda:ListDurableExecutionsByFunction`, and the durable checkpoint permissions per the Lambda durable security docs. `bin/app.ts` sets `env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-2" }`.

- [ ] **Step 1: Write failing tests** (`aws-cdk-lib/assertions`): two functions have a durable config; the rule has `State: "DISABLED"` by default and `ENABLED` with `timerEnabled: true`; every `AWS::Logs::LogGroup` has `RetentionInDays: 7`; the bucket has a 30-day expiration rule and public access blocked; the synthesized template contains no 12-digit account id literal.
- [ ] **Step 2–4:** FAIL → implement → PASS; also `npx cdk synth --profile <local profile>` succeeds (synth creates nothing).
- [ ] **Step 5: Commit** `git commit -m "infra: CDK stack for the durable runner"`

### Task 9: Scripts, cloud scenarios, docs

**Files:**
- Create: `apps/durable-functions/scripts/{put-event,seed-test-automations,put-secrets}.ts`, `test/cloud/scenarios.cloud.test.ts`, `test/cloud/vitest.cloud.config.ts`
- Modify: `apps/durable-functions/package.json` scripts, `apps/durable-functions/CLAUDE.md`, root `README.md` (layout row), `.claude/rules/start-here.md` (layout block)

**Interfaces:**
- Scripts (each reads the repo-root `.env`; none prints secrets):
  - `seed:test-automations` — target DB from `--target local|neon` (`DATABASE_URL` or `NEON_DATABASE_URL`); upserts the placeholder household (existing seed) and the Task 4 fixture automations as enabled definitions with version 1, by fixed id.
  - `event:put -- --household <id> --note <text>` — writes a `StoredEvent` to the bucket from stack output `EventsBucketName`.
  - `deploy:secrets` — `PutParameter` `/maple/runner/database-url`, `Type: SecureString`, `Overwrite: true`, value `NEON_DATABASE_URL_POOLED`.
  - `test:cloud` — runs `test/cloud` only; `CloudDurableTestRunner({ functionName: "<reactor name>:live", config: { invocationType: InvocationType.Event } })`; harness `startTwice` uses `LambdaRunControl`; `startWaitingAndList` uses `WAIT_1H` and `LambdaRunControl.list`, then stops that execution with `StopDurableExecutionCommand` in cleanup; reads the Neon instance rows via `createPrismaInstanceStore`. Also prints the operation count for scenario (a) from `GetDurableExecutionHistory`.
- `CLAUDE.md` for the app: layers, the seam rule, step-naming rule, how to run each test suite, the execution-name limit found in Task 3.

- [ ] **Step 1:** write the cloud test file and confirm `npm run test:cloud` is **excluded** from `npm test` (run `npm test` → the cloud file is not collected).
- [ ] **Step 2:** `npm run seed:test-automations -- --target local` twice → idempotent (second run reports 0 created).
- [ ] **Step 3:** `npm run build && npm run typecheck && npm run lint && npm test` at the root → PASS.
- [ ] **Step 4: Commit** `git commit -m "durable-functions: scripts, cloud scenarios, docs"`

### Task 10: Deploy request, then the in-project deploy test (gated)

- [ ] **Step 1: Stop and ask Jordan.** Send, in this session, the exact resource list from `cdk synth` (plus `cdk bootstrap`'s resources, the SSM parameter, the Neon migration and seed), each item's expected monthly cost, and the run order below. Check `aws freetier get-account-plan-state` first. Do nothing further without his explicit yes.
- [ ] **Step 2 (after yes):** `cdk bootstrap` (us-east-2) → `npm run deploy:secrets` → `prisma migrate deploy` against `NEON_DATABASE_URL` → `seed:test-automations -- --target neon` → `cdk deploy`.
- [ ] **Step 3:** `npm run test:cloud` → items 1, 3, 4, 7, 10 recorded.
- [ ] **Step 4:** start `WAIT_3H` (item 2) and `WAIT_1H`; change the logNote text prefix, `cdk deploy` again, confirm the `WAIT_1H` run finishes on the original version (execution ARN qualifier) (item 5).
- [ ] **Step 5:** `cdk deploy -c timer=on`, `event:put`, confirm timer → dispatcher → reactor reaches `done` in Neon, then `cdk deploy` (timer off).
- [ ] **Step 6:** If anything that worked starts returning AccessDenied, stop and ask Jordan about the spend limit.
- [ ] **Step 7:** Record results (pass/fail/not tested per item, op count) in the PR description; ask Jordan whether to keep or remove the stack; report to chief-of-staff.
