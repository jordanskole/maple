# Calendar Event Schema Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Maple can store, change and list a household's appointments in one well-defined shape, ready for the calendar screen to be built on.

**Architecture:** The appointment shape, its time rules and its event live in `packages/schema/src/calendar/`. `@maple/prisma` keeps an identity row per appointment and an append-only chain of versions; the current state is the highest version. `@maple/library` describes `Calendar.Appointment.Confirmed` as a trigger.

**Tech Stack:** TypeScript 6, Node 24, Zod 4, Prisma 7, Postgres 18, Vitest 5. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-11-calendar-event-schema-design.md`

## Global Constraints

- Chat is on `main` (released in #79). It changed `schema.prisma`, `cloud-event.ts`, `seed.ts` and `aws-deps.ts`, which this plan also changes: rebase onto `origin/main` and check them before starting.
- Work in this worktree. Run `npm ci`, and copy `.env.example` to `.env`. Integration tests need `npm run db:up` and `npm run db:migrate`.
- Stack (`gh stack`), one PR per row, no merge commits: this branch (specs and plan) → `feat/calendar-1-time` (Tasks 1–3: helpers, the appointment shape, ranges) → `feat/calendar-2-contracts` (Task 4: the event and the permissions, the parts that are hard to change later) → `feat/calendar-3-prisma` (Tasks 5–7, with the household's zone) → `feat/calendar-4-library` (Task 8). Add a changeset to each code PR. Do not push or open a PR without Jordan's say-so.
- `@maple/schema`: pure TypeScript and Zod, runs in the browser. `@maple/library` imports only `@maple/schema` and `zod`.
- No new `unknown` or `any`. Stored JSON goes through a Zod schema where it is read.
- Migrations only add, and the previous release must keep working on them.
- Nothing that reaches an event or a log holds a title, description or location: ids only.
- Placeholder names only.
- Checks: `npm run build|test|typecheck|lint -w <package>`. Rebuild `@maple/schema` after changing its exports.

**Out of scope:** API routes and shapes, any screen, citations, extraction, day calendars, outside publishing, and starting automations from calendar events.

**Changes made to the spec while planning** (the spec now says the same, under "Changed while planning"):
- Task 8 describes the trigger but does not add it to `libraries`. Nothing emits the event until the calendar API exists, and an installed trigger would let a parent save an automation that can never run. Installing it is one line, in the same change that emits it.
- `Household.timeZone` is nullable, for households that existed before this. A household with no zone holds no appointments: adding the first one asks for the zone, so nothing calls `toUtcRange` without one.
- `url` accepts only `http` and `https`, and `title` is trimmed before it is checked.

## Review Focus

1. **Two parents edit the same appointment at once:** the second is told it changed, and neither edit is silently lost. (Task 6)
2. **An appointment is moved to another week:** it shows only on its new date, though its old version still has the old one. (Task 7)
3. **An event that ends at midnight:** it does not also show on the next day. (Task 3)
4. **A link that is not a web address** (`javascript:…`), arriving from mail: refused. (Task 2)
5. **One stored appointment cannot be read:** the rest of the calendar still loads. (Task 7)

## File map

| Path | Responsibility |
| --- | --- |
| `packages/schema/src/calendar/time-zone.ts` | `isTimeZone`, `TimeZoneSchema` |
| `packages/schema/src/calendar/local-time.ts` | Local dates and times, and turning them into instants |
| `packages/schema/src/calendar/event.ts` | `TimingSchema`, `AppointmentSchema` |
| `packages/schema/src/calendar/range.ts` | `toUtcRange`, `timingDates` |
| `packages/schema/src/calendar/confirmed.ts` | The `Calendar.Appointment.Confirmed` event |
| `packages/schema/src/calendar/{index.ts,CLAUDE.md}` | Exports; rules for the folder |
| `packages/prisma/src/appointments.ts` | Save, find and list appointments |
| `packages/library/src/calendar/index.ts` | The trigger's definition |

Tests sit beside each file as `<name>.test.ts`, or `<name>.int.test.ts` when they need Postgres.

---

### Task 1: Time zones and local times

**Files:**
- Create: `packages/schema/src/calendar/{time-zone,local-time,index}.ts`, `time-zone.test.ts`, `local-time.test.ts`
- Modify: `packages/schema/src/index.ts`, `packages/library/src/core/schedule.ts`

**Interfaces — Produces:**
- `isTimeZone(name: string): boolean`, `TimeZoneSchema` (message `"Choose a time zone"`)
- `LocalDateSchema` (`z.iso.date()`), `LocalDateTimeSchema` (to the minute, no offset)
- `localToUtc(local: string, timeZone: string): Date | null`: null when the clock skips that time; the first of two when it repeats
- `startOfLocalDay(date: string, timeZone: string): Date`
- `addDays(date: string, days: number): string`

- [ ] **Step 1: Write the failing tests**

```ts
// time-zone.test.ts
it.each(["America/Detroit", "UTC", "Asia/Kolkata"])("takes %s", (z) => expect(isTimeZone(z)).toBe(true));
it.each(["", "Mars/Base", "+05:00"])("refuses %j", (z) => expect(isTimeZone(z)).toBe(false));

