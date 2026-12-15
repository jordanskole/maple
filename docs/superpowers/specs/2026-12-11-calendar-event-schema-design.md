# Calendar event schema: design

- **Date:** 2026-12-11
- **Status:** draft, revised 2026-12-12 to match `main` and to leave out publishing to outside calendars; approved by Jordan (2026-12-12); brought in line with the plan on 2026-12-14 (see "Changed while planning")
- **Answers:** what shape appointments take in `@maple/schema`
- **Related:** ADR 0004 (core store; "current calendar state" is operational state), `2026-12-12-calendar-publishing-design.md` (iCloud and Skylight, deferred), `2026-12-11-day-calendars-design.md` (facts about days, such as "no school" and "half day", which are not appointments), `2026-12-12-automation-library-design.md` (the event envelope, libraries and the run log this builds on)

## Intent

School mail → extracted dates → a parent approves → the appointment is on maple's own calendar, and automations can react to it. Sending it on to iCloud and Skylight comes later, in its own spec.

**hearth** (`jordanskole/hearth`) is the spike maple grew out of. Maple is the main system: hearth gets ported here over time and will publish to the shapes in this spec, so its concepts inform this design but its data shapes do not bind it (Jordan, 2026-12-12). It extracts appointments from school mail into an append-only version chain, but that shape was built for extraction, not for a calendar: it hardcodes the time zone and encodes "time TBD" as a combination of nullable fields.

This spec defines one calendar event shape in `@maple/schema`, and the events automations can use as triggers.

## Goals

- An `Appointment` Zod schema in `packages/schema/src/calendar/` that is the source of truth for appointments, close to JSCalendar (RFC 8984) and able to become iCalendar (RFC 5545) later without loss.
- Illegal timing states are unrepresentable (no "allDay=false and start=null" conventions).
- Times are stored as wall-clock time plus an IANA time zone. A UTC instant is derived when needed, never the only thing stored.
- The time zone is household configuration, not a constant in code, so a clone in another zone works.
- An appointment has a permanent id and a version number, which is also all a later publisher needs.
- Calendar events can trigger automations.
- Calendar events and action results carry ids, never titles or other details, because the run log keeps them for good.
- A shape that hearth, and anything else that sends maple events, can publish to.

## Non-goals (this pass)

- Porting hearth. That is later work, and it adapts to this spec.
- The way events get in from outside. Maple will eventually expose an MCP server, a REST API, GraphQL, or all three (Jordan, 2026-12-12); each would validate against these schemas.
- Publishing to iCloud or Skylight, and reading outside calendars. Deferred to `2026-12-12-calendar-publishing-design.md`.
- A calendar screen and its API. They come next (see "What comes next").
- Recurrence in our own events. Extracted school dates are one-offs; repeating events the house agent creates come later (see "Later").
- Free/busy, availability, invitations and RSVPs (`ATTENDEE`, `ORGANIZER`, iTIP).
- Tasks. hearth's `TaskVersion` is `VTODO`-shaped and gets its own spec.
- How an approval step works inside an automation. Automations cannot wait for an approval yet.

## Anti-goals

- Storing only UTC instants for timed events. A 9:00 event must stay at 9:00 across a DST change.
- Storing all-day events as midnight-to-midnight timestamps.
- Household- or school-specific enums in the core event shape. They go in a typed extension.
- Deleting an appointment to cancel it. Cancelling is a new version.
- Real family names in fixtures or tests (use the placeholder members).

## Design

### 1. Schema (`packages/schema/src/calendar/event.ts`)

