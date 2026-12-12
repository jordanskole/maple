# Automation Library, Schedules, Weather and Run Log Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A parent builds "every morning at 8:00, get the forecast for Chicago" in the app, and reads each run's result in its log.

**Architecture:** Triggers and actions come from libraries (data plus functions) in `@maple/library`. EventBridge Scheduler calls a small starter Lambda, which starts the existing durable reactor. The reactor writes each step of a run as a CloudEvent in a Parquet dataset on S3, which a separate API Lambda reads with DuckDB.

**Tech Stack:** TypeScript 6, Node 24, Zod 4, Hono, Prisma 7, React 19, Chakra UI v3, TanStack Query/Router, AWS CDK, EventBridge Scheduler, `@duckdb/node-api`, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-12-automation-library-design.md`

## Global Constraints

- Work on branch `feat/automation-library`. Do not push or open a PR without Jordan's say-so.
- **Ask Jordan before creating anything in AWS** (Tasks 1 and 14). Region `us-east-2`, profile from `CLAUDE.local.md`. Never write an account id, real name or domain in the repo.
- `@maple/schema`: pure TypeScript and Zod; never imports `@maple/library`. `@maple/library`: depends only on `@maple/schema` and `zod`, runs in browser and Lambda.
- Event types are `Product.Subject.Verb`; action types are lowerCamelCase; permissions are checked with `hasPermission`, never by role.
- All events are CloudEvents 1.0. Extension names are lowercase letters and digits.
- In the reactor, no I/O, clock or random id outside `ctx.step`; step names are stable.
- No Prisma migration. The 10-minute timer stays off. No new permission.
- No network in automated tests.
- Out of scope: chat, passing results between actions, editing or deleting automations.
- Run one workspace's checks with `npm run build|test|typecheck|lint -w <package>`. Rebuild `@maple/schema`, `@maple/library` and `@maple/datasets` after changing exports.

## Review Focus

1. **An automation whose trigger or action is not registered** (the seeded "Test: …" automations): list and page show the raw type and still work. (Task 11)
2. **Open-Meteo is down, slow or returns something unexpected:** the run fails with a readable reason in the log. (Task 4)
3. **Save or Run now clicked twice:** one automation, one run. (Tasks 11, 12)
4. **A run whose first record is missing:** it is left out, and the other runs still show. (Task 9)
5. **A viewer in another time zone:** run times show in the schedule's time zone, so "8:00" reads as 8:00. (Task 11)

## File map

| Path | Responsibility |
| --- | --- |
| `packages/schema/src/events/` | CloudEvent shape, run-record shapes |
| `packages/schema/src/automations/library.ts` | `Library`, `createRegistries` |
| `packages/schema/src/api/automations.ts` | API request and response shapes |
| `packages/library/src/{core,weather}/` | The two libraries |
| `packages/datasets/src/` | File stores, Parquet write and read |
| `apps/durable-functions/src/starter.ts` | Scheduled or manual call to reactor run |
| `apps/durable-functions/src/local.ts` | In-process runs for local development |
| `apps/functions/src/shared/api.ts` | Route-table app, shared by team and automations |
| `apps/functions/src/automations/` | Routes, logic, schedules, runs |
| `packages/infra/lib/{runner,api}-stack.ts` | Bucket, group, starter, runs function |
| `apps/web/app/domains/automations/` | List, page, builder forms |

---

### Task 1: Prove Scheduler and DuckDB in the project

**Files:** none in the repo; throwaway files in the scratchpad.

- [ ] **Step 1: Ask Jordan** to approve creating, then deleting: one IAM role for a Lambda, one for Scheduler, one ARM64 Node 24 Lambda (512 MB), and one schedule, all named `maple-spike-*`.
- [ ] **Step 2: DuckDB.** Package a handler with `npm install --os=linux --cpu=arm64 --libc=glibc @duckdb/node-api@2.0.1-r.1`. It writes a one-row Parquet file to `/tmp`, reads it back, and returns the row and elapsed time. Expected: the row comes back. Record unzipped size, cold start and memory used.
- [ ] **Step 3: Scheduler.** Create a schedule two minutes ahead with `ScheduleExpressionTimezone: America/Chicago` and input `{"scheduledAt":"<aws.scheduler.scheduled-time>"}`, targeting that Lambda. Expected: its log shows the input with a real timestamp.
- [ ] **Step 4: Delete everything created** and list by prefix to confirm nothing is left.
- [ ] **Step 5: Stop rule.** If Scheduler fails, skip the schedule parts of Tasks 7, 8 and 10 and ask Jordan; do not use the poller. If DuckDB fails, stop and ask. Record both results in the spec under "Check first" and commit.

---

### Task 2: One event format

**Files:**
- Create: `packages/schema/src/events/{cloud-event,index}.ts`; Test: `cloud-event.test.ts`
- Modify: `packages/schema/src/index.ts`, `automations/stored-event.ts` (keep only `AutomationInstanceStatusSchema`; rename to `instance-status.ts`), `automations/machine.ts`
- Modify: `apps/durable-functions/src/{dispatcher,reactor}.ts`, `events/{store,s3-store}.ts`, `run/types.ts`, `actions/handlers.ts`, `test/fixtures.ts`, `scripts/put-event.ts`, and their tests

**Interfaces — Produces:**

```ts
export const CloudEventSchema: z.ZodType<CloudEvent>;
export type CloudEvent = {
  specversion: "1.0"; id: string; source: string; type: string; subject?: string;
  time: string; datacontenttype: "application/json";
  scope: string; householdid: string; automationid?: string; sequence?: string;
  data: unknown;
};
/** Fills specversion, datacontenttype and scope ("household"); parses the result. */
export function createEvent(input: Omit<CloudEvent, "specversion" | "datacontenttype" | "scope"> & { scope?: string }): CloudEvent;
```

`StoredEvent` is gone. `occurredAt` → `time`, `householdId` → `householdid`, `payload` → `data`, also in the machine's `TriggerEvent` (`{ type, id, data }`).

- [ ] **Step 1: Write failing tests** in `cloud-event.test.ts`:

```ts
const input = { id: "e1", source: "/households/h/test", type: "Mail.Dates.Extracted", time: "2026-12-12T14:00:00.000Z",
  householdid: "0190a000-0000-7000-8000-000000000001", data: { n: 1 } };
