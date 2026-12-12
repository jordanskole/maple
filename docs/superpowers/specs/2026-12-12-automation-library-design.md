# Automation library, schedules, weather and the run log

- **Status:** approved by Jordan (2026-12-12)
- **Builds on:** `2026-12-08-durable-functions-design.md` (the runner), ADR 0001, ADR 0002

Items marked **(my call)** were chosen by the author, not by Jordan.

## Intent

The app has an automation builder and a runner, but nothing to automate with. Jordan wants triggers and actions to come from **libraries**: small, self-contained sets that could one day be installed from a public registry. Keep it simple in Rich Hickey's sense: a library is data plus functions, with nothing braided into it.

**Done looks like this:** in the deployed app, a parent builds "every morning at 8:00, get the forecast for Chicago", saves it, and the next morning opens the automation and reads the forecast in its log.

## Goals

1. A library format, with two libraries: `core` (schedule trigger, `wait`) and `weather` (`getForecast`).
2. Triggers that have settings.
3. Schedules that fire on time, in a chosen time zone, without keeping the database awake.
4. A log of what each action in each run did, kept as a Parquet dataset.
5. Create, switch on and off, run, and read the log, all in the app.

## Non-goals

- **Posting to chat.** The chat schema is not designed yet (Jordan).
- **Passing one action's result to another.** Nothing needs it until an action like `postMessage` exists. The log stores each result, so the data will be there.
- A registry, install command, versions, or loading libraries at run time.
- Household location. The place is typed on the action's card (Jordan).
- Cognito, run-status and other event triggers.
- Editing or deleting a saved automation **(my call)**. Switch it off and make another.
- The ADR 0002 box manifest (queues, containers, placement). A library runs inside the reactor.

**Anti-goal:** a plugin framework. No lifecycle hooks, dependency injection or base classes.

## Approaches

**What makes a schedule fire**

| Option | Tradeoff | |
| --- | --- | --- |
| A. One EventBridge Scheduler schedule per automation | On time, handles time zones and daylight saving, wakes Neon only for a run. Schedules must be kept in step with automations. | **Chosen** |
| B. Turn on the existing 10-minute poller | Least new code. Up to 10 minutes late; keeps Neon awake at about $10–15 a month. | |
| C. A durable run that sleeps until the next time, forever | No schedules to manage. Each run is tied to old code and ends after a year. | |

**Where run history lives**

| Option | Tradeoff | |
| --- | --- | --- |
| Parquet on S3, read with DuckDB | Follows the storage rule and can be queried as a dataset from day one. Adds a large native library to two Lambdas. | **Chosen by Jordan** |
| A Postgres table, copied to Parquet later | Less to build and a faster page, but breaks the rule until the copy exists. | |

**Where it is first used:** in the app, rather than from scripts (Jordan).

## The library

New workspace `packages/library` (`@maple/library`). It depends on `@maple/schema` and Zod only, and runs in both the browser and Lambda.

```ts
// packages/library/src/weather/index.ts
export const weather: Library = { name: "weather", events: [], actions: [getForecast] };

// packages/library/src/index.ts: "installing" a library is adding it here
export const libraries: Library[] = [core, weather];
export const registries = createRegistries(libraries);
```

- `@maple/schema` keeps the vocabulary: the `Library` type, `defineEvent`, `defineAction`, `createRegistries`, validation and the machine. Its own entries (`registry-entries.ts`) move to `@maple/library`, and `validateAutomationConfig` requires its registries as an argument. `@maple/schema` never imports `@maple/library`.
- An **event** definition gains an optional `settings` schema.
- An **action** definition gains `output` (a schema) and `run(params, ctx)`. `ctx` is today's `ActionContext`: the event and an idempotency key. The separate `ActionHandlers` map goes away.
- `wait` has no `run`; the reactor still handles it. Every other action must have one, and `createRegistries` throws if it is missing.
- The runner's test event and stub actions become a library inside `apps/durable-functions`, added only in tests and test deploys, as now.
- Action types stay bare names (`getForecast`), and a duplicate throws at start-up **(my call)**. If outside libraries arrive, theirs get a prefix; saved automations are unaffected.