// local-time.test.ts
it.each(["2026-12-14T18:30", "2028-02-29T00:00"])("takes %s", (v) => expect(LocalDateTimeSchema.safeParse(v).success).toBe(true));
it.each(["2026-02-30T10:00", "2026-12-14T24:00", "2026-12-14 18:30", "2026-12-14T18:30Z", "2026-12-14T18:30:00"])(
  "refuses %s", (v) => expect(LocalDateTimeSchema.safeParse(v).success).toBe(false));

it.each([
  ["2026-03-07T09:00", "America/Detroit", "2026-03-07T14:00:00.000Z"], // the day before the spring change
  ["2026-03-08T09:00", "America/Detroit", "2026-03-08T13:00:00.000Z"], // same wall time, an hour earlier in UTC
  ["2026-11-01T01:30", "America/Detroit", "2026-11-01T05:30:00.000Z"], // happens twice: the first
  ["2026-11-01T09:00", "America/Detroit", "2026-11-01T14:00:00.000Z"],
  ["2026-12-14T18:30", "America/Los_Angeles", "2026-12-15T02:30:00.000Z"],
])("%s in %s is %s", (local, zone, utc) => expect(localToUtc(local, zone)?.toISOString()).toBe(utc));
it("has no instant for a skipped time", () => expect(localToUtc("2026-03-08T02:30", "America/Detroit")).toBeNull());

it("starts a day at midnight, or at 1:00 where the clock skips midnight", () => {
  expect(startOfLocalDay("2026-03-08", "America/Detroit").toISOString()).toBe("2026-03-08T05:00:00.000Z");
  expect(startOfLocalDay("2026-09-06", "America/Santiago").toISOString()).toBe("2026-09-06T04:00:00.000Z");
});
it("adds days across a month and a clock change", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2026-03-08", -1)).toBe("2026-03-07");
});
```

- [ ] **Step 2: Run** `npm test -w @maple/schema`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** Move `isTimeZone` from `schedule.ts` with its comment. `LocalDateTimeSchema` is the spec's pattern plus a check that the date part is real. The conversion, checked with a prototype on 2026-12-12:

```ts
const DAY = 86_400_000;
/** The wall clock in `timeZone` at that instant, read as if it were UTC. */
function wallClock(ms: number, timeZone: string): number; // Intl.DateTimeFormat formatToParts, hourCycle "h23"

// localToUtc: the offsets a day either side cover both sides of a clock change.
const guess = Date.parse(`${local}:00Z`);
const found = [guess - DAY, guess + DAY]
  .map((near) => guess - (wallClock(near, timeZone) - near))
  .filter((ms) => wallClock(ms, timeZone) === guess);
// none: skipped. Otherwise the earliest.