it("fills in the envelope", () => expect(createEvent(input)).toEqual({ ...input, specversion: "1.0", datacontenttype: "application/json", scope: "household" }));
it.each([{ type: "bad" }, { id: "" }, { householdid: "house-1" }, { time: "yesterday" }])("rejects %j", (bad) => expect(() => createEvent({ ...input, ...bad })).toThrow());
it("uses attribute names CloudEvents allows", () => { for (const k of Object.keys(CloudEventSchema.shape)) expect(k).toMatch(/^[a-z0-9]{1,20}$/); });
```

- [ ] **Step 2: Run** `npm test -w @maple/schema`. Expected: FAIL, `createEvent` not found.
- [ ] **Step 3: Implement**, then change the runner. `makeEvent(overrides: Partial<CloudEvent>)` in fixtures uses source `/households/<id>/test`. `eventKey` wraps the id in `encodeURIComponent`, since ids may now contain slashes.
- [ ] **Step 4: Add to `s3-store.test.ts`:** an event with id `a/b` is stored under one key ending `a%2Fb.json`; an old-format object is skipped with a warning.
- [ ] **Step 5: Run** build, test, typecheck and lint for both workspaces; `grep -rn "StoredEvent\|occurredAt" apps packages --include=*.ts` outside `dist` finds nothing. Expected: PASS.
- [ ] **Step 6: Commit** `feat(schema): use CloudEvents for every event`.

---

### Task 3: Libraries, the core library and trigger settings

**Files:**
- Create: `packages/schema/src/automations/library.ts` and test
- Create: `packages/library/{package.json,tsconfig.json,tsconfig.build.json,CLAUDE.md}` (copy `packages/schema`'s setup), `src/index.ts`, `src/core/{index,schedule,wait}.ts` and tests
- Modify: `packages/schema/src/automations/{events,actions,definition,index,test-fixtures}.ts` and tests; delete `registry-entries.ts` and its test
- Modify: `apps/durable-functions/src/{test-entries,reactor}.ts`, `adapters/**`, tests; delete `src/actions/handlers.ts`
- Modify: `apps/web/app/domains/automations/{hooks/useAutomationDraft.ts,ui/AutomationBuilder.tsx}`; add `@maple/library` to the dependencies of `apps/web`, `apps/functions`, `apps/durable-functions`

**Interfaces — Produces:**

```ts
// @maple/schema
export type ActionContext = { event: CloudEvent; idempotencyKey: string };
export type EventDef<P, S> = { type: string; description: string; data: P; settings?: S };
export type ActionDef<P, O> = {
  type: string; description: string; params: P; permission: Permission;
  output?: O;
  run?(params: z.output<P>, ctx: ActionContext): Promise<z.output<O>>;
  /** The reactor does this one itself (`wait`). */
  handledByRunner?: true;
};
export type Library = { name: string; events: readonly EventDef[]; actions: readonly ActionDef[] };
export function createRegistries(libraries: readonly Library[]): Registries;
export function validateAutomationConfig(input: unknown, registries: Registries): AutomationValidation;