### `Core.Schedule.Fired`

Settings: `time` (`"08:00"`, 24-hour), `days` (any of Mon–Sun, at least one, default all) **(my call)**, `timeZone` (IANA name; the card starts with the browser's). Its `data`: `{ scheduledAt, manual }`.

A time skipped by the spring clock change does not run that day, and a repeated one runs once; this is EventBridge Scheduler's behaviour.

### `getForecast`

Params: `place` (town, "town, state" or postcode) and `units` (`fahrenheit` by default, or `celsius`).

It calls Open-Meteo **(my call)**: geocoding, taking the first match, then today's forecast at that place. Checked on 2026-12-12: "Chicago", "Chicago, IL" and "60601" all resolve, with no API key. Free use is limited to non-commercial use and 10,000 calls a day, and the data is CC-BY 4.0, so the run log and the action's description credit Open-Meteo.

Output: `place` (the resolved name with state or country, so a wrong match is visible), `high`, `low`, `units`, `conditions`, `precipitationChance`, and `summary`, one readable sentence.

An unknown place fails with "Couldn't find a place called …". Each request times out after 10 seconds. The runner's existing step retries apply.

## One event format

Every event, whether it triggers an automation or records a run, is a [CloudEvent](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md) 1.0 (Jordan, 2026-12-12). This replaces `StoredEvent`; only a test script writes those today, and the old test events left in the bucket are skipped with a warning, as invalid events already are.

| Attribute | Ours |
| --- | --- |
| `specversion` | `1.0` |
| `id` | Unique across all our events, not only within a `source`, because runs are deduplicated on it |
| `source` | Path of the thing it came from, such as `/households/<id>/automations/<id>` |
| `type` | `Product.Subject.Verb`, as now. CloudEvents recommends a reverse-domain prefix but does not require one. |
| `subject` | Optional; the run id on run records |
| `time` | ISO 8601 in UTC |
| `datacontenttype` | `application/json` |
| `data` | What is specific to the type; was `payload` |

Our extension attributes, lowercase as the standard requires: `scope` (`household` for now; ADR 0004 asks for one on every record), `householdid`, and on run records `automationid` and `sequence`.

## The saved format

```json
{
  "trigger": { "eventType": "Core.Schedule.Fired", "time": "08:00", "days": ["mon", "tue"], "timeZone": "America/Chicago" },
  "actions": [{ "order": 0, "action": { "type": "getForecast", "place": "Chicago, IL", "units": "fahrenheit" } }]
}
```

Trigger settings sit beside `eventType`, as action params sit beside `type`. This extends the format; existing configs stay valid. Validation checks trigger settings against the event's schema. Schema defaults are filled in before saving, so a stored config is complete.

## How a schedule runs

```
EventBridge Scheduler ──> starter Lambda ──> reactor (durable) ──> Parquet files
                             ▲
API "run now" ───────────────┘
```

**The starter** is a small, ordinary Lambda in `MapleRunner`. It receives an automation id and either a scheduled time or a manual-run id. It loads the automation and its latest version, builds the `Core.Schedule.Fired` event, and starts the reactor through the existing `startNamedExecution`.

- **The database decides, not the schedule.** For a scheduled call, the starter stops quietly if the automation is missing or off, or its trigger is not a schedule. A leftover schedule is therefore harmless.
- **No double runs.** The event id is made from the automation id and the scheduled time, so a redelivered call reaches the existing one-run-per-automation-and-event guard.
- **Schedule events are not written to the events bucket.** They are addressed to one automation; in the bucket, the poller would match them to every scheduled automation.

**Schedules** live in one schedule group owned by `MapleRunner`, named by automation id, with no flexible window. Scheduler retries a failed start for at most one hour, then gives up: a morning forecast at 3 pm is no use **(my call)**.

**Keeping them in step.** To switch on: create or update the schedule, then mark the automation on. To switch off: mark it off, then delete the schedule. If AWS refuses a schedule, the automation stays saved but off, and the app says so. This can happen near the project's spend limit, which blocks creating schedules.

`MapleApi`'s Lambda gets permission to manage schedules in that group only, to pass the one role Scheduler uses to call the starter, and to invoke the starter.

The 10-minute poller, dispatcher and events bucket are unchanged, and the timer stays off.

## The run log

Run history is a dataset: Parquet files on S3, read with DuckDB (Jordan, 2026-12-12, following the 2026-12-07 storage rule). It is the first Parquet dataset in the repo. Postgres gets no new table and no migration. `AutomationInstance` stays as it is, as operational state: which run owns an event, and whether it is still running.

**Dataset `automation-run-events`:** written as the run happens, because a run can last a long time (Jordan). Parquet files cannot be appended to, so each record is a new one-row file and the dataset grows by files. A record is never changed.

| `type` | Written | `data` |
| --- | --- | --- |
| `Automation.Run.Started` | When the trigger fires, before any action | `name`, `version`, `config`, and the trigger's `eventId`, `eventSource`, `eventType`, `eventData` |
| `Automation.Action.Finished` | After each action, including `wait` | `position`, `actionType`, `status`, `startedAt`, `output`, `error` |
| `Automation.Run.Finished` | When the run ends: done, failed, or rejected as invalid | `status`, `error` |

Each is a CloudEvent, and the columns are its attributes, the same for every type. `data` is JSON text. `source` is `/households/<id>/automations/<id>/runs/<runId>`, `subject` is the run id (the `AutomationInstance` id), `sequence` is a zero-padded string counting from `000000` within the run, and `id` is `<runId>-<sequence>`.

There is no "action started" record **(my call)**: `Automation.Run.Started` holds the config, so the action after the last finished one is the one in progress, and it began when the previous record was written.

The shape is a Zod schema in `@maple/schema`. Columns, and fields inside `data`, are only ever added, never renamed or retyped, so old and new files read together. This matters for long runs too, which finish on the code version they started on.

**Layout:** `automation-run-events/household=<id>/scope=household/automation=<id>/date=<yyyy-mm-dd>/run=<startedAt>-<runId>/<sequence>.parquet`. Date and time are the run's start, in UTC, so a run's files stay together however long it lasts. One automation's latest runs are found by listing one prefix, and a query across everything uses a wildcard.

**Code:** a new package, `packages/datasets` (`@maple/datasets`), holds writing, reading and a three-function file store (put, list, get) with two versions: S3, and a gitignored local folder. DuckDB only ever opens local files; the store fetches them first. So local and AWS run the same queries, and DuckDB needs no S3 extension or credentials.

**Writing.** The reactor writes the records, so libraries do nothing to be logged. Each write is its own durable step, separate from the action's, so retrying a write never repeats the action. The file name is fixed by the run and sequence, so a retry replaces the file rather than adding a duplicate. If a write still fails, the automation carries on, and the durable run is marked failed at the end so it is noticed.

- A result that does not match the action's `output` schema fails the action.
- An output over 32 KB is replaced by a note of its size **(my call)**.
- Files are never deleted. The bucket is created by `MapleRunner` and outlives it, like the events bucket.

**Reading.** The runs route lists the automation's files, takes its latest 50 runs, and uses DuckDB to put each run together from its records. The run's status comes from `AutomationInstance`, so a failed write cannot leave a finished run looking stuck.

**Its own Lambda.** The runs route gets a separate function in `MapleApi`, read-only on the bucket, so DuckDB's size does not slow sign-in and every other request. The reactor also carries DuckDB, for writing.

Not now: the nightly merge of small files (ADR 0004), and asking questions of the data from chat. Anyone who can see automations can read the log; today that is parents.

## The API

Routes in `apps/functions`, on the existing Lambda (except the runs list, above), following the `TEAM_ROUTES` pattern. Shapes go in `@maple/schema`'s `api/`. All are limited to the caller's household; another household's id answers 404.

| Route | Does | Permission |
| --- | --- | --- |
| `GET /v1/automations` | List, with on/off and the last run's status and time | read |
| `POST /v1/automations` | Save version 1 and switch it on | create |
| `GET /v1/automations/:id` | Name, on/off, config | read |
| `PATCH /v1/automations/:id` | Switch on or off | create |
| `POST /v1/automations/:id/runs` | Run now, even when off | create |
| `GET /v1/automations/:id/runs` | The latest 50 runs, including any in progress, with their actions | read |

"read" and "create" are the existing `read:` and `create:automation@household`. No new permission is added, because roles are stored rows and every household would need updating **(my call)**. On save, the API validates the config again and checks that the author holds each action's own permission.

If switching on fails during a save, the response is still 201, with the automation off and the reason.

**Locally** there is no EventBridge. Saving works and "Run now" runs the real reactor in the API's process through the runner's in-memory adapter, against local Postgres and a local folder of Parquet files. Scheduled times do not fire, and the API logs that on start-up. The API takes "schedules" and "start a run" as two plain functions, so local and AWS differ only in what is passed in.

## The app

**Builder.** Clicking the trigger or an action opens its settings. The form is generated from the Zod schema, using titles and descriptions stored in it, so a library ships no React. It supports text, number, choice, multiple choice, time and time zone; that covers both libraries. An action can be removed from a draft. Problems show on the card they belong to.

**List.** Each automation shows its name, on/off and last run, and links to its page.

**Automation page** (`/automations/$id`):

```
Morning weather                              [ On ]  [ Run now ]
Every day at 8:00 AM, America/Chicago
1. getForecast   Chicago, IL, fahrenheit

Runs
v Sat Dec 12, 8:00 AM     done
    getForecast   done  0.4s
    Chicago, Illinois: high 56°, low 36°, drizzle, 32% chance of rain
> Fri Dec 11, 8:00 AM     failed
```

A run in progress shows its finished actions and the one it is on:

```
v Sat Dec 12, 8:00 AM     running
    getForecast   done  0.4s
    wait          since 8:00 AM
```

An action shows `output.summary` when there is one, with the full output behind a toggle; otherwise the output itself. While a run is in progress the page refreshes every few seconds. Someone without the create permission sees no switch or "Run now".

## Testing

- **Library:** unit tests with recorded Open-Meteo responses; no network in tests.
- **Schema:** trigger settings, required `run`, duplicates, and old configs still valid.
- **Reactor:** existing scenarios also check the records for success, failure, invalid config, a failed write, and replay, and that the earlier records exist while a run is still waiting.
- **Datasets:** write and read back through DuckDB in a temporary folder, including a file with a missing newer column, and the S3 store against a mock.
- **Starter:** off, missing, redelivered, manual.
- **API:** the route table, household limits, each action's permission, and a refused schedule.
- **Infra:** template checks for the group, starter, datasets bucket, runs function and the API's limited permissions.
- **By hand:** build and run the automation locally. After a deploy, confirm a schedule a few minutes ahead fires and appears in the log.

**Check first:** create and delete one throwaway schedule in the project (ask Jordan before doing it). Listing schedule groups works, but creating one is unproven, and AWS's supported-services page names EventBridge without mentioning Scheduler.

This check is the plan's first step. If it fails, stop the schedule work and bring the choice back to Jordan; do not fall back to the poller. The library, log, API and app do not depend on it.

**Check second:** a deployed ARM64 Lambda that writes and reads a Parquet file with DuckDB. The Linux ARM64 library is about 100 MB unpacked, against Lambda's 250 MB limit, and must be bundled for Lambda's platform rather than the machine that builds it. DuckDB 2.0.1 was tried on a Mac on 2026-12-12 (write, then read back); it is untried on Lambda. Ask Jordan before deploying this too.

## Cost

Effectively nothing new: one schedule call, a few Lambda calls and a few durable operations per run, a few small S3 files, and one short Neon wake-up.

## Left to the builder

File layout inside `packages/library`, names of internal functions, how forms map schema types to inputs, loading and empty states, and the order of work. `CLAUDE.md` files, `start-here.md` and `README.md` are updated with the change, and it ships with a changeset.