// startOfLocalDay: localToUtc at T00:00, or, when skipped, guess minus the offset a day before.
```

- [ ] **Step 4: Use it in the schedule.** In `schedule.ts`, delete `isTimeZone` and set `timeZone: TimeZoneSchema.meta({ title: "Time zone", input: "timeZone" })`.
- [ ] **Step 5: Run** `npm run build -w @maple/schema && npm test -w @maple/schema && npm test -w @maple/library && npm test -w @maple/web`. Expected: PASS, with no change to the schedule or form tests.
- [ ] **Step 6: Commit** `feat(schema): time zones and local times`

### Task 2: The appointment shape

**Files:**
- Create: `packages/schema/src/calendar/event.ts`, `event.test.ts`, `CLAUDE.md`
- Modify: `packages/schema/CLAUDE.md`, `.claude/rules/start-here.md` (a `calendar/` row in each table)

**Interfaces:**
- Consumes: Task 1; `MemberIdSchema`
- Produces: `AllDayTimingSchema`, `TimedTimingSchema`, `TimeTbdTimingSchema`, `TimingSchema`, `SchoolEventExtSchema`, `AppointmentExtensionsSchema`, `AppointmentStatusSchema`, `AppointmentSchema`, `AppointmentContentSchema` (an `Appointment` without `id` and `version`), and the types `Timing`, `AppointmentStatus`, `Appointment`, `AppointmentContent`

- [ ] **Step 1: Write the failing tests**, with `const zone = "America/Detroit"`

```ts
const timed = { kind: "timed", start: "2026-12-18T18:00", end: "2026-12-18T19:30", timeZone: zone };
it.each([
  { kind: "allDay", start: "2026-11-26", endInclusive: "2026-11-27" },
  { kind: "allDay", start: "2026-11-26", endInclusive: "2026-11-26" },
  timed,
  { ...timed, end: null },
  { ...timed, start: "2026-12-18T20:00", end: "2026-12-19T09:00" }, // an overnight field trip
  { kind: "timeTbd", date: "2026-12-18", timeZone: zone },
])("takes %j", (t) => expect(TimingSchema.parse(t)).toEqual(t));

it.each([
  { kind: "allDay", start: "2026-11-27", endInclusive: "2026-11-26" },
  { kind: "allDay", start: "2026-11-26T09:00", endInclusive: "2026-11-26" },
  { kind: "allDay", start: "2026-11-26", endInclusive: "2026-11-26", timeZone: zone }, // a mix of two kinds
  { ...timed, end: timed.start },
  { ...timed, timeZone: "Mars/Base" },
  { ...timed, start: "2026-03-08T02:30", end: null }, // skipped by the clock change
  { ...timed, start: "2026-03-08T01:00", end: "2026-03-08T02:30" },
])("refuses %j", (t) => expect(TimingSchema.safeParse(t).success).toBe(false));

it.each(["javascript:alert(1)", "not a link"])("refuses the link %s", (url) =>
  expect(AppointmentContentSchema.safeParse({ ...concert, url }).success).toBe(false));
it("refuses a blank title", () => expect(AppointmentContentSchema.safeParse({ ...concert, title: "  " }).success).toBe(false));
it("leaves no-school days to day facts", () =>
  expect(SchoolEventExtSchema.safeParse({ kind: "no_school", parentAttendance: "none" }).success).toBe(false));
```

`concert` is a valid `AppointmentContent`: "Winter concert", `timed`, `confirmed`, one placeholder kid, `https://school.example/concert`, a school extension of `event` and `required`.

- [ ] **Step 2: Run** `npm test -w @maple/schema`. Expected: FAIL.
- [ ] **Step 3: Implement the spec's section 1**, with these additions: timing variants are `z.strictObject`; `title` is trimmed before `min(1)`; `url` is `z.url({ protocol: /^https?$/ })`; a skipped start or end gives the issue `"The clock skips this time that day"` on its own field.
- [ ] **Step 4: Write `calendar/CLAUDE.md`:** wall-clock time plus zone, never only UTC; the three timing kinds; cancelling is a new version; "no school" is a day fact; events carry ids only.
- [ ] **Step 5: Run the tests.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(schema): the appointment shape`

### Task 3: When an appointment is

**Files:** Create `packages/schema/src/calendar/range.ts`, `range.test.ts`

**Interfaces — Produces:**
- `toUtcRange(timing: Timing, householdTimeZone: string): { start: Date; end: Date }`. `end` is exclusive. An all-day event uses the household's zone, the others their own; a timed event with no end has `end` equal to `start` (on purpose: the deferred publishing spec writes a one-hour `DTEND` for outside calendars only, and the calendar screen shows no end). A consumer that tests overlap must treat such an instant as inside a range when `rangeStart <= start < rangeEnd`; the strict `end > rangeStart` test never matches it. Say so in the function's comment; `timeTbd` covers its whole day.
- `timingDates(timing: Timing): { start: string; end: string }`: the first and last local dates it touches

- [ ] **Step 1: Write the failing tests**

```ts
it("covers a whole day, 23 hours long on the spring change", () =>
  expect(toUtcRange({ kind: "allDay", start: "2026-03-08", endInclusive: "2026-03-08" }, "America/Detroit")).toEqual({
    start: new Date("2026-03-08T05:00:00Z"), end: new Date("2026-03-09T04:00:00Z") }));