```ts
import { z } from "zod";
import { MemberIdSchema } from "../identity/member.js";
// A local date (2026-12-14) and a local date and time to the minute (2026-12-14T18:30, no offset),
// both checked as real dates, so 2026-02-30 is refused.
import { LocalDateSchema, LocalDateTimeSchema } from "./local-time.js";
// An IANA zone name, e.g. America/Detroit. `isTimeZone` moves to time-zone.ts from `@maple/library` (see below).
import { TimeZoneSchema } from "./time-zone.js";

/** One or more whole days. `endInclusive` is the last day covered (== start for one day). */
export const AllDayTimingSchema = z.strictObject({
  kind: z.literal("allDay"),
  start: LocalDateSchema,
  endInclusive: LocalDateSchema,
});

/** A known start time. `end` null = no end time was given. May cross midnight. */
export const TimedTimingSchema = z.strictObject({
  kind: z.literal("timed"),
  start: LocalDateTimeSchema,
  end: LocalDateTimeSchema.nullable(),
  timeZone: TimeZoneSchema,
});

/** The date is known, the time is not yet ("time TBD"). */
export const TimeTbdTimingSchema = z.strictObject({
  kind: z.literal("timeTbd"),
  date: LocalDateSchema,
  timeZone: TimeZoneSchema,
});

export const TimingSchema = z.discriminatedUnion("kind", [AllDayTimingSchema, TimedTimingSchema, TimeTbdTimingSchema]);

export const SchoolEventExtSchema = z.object({
  // no_school and half_day are not here: they are day facts (day calendars spec).
  kind: z.enum(["event", "conference", "test", "field_trip", "other"]),
  parentAttendance: z.enum(["required", "optional", "none", "unknown"]),
});

export const AppointmentSchema = z.object({
  /** The appointment's permanent id (UUID v7). Never changes. */
  id: z.uuid(),
  /** Version number, starting at 1. */
  version: z.number().int().positive(),
  title: z.string().trim().min(1),
  description: z.string().nullable(),
  location: z.string().nullable(),
  /** Web links only: a `javascript:` link from mail is refused. */
  url: z.url({ protocol: /^https?$/ }).nullable(),
  timing: TimingSchema,
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  /** Members the event is about (the kids, a parent). Not iCalendar attendees. */
  memberIds: z.array(MemberIdSchema),
  /** Typed, namespaced extensions (JSCalendar's vendor properties, done as Zod). */
  extensions: z.object({
    school: SchoolEventExtSchema.optional(),
  }),
});
export type Appointment = z.infer<typeof AppointmentSchema>;
```

Refinements on the schema, beyond the shapes:

- `allDay`: `endInclusive >= start`.
- `timed`: `end`, when set, is after `start`. `start` and `end` must exist in `timeZone`: a wall time inside a spring-forward gap (e.g. 02:30 on the March change in `America/Detroit`) is rejected, not silently shifted. An ambiguous fall-back time resolves to the first (daylight) occurrence, documented in the helper.
- `description` and `title` are plain text. No HTML.