// @maple/library
export const libraries: readonly Library[];
export const registries: Registries;
export const core: Library;
export const scheduleFired: EventDef;               // "Core.Schedule.Fired"
export const ScheduleSettingsSchema;                 // z.output = ScheduleSettings
export type Day = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type ScheduleSettings = { time: string; days: Day[]; timeZone: string };
export function describeSchedule(s: ScheduleSettings): string;
```

Runner: `runnerLibraries({ testEntries }): Registries` replaces `runnerRegistries`. `ReactorDeps` loses `actions`; the reactor looks up `registries.actions.get(type).run`. Tests that inject handlers build a library instead.

- [ ] **Step 1: Write failing schema tests:**
  - `createRegistries` throws on a duplicate event or action type, and on an action with neither `run` nor `handledByRunner`, or with `run` but no `output` (message names the type).
  - Trigger settings: for an event whose settings are `z.object({ time: z.string(), n: z.number().default(3) })`, `{ eventType, time: "x" }` is valid and the returned config's trigger is `{ eventType, time: "x", n: 3 }`; missing `time` gives an issue starting `trigger.time:`.
  - An event without settings accepts a bare `{ eventType }` (old configs stay valid).
  - Action param defaults are filled in the returned config.
- [ ] **Step 2: Run** `npm test -w @maple/schema`. Expected: FAIL.
- [ ] **Step 3: Implement.** The trigger schema becomes a `looseObject`. The returned config is rebuilt from parsed trigger settings and params.
- [ ] **Step 4: Write failing library tests:**

```ts
const ok = { time: "08:00", days: ["mon"], timeZone: "America/Chicago" };
it("defaults to every day", () => expect(ScheduleSettingsSchema.parse({ time: "08:00", timeZone: "America/Chicago" }).days).toHaveLength(7));
it.each([{ time: "8:00" }, { time: "24:00" }, { days: [] }, { days: ["mon", "mon"] }, { timeZone: "Mars/Base" }])("rejects %j", (bad) => expect(ScheduleSettingsSchema.safeParse({ ...ok, ...bad }).success).toBe(false));
it("reads well", () => {
  expect(describeSchedule({ ...ok, days: ["mon","tue","wed","thu","fri","sat","sun"] })).toBe("Every day at 8:00 AM, America/Chicago");
  expect(describeSchedule({ ...ok, days: ["mon","tue","wed","thu","fri"] })).toBe("Weekdays at 8:00 AM, America/Chicago");
  expect(describeSchedule({ ...ok, days: ["mon","sat"] })).toBe("Mon, Sat at 8:00 AM, America/Chicago");
});
```

  `scheduleFired.data` is `{ scheduledAt: ISO datetime, manual: boolean }`. `wait` keeps its params and permission.
- [ ] **Step 5: Implement the library.** Every settings and param field carries `.meta({ title, description? })`. Time and time-zone fields also carry `input: "time"` and `input: "timeZone"`, which Task 12's form reads.
- [ ] **Step 6: Switch the runner and web.** `logNote` (output `{ logged: boolean }`) and `failAlways` become a `test` library. An output that fails its schema fails the action, with the message `Action "<type>" returned an unexpected result`; add that reactor test.
- [ ] **Step 7: Run** `npm run build && npm run typecheck && npm run lint && npm test` at the root. Expected: PASS.
- [ ] **Step 8: Commit** `feat(library): add the library format and the core library`.

---

### Task 4: The weather library

**Files:** Create `packages/library/src/weather/{index,get-forecast,open-meteo,conditions}.ts`, `fixtures/*.json`, `get-forecast.test.ts`. Modify `packages/library/src/index.ts`.

**Interfaces — Produces:** `weather: Library`; action `getForecast`, permission `create:automation@household`, params `{ place: string (trimmed, 1–100), units: "fahrenheit" | "celsius" = "fahrenheit" }`, output `{ place, high, low, units, conditions, precipitationChance: number | null, summary }`.

Requests, through global `fetch`, each with a 10-second `AbortSignal.timeout`:
- `https://geocoding-api.open-meteo.com/v1/search?name=<place>&count=1`
- `https://api.open-meteo.com/v1/forecast?latitude&longitude&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=<units>&timezone=auto&forecast_days=1`

- [ ] **Step 1: Save fixtures** for "Chicago, IL": place Chicago, Illinois, US; weather code 53, high 56.1, low 35.5, chance 32.
- [ ] **Step 2: Write failing tests** with `fetch` stubbed:

```ts
expect(await run({ place: "Chicago, IL", units: "fahrenheit" })).toEqual({
  place: "Chicago, Illinois", high: 56, low: 36, units: "fahrenheit", conditions: "drizzle", precipitationChance: 32,
  summary: "Chicago, Illinois: high 56°, low 36°, drizzle, 32% chance of rain",
});
```

  - No `results` → rejects with `Couldn't find a place called "Nowhereville".`
  - HTTP 500, a rejected fetch, a timeout and an unexpected body each → `The weather service didn't answer. Try again later.`
  - No `admin1` → `place` uses the country name. Null chance → summary leaves out the chance.
  - An unknown weather code → conditions `"unknown conditions"`.
- [ ] **Step 3: Run** `npm test -w @maple/library`. Expected: FAIL.
- [ ] **Step 4: Implement.** Parse responses with Zod. `conditions.ts` maps the WMO codes Open-Meteo documents. The description is `Today's forecast for a place. Weather data by Open-Meteo.com (CC BY 4.0).`
- [ ] **Step 5: Run** the tests. Expected: PASS. **Commit** `feat(library): add weather`.

---

### Task 5: The run-record dataset

**Files:**
- Create: `packages/schema/src/events/run-events.ts` and test
- Create: `packages/datasets/{package.json,tsconfig*.json,CLAUDE.md}`, `src/{index,file-store,local-store,s3-store,run-events}.ts` and tests
- Modify: `.gitignore` (add `.data/`)

**Interfaces — Produces:**

```ts
// @maple/schema
export const RUN_STARTED = "Automation.Run.Started", ACTION_FINISHED = "Automation.Action.Finished", RUN_FINISHED = "Automation.Run.Finished";
export const RunStartedDataSchema;     // { name, version, config, eventId, eventSource, eventType, eventData }
export const ActionFinishedDataSchema; // { position, actionType, status: "done"|"failed", startedAt: string|null, output, error: string|null }
export const RunFinishedDataSchema;    // { status: "done"|"failed", error: string|null }
export type RunRef = { householdId: string; automationId: string; runId: string };
export function createRunEvent(ref: RunRef, sequence: number, time: string, type: string, data: unknown): CloudEvent;

// @maple/datasets
export interface FileStore { put(key: string, body: Uint8Array): Promise<void>; list(prefix: string): Promise<string[]>; get(key: string): Promise<Uint8Array> }
export function localFileStore(dir: string): FileStore;
export function s3FileStore(s3: S3Client, bucket: string): FileStore;
export function runEventKey(event: CloudEvent, runStartedAt: string): string;
export function appendRunEvent(store: FileStore, event: CloudEvent, runStartedAt: string): Promise<void>;
/** Records of the latest `limit` runs, newest run first, each in sequence order. */
export function latestRunEvents(store: FileStore, q: { householdId: string; automationId: string; limit: number }): Promise<CloudEvent[]>;
```

- [ ] **Step 1: Write failing tests:**
  - `createRunEvent(ref, 2, …)` has id `<runId>-000002`, sequence `"000002"`, subject `<runId>`, source `/households/<h>/automations/<a>/runs/<r>`. It replaces an `output` over 32 KB of JSON with `{ omitted: "Result was <n> KB, too large to log" }`.
  - `runEventKey` is exactly `automation-run-events/household=<h>/scope=household/automation=<a>/date=2026-12-12/run=2026-12-12T14-00-00.000Z-<r>/000002.parquet` for a start of `2026-12-12T14:00:00.000Z` (colons become dashes).
  - Write then read returns equal events, including quotes, emoji and nested `data`.
  - Appending the same event twice gives one record.
  - With 3 runs and `limit: 2`, the newest 2 come back.
  - A run lasting past midnight stays in its start date's folder.
  - A Parquet file missing the `automationid` column still reads alongside newer ones.
  - No files → `[]`. `localFileStore` refuses a key that leaves its folder.
  - `s3FileStore` follows `ContinuationToken` (use `aws-sdk-client-mock`).
- [ ] **Step 2: Run** `npm test -w @maple/datasets`. Expected: FAIL.
- [ ] **Step 3: Implement.** One column per CloudEvent attribute, all `VARCHAR`, with `data` as JSON text. Write: temp table, parameterized insert, `COPY … TO` a temp file, then `store.put`. Read: pick runs from listed keys, fetch at most 20 at a time into a temp folder, then `read_parquet([...], union_by_name=true, hive_partitioning=false)`. Always delete the temp folder. The local store writes a temp file and renames it.
- [ ] **Step 4: Run** the tests. Expected: PASS. **Commit** `feat(datasets): store run records as Parquet, read with DuckDB`.

---

### Task 6: The reactor writes its records

**Files:** Modify `apps/durable-functions/src/reactor.ts`, `adapters/aws-durable/{config.ts,handlers/reactor.ts}`, `adapters/in-memory/run-control.ts`, `test/scenarios/*`, `test/local-runner/*`, `src/reactor.test.ts`. Create `src/records/{recorder,memory-recorder}.ts`.

**Interfaces — Produces:** `type RunRecorder = { append(event: CloudEvent, runStartedAt: string): Promise<void> }`; `createMemoryRecorder(): RunRecorder & { events: CloudEvent[] }`; `ReactorDeps` gains `recorder: RunRecorder`. `ENV.datasetsBucket = "DATASETS_BUCKET"`.

Order in `runReactor`: load-instance → duplicate check → step `run-start-time` (returns the ISO time) → `record-000000` → validate → machine and actions, with `record-00000N` after each action's snapshot save → final `record-…`. Each record step returns its event's `time`, which is the next action's `startedAt` (null if that write failed). A record step that still fails after retries is caught and remembered; once everything else is done, the run throws `Run log incomplete: <n> record(s) could not be written`. If the run already failed, its own error wins.

- [ ] **Step 1: Write failing tests** with the memory recorder:
  - Two notes → types `[RUN_STARTED, ACTION_FINISHED, ACTION_FINISHED, RUN_FINISHED]`, sequences `000000`–`000003`, and the first action's output `{ logged: true }`.
  - A failing action → its record has `status: "failed"` and the message, and the last record is `failed`.
  - Invalid config → started and finished(`failed`) only.
  - A run suspended in a one-hour `wait` → only `RUN_STARTED` so far; after `resume`, the `wait` record follows.
  - Replay after an interruption adds no duplicate ids.
  - A recorder that always throws → both actions run exactly once, the instance is `done`, and the durable run is `FAILED` with "Run log incomplete: 4 record(s)".
  - A duplicate run writes nothing.
- [ ] **Step 2: Run** `npm test -w @maple/durable-functions`. Expected: FAIL.
- [ ] **Step 3: Implement.** Adjust the existing `interruptAfterOps: 4` test so it still stops in `action_0`.
- [ ] **Step 4: Run** test, typecheck and lint. Expected: PASS. **Commit** `feat(runner): record each step of a run`.

---

### Task 7: The starter, and local runs

**Files:** Create `apps/durable-functions/src/{starter,local}.ts`, `src/adapters/aws-durable/handlers/starter.ts`, tests `starter.test.ts`, `local.int.test.ts`. Modify `src/definitions/prisma-definitions.ts`, `package.json` (`"exports": { "./local": "./src/local.ts" }`).

**Interfaces — Produces:**

```ts
export type StarterInput = { automationId: string; scheduledAt: string } | { automationId: string; manualRunId: string };
export type StarterDeps = {
  loadAutomation(id: string): Promise<(HouseholdAutomation & { enabled: boolean }) | null>;
  startRun(executionName: string, input: ReactorInput): Promise<unknown>;
  now(): Date;
};
export function runStarter(input: StarterInput, deps: StarterDeps): Promise<{ started: boolean }>;
// local.ts
export function createLocalStarter(deps: { prisma: PrismaClient; store: FileStore }): (input: StarterInput) => Promise<void>;
```

`loadAutomation(prisma, id)` joins `loadEnabledDefinitions`; its `enabledAt` may be null for a manual run.

- [ ] **Step 1: Write failing tests:**
  - Scheduled and on → starts with event type `Core.Schedule.Fired`, id `<automationId>/<scheduledAt>`, source `/households/<h>/automations/<a>`, `time` = `scheduledAt`, data `{ scheduledAt, manual: false }`, and name `reactorExecutionName(automationId, id)`. Repeating the call gives the same name.
  - Scheduled but off, missing, or with another trigger type → `{ started: false }`, nothing started, no throw.
  - Manual while off → starts, with id `<automationId>/manual/<manualRunId>`, `time` and `scheduledAt` = `now()`, `manual: true`.
  - Malformed input → throws.
  - Integration: `createLocalStarter` with local Postgres and a temp folder leaves an `AutomationInstance` `done` and 3 records for a one-action test automation.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** The Lambda handler parses its input with Zod and uses `startNamedExecution`. The local starter runs `InMemoryRunner`, whose waits finish at once; say so in a comment.
- [ ] **Step 4: Run** test, typecheck and lint. Expected: PASS. **Commit** `feat(runner): start runs from a schedule or by hand`.

---

### Task 8: The automations API

**Files:**
- Create: `packages/schema/src/api/automations.ts` and test; `apps/functions/src/shared/api.ts`; `apps/functions/src/automations/{routes,automations,schedules}.ts`; tests `automations.int.test.ts`, `schedules.test.ts`
- Modify: `apps/functions/src/team/{app,lambda,local}.ts` and tests, `package.json` (`@aws-sdk/client-scheduler`, `@aws-sdk/client-lambda`)

**Interfaces — Produces:**

```ts
// @maple/schema
SaveAutomationRequestSchema   // { name: trimmed 1–100, config: unknown }
SetAutomationEnabledRequestSchema // { enabled: boolean }
AutomationSummarySchema       // { id, name, enabled, lastRun: { status, startedAt } | null }
AutomationDetailSchema        // { id, name, enabled, version, config: AutomationConfig }
SaveAutomationResponseSchema  // { automation: AutomationDetail, switchOnError: string | null }

// apps/functions/src/shared/api.ts — moved from team/app.ts, behaviour unchanged
export type ApiRoute<D> = { method; path: string; guard: readonly Permission[] | "signed-in"; handler(c, deps: D): Response | Promise<Response> };
export function createApi<D>(routes: ApiRoute<D>[], deps: D & { prisma: PrismaClient; memberIdOf(c: Context): string | null }): Hono<AppEnv>;

// apps/functions/src/automations
export type AutomationDeps = {
  prisma: PrismaClient;
  putSchedule(automationId: string, settings: ScheduleSettings): Promise<void>;
  deleteSchedule(automationId: string): Promise<void>;   // missing schedule is not an error
  startRun(input: { automationId: string; manualRunId: string }): Promise<void>;
};
export const AUTOMATION_ROUTES: ApiRoute<AutomationDeps>[];
export function awsSchedules(client: SchedulerClient, cfg: { group: string; targetArn: string; roleArn: string }): Pick<AutomationDeps, "putSchedule" | "deleteSchedule">;
export function scheduleExpression(s: ScheduleSettings): string;
```

The API Lambda serves `[...TEAM_ROUTES, ...AUTOMATION_ROUTES]`. The test that every route is in a table covers both.

- [ ] **Step 1: Write failing schedule tests:**
  - `scheduleExpression({ time: "08:05", days: ["mon","sat"], … })` is `cron(5 8 ? * MON,SAT *)`; every day uses `*` for the days.
  - `putSchedule` sends `CreateSchedule` with name = automation id, the group, `ScheduleExpressionTimezone`, `FlexibleTimeWindow: { Mode: "OFF" }`, `RetryPolicy: { MaximumEventAgeInSeconds: 3600 }`, the role, and `Input` `{"automationId":"…","scheduledAt":"<aws.scheduler.scheduled-time>"}`. On `ConflictException` it sends the same as `UpdateSchedule`.
  - `deleteSchedule` ignores `ResourceNotFoundException`.
- [ ] **Step 2: Write failing API tests** against local Postgres, with fake schedules:
  - POST a valid config → 201, on, `enabledAt` set, schedule put once, `createdById` and `createdByMemberId` = caller.
  - `putSchedule` rejects → 201, `enabled: false`, `switchOnError: "Saved, but it couldn't be switched on. Try again in a moment."`; the real error is logged, not sent.
  - Invalid config → 400 with field errors, nothing saved. An action whose permission the caller lacks → 403.
  - PATCH on: schedule first, then the row; a failure → 500 with the row still off. PATCH off: row first, then the schedule; a failed delete still answers 200 and is logged.
  - An automation whose trigger is not a schedule switches on and off with no schedule calls.
  - POST runs → 202 `{}` and `startRun` called once, also when off.
  - A kid gets 403 on every route; another household's id and a non-UUID id get 404.
  - The list shows the latest run's status and time, or null.
- [ ] **Step 3: Run** `npm test -w @maple/functions`. Expected: FAIL.
- [ ] **Step 4: Implement.** On AWS, `startRun` is an `Event` invoke of `STARTER_FUNCTION`. `lambda.ts` also reads `SCHEDULE_GROUP`, `STARTER_ARN` and `SCHEDULER_ROLE_ARN`. `local.ts` uses `createLocalStarter` with `localFileStore(<repo>/.data/datasets)`, no-op schedules, and logs `Schedules don't fire locally. Use Run now.`
- [ ] **Step 5: Run** test, typecheck and lint, including the check that the Lambda bundle has no local code. Expected: PASS. **Commit** `feat(api): create, switch and run automations`.

---

### Task 9: The runs route

**Files:** Create `apps/functions/src/automations/{runs,runs-routes,runs-lambda}.ts`, `runs.test.ts`, `runs.int.test.ts`. Modify `packages/schema/src/api/automations.ts`, `apps/functions/src/team/local.ts`.

**Interfaces — Produces:**

```ts
AutomationRunSchema // { id, status: "running"|"done"|"failed", startedAt, finishedAt: string|null, error: string|null,
                    //   trigger: { type: string, data: unknown },
                    //   actions: [{ position, type, status: "done"|"failed"|"running"|"pending", startedAt, finishedAt, output, error }] }
export function toRuns(events: CloudEvent[], statuses: ReadonlyMap<string, { status: AutomationInstanceStatus; error: string | null }>): AutomationRun[];
export const RUNS_ROUTES: ApiRoute<{ prisma: PrismaClient; store: FileStore }>[]; // GET /v1/automations/:id/runs
```

- [ ] **Step 1: Write failing `toRuns` tests:**
  - A finished run: status, times and outputs from its records.
  - Started plus one finished of three actions, instance `running` → statuses `done, running, pending`; the running one's `startedAt` is the previous record's time.
  - No finished record but the instance says `failed` → the run is failed with the instance's error, and no action shows as running.
  - A run with no started record is left out; the others remain.
  - A config that isn't valid (no `actions`) → an empty action list, no throw.
- [ ] **Step 2: Write the route test:** records from `appendRunEvent` in a temp folder come back newest first; another household's automation → 404; read permission is enough.
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement.** Check that the automation belongs to the caller's household before building any path. `runs-lambda.ts` serves only `RUNS_ROUTES`, with `s3FileStore` and `DATASETS_BUCKET`. `local.ts` serves all three tables.
- [ ] **Step 5: Add a bundle test:** the API Lambda's bundle does not contain `@duckdb`.
- [ ] **Step 6: Run** test, typecheck and lint. Expected: PASS. **Commit** `feat(api): read an automation's runs`.

---

### Task 10: Infrastructure

**Files:** Modify `packages/infra/lib/{node-function,runner-stack,api-stack,app}.ts`, tests `runner-stack.test.ts`, `api-stack.test.ts`, and `packages/infra/CLAUDE.md`.

**Interfaces — Produces:** `duckDbBundling` in `node-function.ts`; `RunnerStack` exposes `datasets: s3.Bucket`, `starter: lambda.IFunction`, `scheduleGroup`, `schedulerRole`; `ApiStackProps` gains `runner: Pick<RunnerStack, those four>`.

- [ ] **Step 1: Write failing template tests.**
  - Runner: a second bucket, private, encrypted, SSL-only, retained. One schedule group. A starter function that is not durable, with one-hour maximum event age. A role trusted by `scheduler.amazonaws.com`, limited by `aws:SourceArn` to the group, that can only invoke the starter. The reactor can only put objects under `automation-run-events/`. The poller rule is still disabled.
  - API: the routes are the existing five plus `GET /v1/automations/{id}/runs`, all behind the JWT authorizer. The Team function may create, update and delete schedules in that group only, pass only the scheduler role (condition `iam:PassedToService: scheduler.amazonaws.com`), and invoke only the starter. The runs function may only read the database URL and list and get under `automation-run-events/`. Update the tests that expect exactly one policy.
- [ ] **Step 2: Run** `npm test -w @maple/infra`. Expected: FAIL.
- [ ] **Step 3: Implement.** `duckDbBundling` marks `@duckdb/node-api` and `@duckdb/node-bindings*` external and installs them into the output with a `commandHooks.afterBundling` using Task 1's `--os=linux --cpu=arm64 --libc=glibc` flags and the version in `packages/datasets/package.json`. Use it for the reactor and the runs function only. Give both the memory Task 1 showed they need, at least 512 MB; runs timeout 25 seconds.
- [ ] **Step 4: Check the bundle:** `npm run synth -w @maple/infra`, then confirm the reactor and runs assets contain `node-bindings-linux-arm64`, no `darwin` bindings, and are under 250 MB unzipped. Expected: yes to all.
- [ ] **Step 5: Run** test, typecheck and lint. Expected: PASS. **Commit** `feat(infra): schedules, the starter and the run dataset`.

---

### Task 11: List and automation page

**Files:**
- Create in `apps/web/app/domains/automations/`: `api/client.ts`, `hooks/{useAutomation,useRuns,useSetEnabled,useRunNow}.ts`, `ui/{AutomationPage,RunList,ActionResult}.tsx`, `ui/AutomationPage.test.tsx`
- Create: `apps/web/app/routes/_layout.automations.$id.tsx`
- Modify: `api/listAutomations.ts`, `hooks/useAutomations.ts`, `ui/AutomationsPage.tsx`, `CLAUDE.md`, `index.ts`

**Interfaces — Consumes:** Task 8 and 9 shapes; the session's `ApiClient`, obtained the way the team domain obtains it. **Produces:** query keys `["automations"]`, `["automations", id]`, `["automations", id, "runs"]`.

- [ ] **Step 1: Write failing tests** with a fake client:
  - Page shows the name, `Every day at 8:00 AM, America/Chicago`, and `1. getForecast` with its place.
  - A done run shows `output.summary`; "Show details" reveals the JSON. An action with no summary shows its output.
  - A running run shows `wait` with `since 8:00 AM`, and the runs query refetches every 3 seconds only while a run is running, or for 15 seconds after Run now.
  - Run times use the trigger's `timeZone` (test with the process in another zone); without one, the browser's.
  - An automation with trigger `Maple.Test.Triggered` and action `logNote` renders with raw names.
  - Run now and the switch are disabled while their request is pending; two clicks send one request.
  - Without the create permission there is no switch and no Run now.
  - Loading, "No runs yet", and an error with Retry.
- [ ] **Step 2: Run** `npm test -w @maple/web`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use the `chakra-ui-builder` skill. Mutations invalidate `["automations"]`. A failed request shows a toast with the API's message.
- [ ] **Step 4: Run** test, typecheck and lint. Expected: PASS. **Commit** `feat(web): show automations and their runs`.

---

### Task 12: Builder forms and Save

**Files:**
- Create: `ui/{SettingsPanel,SettingsForm}.tsx`, `ui/settingsFields.ts`, tests `settingsFields.test.ts`, `AutomationBuilder.test.tsx`
- Modify: `hooks/useAutomationDraft.ts`, `api/createAutomation.ts`, `ui/{AutomationBuilder,AutomationCanvas,TriggerNode,ActionNode}.tsx`, `CLAUDE.md`

**Interfaces — Produces:**

```ts
export type SettingsField = { name: string; title: string; description?: string; required: boolean; default?: unknown;
  input: "text" | "number" | "select" | "multiSelect" | "time" | "timeZone"; options?: string[] };
/** Reads z.toJSONSchema; throws on a type the form can't show. */
export function settingsFields(schema: z.ZodType): SettingsField[];
```

The draft gains `triggerSettings`, `setTriggerSettings(values)`, `setActionParams(index, values)`, `removeAction(index)` (renumbers `order`), and `issuesFor(card: "trigger" | number): string[]`.

- [ ] **Step 1: Write failing tests:**
  - `settingsFields(ScheduleSettingsSchema)` → `time`/time, `days`/multiSelect with 7 options and all as default, `timeZone`/timeZone. `getForecast`'s params → `place`/text required, `units`/select.
  - Every event and action in `registries` converts without throwing.
  - Full flow: pick Schedule (time zone starts as the browser's), set `08:00`, add `getForecast`, type "Chicago, IL", name it, Save → one POST with exactly the spec's "saved format" for all seven days, then navigation to the new automation's page.
  - Save stays disabled, and the action's card shows its problem, while `place` is empty.
  - Two quick Save clicks send one request.
  - A `switchOnError` response still navigates and shows it as a warning. A refused save keeps the draft.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** with the `chakra-ui-builder` skill. Picking a trigger or action opens its settings straight away.
- [ ] **Step 4: Run** test, typecheck and lint. Expected: PASS. **Commit** `feat(web): fill in and save automations`.

---

### Task 13: Docs, and the whole thing locally

**Files:** Modify `README.md`, `.claude/rules/start-here.md`, the `CLAUDE.md` of every changed workspace, `packages/schema/src/automations/CLAUDE.md`. Create `.changeset/automation-library.md`.

- [ ] **Step 1: Update docs.** `start-here.md`: the two new packages in the table and layout; the trigger shape with settings; "all events are CloudEvents"; "add a library by adding it to `libraries`". `README.md`: the automations screen works, and `.data/` holds local run records.
- [ ] **Step 2: Add a changeset** (minor) covering the changed workspaces.
- [ ] **Step 3: Run** build, typecheck, lint and test at the root. Expected: PASS.
- [ ] **Step 4: Try it in the browser** (needs network): start the API and web app, sign in as Parent A, build the morning weather automation, press Run now. Expected: the forecast appears in the log within seconds. Also check a run for `zzzzqq` shows the "Couldn't find a place" message, and that a kid sees no Automations.
- [ ] **Step 5: Query the dataset** with DuckDB: `select time, data->>'output' from read_parquet('.data/datasets/automation-run-events/**/*.parquet') where type = 'Automation.Action.Finished'`. Expected: one row per action run.
- [ ] **Step 6: Commit** `docs: describe the automation library`.

---

### Task 14: On AWS

- [ ] **Step 1: Ask Jordan** how to ship: the normal release (PR, merge, tag) or a deploy by hand first.
- [ ] **Step 2: After the deploy,** build an automation in the deployed app for a few minutes ahead. Expected: it starts within a minute of its time, and the log shows the forecast.
- [ ] **Step 3: Switch it off** and confirm its schedule is gone (`aws scheduler list-schedules --group-name <group>`).
- [ ] **Step 4: Leave the 8:00 automation on** and have Jordan confirm the next morning's run.