it("uses the event's own zone, not the household's", () =>
  expect(toUtcRange({ kind: "timed", start: "2026-12-14T18:30", end: null, timeZone: "America/Los_Angeles" }, "America/Detroit")).toEqual({
    start: new Date("2026-12-15T02:30:00Z"), end: new Date("2026-12-15T02:30:00Z") }));

const dates = (start: string, end: string | null) => timingDates({ kind: "timed", start, end, timeZone: "America/Detroit" });
it("ends on the last day it touches", () => {
  expect(dates("2026-12-18T20:00", "2026-12-19T09:00")).toEqual({ start: "2026-12-18", end: "2026-12-19" });
  expect(dates("2026-12-18T20:00", "2026-12-19T00:00")).toEqual({ start: "2026-12-18", end: "2026-12-18" });
  expect(dates("2026-12-18T20:00", null)).toEqual({ start: "2026-12-18", end: "2026-12-18" });
});
```

Also assert `timingDates` for a two-day `allDay` and a `timeTbd`.

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** with Task 1's helpers. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(schema): when an appointment is`

### Task 4: The event and the permissions

**Files:**
- Create: `packages/schema/src/calendar/confirmed.ts`, `confirmed.test.ts`
- Modify: `packages/schema/src/identity/permissions.ts`, `roles.test.ts`

**Interfaces — Produces:**
- `APPOINTMENT_CONFIRMED = "Calendar.Appointment.Confirmed"`; `AppointmentConfirmedDataSchema`, a plain (not strict) object `{ appointmentId: uuid, version: positive int }`: extra keys are dropped
- `createAppointmentConfirmed(ref: { householdId: string; principalId: string; at: Date }, data: AppointmentConfirmedData): CloudEvent`
- `PERMISSIONS.READ_CALENDAR_HOUSEHOLD` = `"read:calendar@household"`, "See the household's calendar."; `PERMISSIONS.UPDATE_CALENDAR_HOUSEHOLD` = `"update:calendar@household"`, "Add, change and cancel things on the household's calendar."

- [ ] **Step 1: Write the failing tests**

```ts
it("is a CloudEvent that says which appointment, and nothing about it", () =>
  expect(createAppointmentConfirmed({ householdId, principalId, at: new Date("2026-12-12T14:00:00Z") }, { appointmentId, version: 2 })).toEqual({
    specversion: "1.0", datacontenttype: "application/json", scope: "household",
    id: `${appointmentId}-confirmed-2`, // the same version always gives the same id, so a repeat starts no second run
    source: `/households/${householdId}/appointments/${appointmentId}`,
    type: "Calendar.Appointment.Confirmed", subject: appointmentId, time: "2026-12-12T14:00:00.000Z",
    householdid: householdId, principalid: principalId, data: { appointmentId, version: 2 } }));
it("drops anything but ids", () =>
  expect(AppointmentConfirmedDataSchema.parse({ appointmentId, version: 2, title: "Concert" })).toEqual({ appointmentId, version: 2 }));
```

In `roles.test.ts`, add both permissions to the pinned catalog. The existing tests then check that parents get them, kids do not, and each has a description.

`createEvent` accepts this id: `CloudEventSchema.id` is any non-empty string, not a UUID.

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** the tests, typecheck and lint for `@maple/schema`, and the tests for `@maple/functions` and `@maple/web`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(schema): the calendar's event and permissions`, with a changeset.

### Task 5: Tables, the household's time zone, and existing parents

**Files:**
- Modify: `packages/schema/src/identity/{member,fixtures,fixtures.test}.ts`, `packages/prisma/prisma/schema.prisma`, `packages/prisma/src/seed.ts`, `packages/prisma/CLAUDE.md`, `packages/identity/src/aws/{accounts,accounts.test}.ts`, `packages/identity/scripts/{aws-deps,add-member}.ts`, `packages/identity/CLAUDE.md`
- Create: the `appointments` migration, `packages/prisma/src/appointments-migration.int.test.ts`

**Interfaces — Produces:** the models below; `Household.timeZone` as `String?` in the database and `TimeZoneSchema.nullable()` in `HouseholdSchema`.

- [ ] **Step 1: Add the models**, with the matching relations on `Household`, `Principal` and `Member`