One helper in the same folder: `toUtcRange(timing, householdTimeZone)` for sorting (an all-day event takes the household's zone; the others carry their own) and "what's next" (the idea is hearth's `localToUtc`). Provenance (citations, review answers) stays alongside versions, not inside `Appointment`.

**Shared time zone check:** `@maple/library` has `isTimeZone` in `core/schedule.ts`, and `@maple/schema` cannot import from it. Move the function to `@maple/schema` and have the schedule settings import it. Behaviour does not change.

### 2. For later: how hearth's fields line up

Reference for when hearth is ported and publishes to this shape. Nothing here is built now.

| hearth field | `Appointment` |
| --- | --- |
| `appointmentId` (int) | `id` (UUID v7, new ids; hearth ids are not carried over as keys) |
| `version` | `version` |
| `title`, `description`, `location`, `url` | same |
| `allDay=true`, `startDate`, `endDate` | `timing: { kind: "allDay", start: startDate, endInclusive: endDate ?? startDate }` |
| `allDay=false`, `startsAt` set | `timing: { kind: "timed", start: local(startsAt), end: local(endsAt) or null, timeZone }` |
| `allDay=false`, `startsAt` null, `endDate` null | `timing: { kind: "timeTbd", date: startDate, timeZone }` |
| `allDay=false`, `startsAt` null, `endDate` set | `timing: { kind: "allDay", start: startDate, endInclusive: endDate }`: several days with no time given |
| `status: scheduled` | `status: "confirmed"` |
| `status: cancelled` | `status: "cancelled"` |
| `kind`, `parentAttendance` | `extensions.school` |
| `kind: no_school` or `half_day` | not an appointment: becomes a `DayFact` (day calendars spec) |
| `AppointmentVersionPerson` rows | `memberIds`. hearth's extractor only ever links children, so each one maps to a member. |
| `createdBy`, `createdByPersonId`, `changeNote`, citations | stay on the version record, outside the event shape |

`tentative` has no hearth source. It marks an appointment a parent hasn't approved yet (decision 1).

### 3. The household's time zone

`Household` gains `timeZone String?` (IANA; seeded `America/Detroit` for the placeholder household). Extraction uses it for every new `timed` or `timeTbd` timing, so no code reads a time zone constant.

It is null only for a household that existed before this and has not said. Such a household holds no appointments: adding the first one, or approving the first extracted one, asks for the zone first. Nothing guesses one, because a wrong default would put the calendar in the wrong zone without telling anyone.

### 4. Events and triggers

Calendar events are CloudEvents made with `createEvent`. The household is in the envelope (`householdid`). A new `calendar` library in `@maple/library` defines them with `defineEvent`, so the automation builder offers them as **triggers**. Each joins `libraries` in the change that first emits it, never before: until then a parent could save an automation that can never run. This spec adds one; the day calendars spec adds two more to the same library.

| Type | `data` | Emitted when |
| --- | --- | --- |
| `Calendar.Appointment.Confirmed` | `{ appointmentId, version }` | An appointment becomes confirmed: a parent approves an extracted one, or someone adds one themselves |

**Ids only.** The run log keeps a trigger's data, each action's result and any error for good, so none of them may hold a title, description or location. Whoever needs the details looks them up by id, with their own permissions.

**Permissions:** add `read:calendar@household` and `update:calendar@household` to the catalog. Roles are stored rows, so giving them to existing parents takes a migration as well as the `STARTER_ROLES` change.

**What the runner needs first.** Today only a schedule or "Run now" starts an automation in the deployed app; the poller for other events ships switched off. Calendar triggers do nothing until that changes (decision 3). Two limits remain after that:

- An automation matches on the event's type only. There is no "only for this calendar" setting yet.
- No shipped action can read an appointment or a day by its id yet, so a calendar trigger can start a run but the run cannot use the details.

## Decisions for Jordan

Jordan approved the recommended answers (2026-12-12).

1. **Unapproved appointments.** Recommended: an extracted appointment is stored as `tentative`. Approving it records a new version, `confirmed`. One a person adds in the app is `confirmed` from the start. Either way, becoming confirmed emits `Calendar.Appointment.Confirmed`. Anything that lists appointments shows confirmed ones unless asked for the rest.
2. **Where appointment versions live.** Recommended: Postgres. They are small, heavily linked and read constantly. `open-questions/data-store.md` still has this open, and with no outside calendar, maple's own copy is the only one.
3. **How a calendar event starts an automation.** (a) Whatever emits it starts the matching automations directly, as schedules and "Run now" do (recommended: prompt, and the database sleeps between runs). (b) Turn on the 10-minute poller: up to 10 minutes late, and it keeps Neon awake.

## Tests

In `packages/schema` (unit, no network):

- Each `Timing` variant accepts valid values and rejects mixed ones, such as an all-day event with a time.
- `timed` across the March and November DST changes keeps the wall time; the UTC instant shifts by the hour.
- A spring-forward gap time is rejected; a fall-back ambiguous time resolves as documented.
- `timed` crossing midnight (an overnight field trip) round-trips.
- `isTimeZone` behaves the same for schedules after the move.
- A zone other than `America/Detroit` (e.g. `America/Los_Angeles`) works end to end.
- `Calendar.Appointment.Confirmed` is described as a trigger, and its data holds ids only: other keys are dropped, not refused, so it can gain a field. It joins `libraries` in the change that first emits it.

## Predictions and observations (later; not slice one)

An appointment whose time is still ahead of `now` is a **prediction**: "the concert will be at 6pm." Once `now` passes it, it can become an **observation**: it happened, it started at 6:20, two members went. Calendars never make that crossing; a past event stays phrased as a prediction forever, and nothing records whether it came true. hearth already does this for tasks (`DoneState`: `unknown` → `probably_done` → `done`); appointments have no equivalent.

Shape, when it's worth building:

- **Versions stay predictions.** `Appointment` and its version chain are the plan, revised until the moment passes. Operational state, as now.
- **Settlement is a separate, empirical record.** An `AppointmentOutcome` per appointment, append-only (Parquet under the storage rule): `{ appointmentId, settledVersion, outcome: "happened" | "didnt_happen" | "unknown", actualStart?, actualEnd?, attendedMemberIds, evidence: Citation[], recordedAt }`. Several outcomes may be recorded; the latest wins, like everything else.
- **Crossing `now` is an event.** `Calendar.Appointment.Elapsed { appointmentId, version }`, emitted by a timer when `end` (or the end of the day, for all-day and TBD) has passed with no outcome. Automations settle it from evidence (a follow-up email, a photo's timestamp and place, a phone's location) or ask in the chat ("Did anyone make it to the concert?"), at most once.
- **Three time axes per event:** when it is *about* (timing), when each belief was *recorded* (versions), and whether and how it was *settled* (outcomes).
- **What it buys:** an honest history ("what did we actually do this year?"), and a measure of how reliable each source's predictions are, which can feed the authority ranking in the day calendars spec.

Anti-goal: settling on silence. No evidence and no answer stays `unknown`; it never defaults to `happened`.

## What comes next

In order (Jordan, 2026-12-12):

1. **This spec:** the shapes, the tables and the first trigger.
2. **The calendar screen in maple,** over a Hono API like chat's. This is the pressure test: expect it to change these shapes, so settle them during that step, before real family data builds up.
3. **The outside interfaces** (MCP, REST, GraphQL), once the shapes have held up.

## Later

- Recurrence for events we create: add `recurrence: { rrule: string, exDates: LocalDate[] } | null` to `AppointmentSchema`, with overrides as separate versions keyed by recurrence id. Not needed for school mail.
- `VALARM` reminders, tied to the planned nag levels on tasks.
- Publishing to outside calendars: `2026-12-12-calendar-publishing-design.md`.
- Settings on calendar triggers, such as "only this calendar", and actions that read an appointment or a day by id.
- An outbox for `Calendar.Appointment.Confirmed`, written in the same transaction as the version, before the calendar API installs the trigger. Without it, a crash between the save and the emit loses the event.
- An event for every new version of a confirmed appointment (for example `Calendar.Appointment.Changed`, ids only), so an edit or a cancellation can start an automation. `Calendar.Appointment.Confirmed` fires only when an appointment becomes confirmed. Publishing needs it (publishing spec, section 4).

## Changed while planning (2026-12-14)

The plan (`docs/superpowers/plans/2026-12-12-calendar-event-schema.md`) changed these, and the text above now says the same:

- `Household.timeZone` is nullable, and a household without one holds no appointments until it sets one.
- `url` accepts only `http` and `https`; `title` is trimmed before it is checked.
- `toUtcRange` takes the household's zone as well as the timing, for all-day events.
- Saving refuses an appointment for a household with no zone, so the rule in section 3 is kept by the code, not only by the screen.
- The trigger is described in `@maple/library` but not installed in `libraries` until the calendar API emits it. Until then, an installed trigger would let a parent save an automation that can never run.

## Left to the builder

- Where the server-side calendar code lives.
- The migration adding `Household.timeZone` and the appointment tables follows the repo rule: add-only, compatible with the previous release.
- Order: the chat rooms work is changing `packages/schema`, including the event envelope. Start from `main` once it lands, or stack on it.