```prisma
enum AppointmentStatus { confirmed tentative cancelled }

// An appointment's identity. What it says is in its versions; the current state is the highest one.
model Appointment {
  id          String @id @default(dbgenerated("uuidv7()")) @db.Uuid
  householdId String @db.Uuid
  createdAt   DateTime @default(now())
  versions    AppointmentVersion[]
  @@index([householdId])
}

// Immutable once written. `timing` and `extensions` are checked with @maple/schema before they are stored.
model AppointmentVersion {
  id            String @id @default(dbgenerated("uuidv7()")) @db.Uuid
  appointmentId String @db.Uuid
  version       Int
  title         String
  description   String?
  location      String?
  url           String?
  status        AppointmentStatus
  timing        Json
  // The first and last local dates `timing` touches, so a range can be looked up.
  startDate     DateTime @db.Date
  endDate       DateTime @db.Date
  extensions    Json
  createdById   String @db.Uuid // a Principal
  changeNote    String?
  createdAt     DateTime @default(now())
  members       AppointmentVersionMember[]
  @@unique([appointmentId, version])
  @@index([startDate, endDate])
}

// Who an appointment is about.
model AppointmentVersionMember {
  versionId String @db.Uuid
  memberId  String @db.Uuid
  @@id([versionId, memberId])
  @@index([memberId])
}
```

`Household` gains `timeZone String?`. **Null means nobody has said**, for a household that existed before this. A default would put someone's calendar in the wrong zone without telling them; the calendar screen will ask.

- [ ] **Step 2: Create the migration** with `npx prisma migrate dev --create-only --name appointments` in `packages/prisma`, then append:

```sql
-- Parents in existing households get the calendar. New households get it from STARTER_ROLES.
UPDATE "Role" SET "permissions" = "permissions" || ARRAY(
  SELECT p FROM unnest(ARRAY['read:calendar@household', 'update:calendar@household']) AS p WHERE NOT p = ANY("permissions"))
WHERE "name" = 'parent';
```

Start the file with a comment, as the `rooms` migration does, saying why the previous release keeps working.

- [ ] **Step 3: Write the migration test** on the pattern of `rooms-migration.int.test.ts`. It asserts: a parent role gains both permissions and keeps its own; one that already held `read:calendar@household` holds it once; a kid role and a role named "sitter" are unchanged; an existing household's `timeZone` is null. Only roles named `parent` gain the permissions. That is an accepted gap: nothing can rename or add a role yet, so every household still has one named `parent`.
- [ ] **Step 4: The time zone.** `HouseholdSchema` gains `timeZone: TimeZoneSchema.nullable()`, and `PLACEHOLDER_HOUSEHOLD` uses `"America/Detroit"`. These land with the column, not in a schema PR before it: `seed.ts` and `apps/durable-functions/scripts/seed-test-automations.ts` pass `PLACEHOLDER_HOUSEHOLD` whole as Prisma `create` data, so a field without its column fails that PR's CI. In `fixtures.test.ts`, assert that `HouseholdSchema` accepts a null `timeZone` and refuses `"Mars/Base"`. Run the typecheck for every workspace that imports `PLACEHOLDER_HOUSEHOLD`. The seed writes the zone on create and on update. `add-member` takes `--time-zone <IANA name>`: required with `--new-household`, refused with `--household`, and checked with `TimeZoneSchema` before anything is created. Add a test in `accounts.test.ts` for each of those three rules, and update the command in `packages/identity/CLAUDE.md`.
- [ ] **Step 5: Run** `npm run db:migrate && npm run db:seed` twice, then the tests for `@maple/prisma` and `@maple/identity`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(prisma): appointment tables and the household's time zone`

### Task 6: Save an appointment

**Files:** Create `packages/prisma/src/appointments.ts`, `appointments.int.test.ts`; modify `packages/prisma/src/index.ts`, `packages/prisma/CLAUDE.md`

**Interfaces — Produces:**

```ts
export class AppointmentConflict extends Error {} // someone saved a newer version first
export class HouseholdNeedsTimeZone extends Error {} // the household has no zone yet, so it can hold no appointments
export type SaveAppointment = {
  householdId: string;
  createdById: string;
  content: AppointmentContent;
  changeNote?: string;
  /** Leave out to add one. To change one, say which version the change was made from. */
  change?: { id: string; fromVersion: number };
};
/** `becameConfirmed` is true when this version is confirmed and the one before it, if any, was not. */
export function saveAppointment(prisma: PrismaClient, input: SaveAppointment): Promise<{ appointment: Appointment; becameConfirmed: boolean }>;
export function findAppointment(prisma: PrismaClient, householdId: string, id: string): Promise<Appointment | null>;
```

The caller checks permissions, and emits `Calendar.Appointment.Confirmed` when `becameConfirmed` is true. **Accepted gap for this slice:** the save and the emit are not one step, so a crash between them loses the event, and nothing can recompute `becameConfirmed` later. Nothing emits it yet. Before the calendar API installs the trigger, give the emit something to retry from: an outbox row written in the save's transaction, read by a sender that uses the event's fixed id.

- [ ] **Step 1: Write the failing tests**, each in a household of its own, deleted afterwards as in `rooms.int.test.ts`
  - Adding "Winter concert" returns version 1, and `findAppointment` returns an equal object.
  - Changing it from version 1 gives version 2; version 1's row is unchanged.
  - `becameConfirmed`: new `confirmed` → true; new `tentative` → false; `tentative` → `confirmed` → true; `confirmed` → `confirmed` → false; `cancelled` → `confirmed` → true.
  - Two changes from version 1 run with `Promise.allSettled`: one is fulfilled, the other rejects with `AppointmentConflict`, and there are two versions.
  - A member, a creator or an appointment id from another household: throws, and nothing is written. `findAppointment` with another household's id gives null.
  - A member listed twice is stored once.
  - Invalid content (`end` before `start`) throws, and nothing is written.
  - A household whose `timeZone` is null: adding rejects with `HouseholdNeedsTimeZone`, and nothing is written.
- [ ] **Step 2: Run** `npm test -w @maple/prisma`. Expected: FAIL.
- [ ] **Step 3: Implement.** Parse `content` first. In one transaction, read the household and refuse a null `timeZone`; lock the `Appointment` row with `SELECT … FOR UPDATE` filtered by household, so changes to one appointment take turns; then compare the latest version with `fromVersion`. `startDate` and `endDate` come from `timingDates`. Rows are read back through `AppointmentSchema`.
- [ ] **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(prisma): save appointments as versions`

### Task 7: List appointments

**Files:** Modify `packages/prisma/src/appointments.ts`, `appointments.int.test.ts`

**Interfaces — Produces:**

```ts
/** Current versions touching `from`–`to` (local dates, inclusive). Confirmed ones only, unless `statuses` says otherwise. */
export function listAppointments(
  prisma: PrismaClient, householdId: string,
  range: { from: string; to: string; statuses?: readonly AppointmentStatus[] },
): Promise<Appointment[]>;
```

- [ ] **Step 1: Write the failing tests**
  - A break from Dec 22 to Jan 2 is in a list of Dec 28–Dec 29, and not in one of Jan 3–Jan 9.
  - An appointment moved from Dec 14 to Dec 21 is missing from Dec 14 and present on Dec 21.
  - A tentative and a cancelled one are left out by default; `statuses: ["tentative"]` gives only the tentative one.
  - On one day, the order is all-day and time-TBD first, then by start time, then by title.
  - Another household's appointments are never listed.
  - With one version's `timing` overwritten by `{}` in SQL, the others are still listed, and `console.warn` is called once with that appointment's id and not its title.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Find appointments with any version in the range, take each one's latest version, then check the range and status again on that. Sort by `start` or `date` as text, then by title.
- [ ] **Step 4: Run** the tests, typecheck and lint for `@maple/prisma`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(prisma): list appointments by date`, with a changeset.

### Task 8: The trigger

**Files:** Create `packages/library/src/calendar/index.ts`, `index.test.ts`; modify `packages/library/src/index.ts`, `packages/library/CLAUDE.md`

**Interfaces — Produces:** `appointmentConfirmed` (an `EventDef`) and `calendar: Library`, both exported from `@maple/library`

- [ ] **Step 1: Write the failing test**

```ts
it("describes the trigger", () => {
  expect(appointmentConfirmed.type).toBe(APPOINTMENT_CONFIRMED);
  expect(appointmentConfirmed.data).toBe(AppointmentConfirmedDataSchema);
  expect(createRegistries([...libraries, calendar]).events.has(APPOINTMENT_CONFIRMED)).toBe(true);
});
// `registries` is the one `packages/library/src/index.ts` exports, built from `libraries`.
it("is not offered until something emits it", () => expect(registries.events.has(APPOINTMENT_CONFIRMED)).toBe(false));
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with `defineEvent`, no settings, no actions, and the description "When an appointment is confirmed: a parent approves one, or someone adds one." In `packages/library/CLAUDE.md`, say that `calendar` is added to `libraries` in the change that first emits the event.
- [ ] **Step 4: Run everything:** `npm run lint && npm run typecheck && npm test && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(library): describe the appointment trigger`, with a changeset.
