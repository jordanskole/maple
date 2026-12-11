# Calendar event schema: design

- **Date:** 2026-12-11
- **Status:** draft, awaiting Jordan's approval
- **Answers:** what shape appointments take in `@maple/schema`, and how they map to iCalendar for the calendar box's CalDAV writer
- **Related:** ADR 0004 (core store; "current calendar state" is operational state), ADR 0005 (calendar box, `write_event`, Skylight follows the iCloud family calendar), hearth's `AppointmentVersion` (the prior shape being ported), `2026-12-11-day-calendars-design.md` (facts about days, such as "no school" and "half day", which are not appointments)

## Intent

The first slice ends with a CalDAV write: school mail → extracted dates → a parent approves → the event lands on the family calendar, and Skylight shows it. hearth already extracts appointments into an append-only version chain, but that shape was built for extraction, not for a calendar. It hardcodes the time zone, encodes "time TBD" as a combination of nullable fields, uses an inclusive end date where iCalendar uses an exclusive one, and has no link to the event on the remote calendar.

This spec defines one calendar event shape in `@maple/schema`, how hearth's fields map into it, how it maps to iCalendar, and the operational-state table the writer needs.

## Goals

- A `CalendarEvent` Zod schema in `packages/schema/src/calendar/` that is the source of truth for appointments, close to JSCalendar (RFC 8984) and loss-free to iCalendar (RFC 5545).
- Illegal timing states are unrepresentable (no "allDay=false and start=null" conventions).
- Times are stored as wall-clock time plus an IANA time zone. A UTC instant is derived when needed, never the only thing stored.
- The time zone is household configuration, not a constant in code, so a clone in another zone works.
- A stable iCalendar `UID` and `SEQUENCE` come straight from the identity row and version number.
- A `CalendarLink` table so the writer pushes each new version exactly once and notices edits made on the remote side.
- A field-by-field mapping from hearth's `AppointmentVersion`, so the port is mechanical.

## Non-goals (this pass)

- Recurrence in our own events. Extracted school dates are one-offs; repeating events the house agent creates come later (see "Later").
- Storing events read from external calendars as versions. Reading is a query over a window (below).
- Free/busy, availability, invitations and RSVPs (`ATTENDEE`, `ORGANIZER`, iTIP).
- Tasks. hearth's `TaskVersion` is `VTODO`-shaped and gets its own spec.
- Which account writes to the calendar. Still open at Jordan's request (ADR 0005); the writer takes whatever credential the vault holds.
- Where version rows physically live (SQL vs Parquet first). Still open in `open-questions/data-store.md`; this shape works for either.

## Anti-goals

- Storing only UTC instants for timed events. A 9:00 event must stay at 9:00 across a DST change.
- Storing all-day events as midnight-to-midnight timestamps.
- Household- or school-specific enums in the core event shape. They go in a typed extension.
- Deleting remote events to express a cancellation.
- Real family names in fixtures or tests (use the placeholder members).

## Design

### 1. Schema (`packages/schema/src/calendar/event.ts`)

```ts
import { z } from "zod";
import { MemberIdSchema } from "../identity/member.js";

/** A local calendar date, e.g. 2026-12-14. Validated as a real date. */
export const LocalDateSchema = z.iso.date();

/** A local wall-clock date and time to the minute, e.g. 2026-12-14T18:30. No offset. */
export const LocalDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/);

/** An IANA zone name, e.g. America/Detroit. Refined to zones Intl accepts. */
export const TimeZoneSchema = z.string().refine(isIanaZone, "Unknown IANA time zone");

export const TimingSchema = z.discriminatedUnion("kind", [
  /** One or more whole days. `endInclusive` is the last day covered (== start for one day). */
  z.object({
    kind: z.literal("allDay"),
    start: LocalDateSchema,
    endInclusive: LocalDateSchema,
  }),
  /** A known start time. `end` null = no end time was given. May cross midnight. */
  z.object({
    kind: z.literal("timed"),
    start: LocalDateTimeSchema,
    end: LocalDateTimeSchema.nullable(),
    timeZone: TimeZoneSchema,
  }),
  /** The date is known, the time is not yet ("time TBD"). */
  z.object({
    kind: z.literal("timeTbd"),
    date: LocalDateSchema,
    timeZone: TimeZoneSchema,
  }),
]);

export const SchoolEventExtSchema = z.object({
  // no_school and half_day are not here: they are day facts (day calendars spec).
  kind: z.enum(["event", "conference", "test", "field_trip", "other"]),
  parentAttendance: z.enum(["required", "optional", "none", "unknown"]),
});

export const CalendarEventSchema = z.object({
  /** The appointment's identity id (UUID v7). Never changes. */
  appointmentId: z.uuid(),
  /** Version number, starting at 1. Becomes iCalendar SEQUENCE (version - 1). */
  version: z.number().int().positive(),
  title: z.string().min(1),
  description: z.string().nullable(),
  location: z.string().nullable(),
  url: z.url().nullable(),
  timing: TimingSchema,
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  /** Members the event is about (the kids, a parent). Not iCalendar attendees. */
  memberIds: z.array(MemberIdSchema),
  /** Typed, namespaced extensions (JSCalendar's vendor properties, done as Zod). */
  extensions: z.object({
    school: SchoolEventExtSchema.optional(),
  }),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;
```

Refinements on the schema, beyond the shapes:

- `allDay`: `endInclusive >= start`.
- `timed`: `end`, when set, is after `start`. `start` and `end` must exist in `timeZone`: a wall time inside a spring-forward gap (e.g. 02:30 on the March change in `America/Detroit`) is rejected, not silently shifted. An ambiguous fall-back time resolves to the first (daylight) occurrence, documented in the helper.
- `description` and `title` are plain text. No HTML.

Helpers in the same folder: `toUtcRange(event)` for sorting and "what's next" (ports hearth's `localToUtc`), `uidFor(appointmentId)`, and `toICalendar(event, { dtstamp })` (section 3). Provenance (citations, review answers) stays alongside versions, not inside `CalendarEvent`.

### 2. Port from hearth's `AppointmentVersion`

| hearth field | `CalendarEvent` |
| --- | --- |
| `appointmentId` (int) | `appointmentId` (UUID v7, new ids; hearth ids are not carried over as keys) |
| `version` | `version` |
| `title`, `description`, `location`, `url` | same |
| `allDay=true`, `startDate`, `endDate` | `timing: { kind: "allDay", start: startDate, endInclusive: endDate ?? startDate }` |
| `allDay=false`, `startsAt` set | `timing: { kind: "timed", start: local(startsAt), end: local(endsAt) or null, timeZone }` |
| `allDay=false`, `startsAt` null | `timing: { kind: "timeTbd", date: startDate, timeZone }` |
| `status: scheduled` | `status: "confirmed"` |
| `status: cancelled` | `status: "cancelled"` |
| `kind`, `parentAttendance` | `extensions.school` |
| `kind: no_school` or `half_day` | not an appointment: becomes a `DayFact` (day calendars spec) |
| `AppointmentVersionPerson` rows | `memberIds` |
| `createdBy`, `createdByPersonId`, `changeNote`, citations | stay on the version record, outside the event shape |

`tentative` has no hearth source today. It is there for events a parent hasn't approved yet, if the product wants them visible but marked.

### 3. iCalendar mapping (the writer)

One `VEVENT` per appointment, always sent in full (CalDAV has no partial update).

| iCalendar | From |
| --- | --- |
| `UID` | `uidFor(appointmentId)` = `<appointmentId>@maple`. The UUID is globally unique, so no household domain is needed. |
| `SEQUENCE` | `version - 1` |
| `DTSTAMP` | the time of the write, UTC |
| `SUMMARY`, `DESCRIPTION`, `LOCATION`, `URL` | the matching fields (escaped per RFC 5545, lines folded at 75 octets) |
| `STATUS` | `CONFIRMED` / `TENTATIVE` / `CANCELLED` |
| `X-MAPLE-SCHOOL-KIND`, `X-MAPLE-PARENT-ATTENDANCE` | `extensions.school`, when present. Clients ignore them; we can read them back. |

Timing:

- **`allDay`:** `DTSTART;VALUE=DATE:<start>` and `DTEND;VALUE=DATE:<endInclusive + 1 day>`. `DTEND` is exclusive in iCalendar. A Thanksgiving break covering 2026-11-26 and 2026-11-27 is written `DTSTART;VALUE=DATE:20261126` / `DTEND;VALUE=DATE:20261128`. This is the off-by-one the tests pin down.
- **`timed`:** `DTSTART;TZID=<timeZone>:<start>` and, when `end` is set, `DTEND;TZID=<timeZone>:<end>`. A `VTIMEZONE` for the zone is included in the `VCALENDAR` (generated from tz data by the library; iCloud accepts a bare IANA `TZID`, but RFC 5545 requires the component).
- **`timed` with no `end`:** see decision 2 below.
- **`timeTbd`:** see decision 1 below.

**Cancellation:** a cancelled version is written with `STATUS:CANCELLED` and a bumped `SEQUENCE`. The writer never sends `DELETE` in this slice.

**Library:** the builder picks between `ical.js` and `ical-generator`. Either must support `VTIMEZONE` generation and correct folding and escaping. No hand-rolled serializer.

### 4. `CalendarLink` (operational state, `@maple/prisma`)

ADR 0004 already names "the link from our appointment to the calendar's own event id" as operational state. One row per appointment per remote calendar:

```prisma
/// Where an appointment lives on a remote calendar, and which version is there.
/// Operational state: can be rebuilt by re-pushing current versions.
model CalendarLink {
  id                  String    @id @default(dbgenerated("uuidv7()")) @db.Uuid
  householdId         String    @db.Uuid
  appointmentId       String    @db.Uuid
  /// The vault connector the calendar belongs to, e.g. "icloud-family".
  calendarConnector   String
  /// The CalDAV object URL, e.g. <collection>/<uid>.ics.
  remoteHref          String
  /// The server's ETag after our last successful PUT.
  remoteEtag          String
  /// The version we last pushed.
  pushedVersion       Int
  pushedAt            DateTime  @default(now()) @db.Timestamptz(3)
  /// Set when the remote copy changed without us (ETag mismatch).
  remoteChangedAt     DateTime? @db.Timestamptz(3)

  @@unique([appointmentId, calendarConnector])
  @@index([householdId])
}
```

Push rule for the `write_event` action:

1. No link → `PUT <collection>/<uid>.ics` with `If-None-Match: *`. Store `href`, the returned `ETag`, and `pushedVersion`.
2. Link and `version > pushedVersion` → `PUT` with `If-Match: <remoteEtag>`. On success, update the ETag and `pushedVersion`.
3. Link and `version <= pushedVersion` → nothing to do (idempotent, so a retried run is safe).
4. `412 Precondition Failed` → someone edited the event on the calendar. Set `remoteChangedAt`, do not overwrite, and emit an event so the chat can ask a parent (decision 3).

`Household` gains `timeZone String` (IANA; seeded `America/Detroit` for the placeholder household). Extraction uses it for every new `timed` or `timeTbd` timing, so no code reads a time zone constant.

### 5. Events

`Calendar.Event.Written` (ADR 0005) gets a payload:

```ts
{ appointmentId: uuid, version: int, calendarConnector: string, outcome: "created" | "updated" | "unchanged" }
```

And one new event, `Calendar.Event.Conflicted` (`{ appointmentId, version, calendarConnector }`), for case 4 above.

### 6. Reading external calendars

The house agent will need to answer "what's on Saturday" from the family's existing calendars, which contain recurring events. Those are not appointments and are not stored as versions. The calendar box offers a read action that runs a CalDAV `calendar-query` for a time window, expands `RRULE`/`RDATE`/`EXDATE`/`RECURRENCE-ID` overrides with the library, and returns occurrences:

```ts
export const OccurrenceSchema = z.object({
  calendarConnector: z.string(),
  uid: z.string(),
  recurrenceId: LocalDateTimeSchema.or(LocalDateSchema).nullable(),
  title: z.string(),
  timing: TimingSchema.exclude(["timeTbd"]),
  location: z.string().nullable(),
  isOurs: z.boolean(), // UID ends with @maple
});
```

This is read-only and needs nothing stored. It is listed here so the shapes line up, and can ship after the writer.

## Decisions for Jordan

1. **How "time TBD" goes onto the calendar.** (a) Write it as all-day with "(time TBD)" appended to the title, and update it when the time arrives (recommended: it shows on Skylight on the right day). (b) Hold it back until a time is known. (c) Write a placeholder time. Not recommended, because it looks real.
2. **A timed event with no end time.** (a) Write it with a 1-hour `DTEND` and add "End time not given" to the description (recommended: most clients render a zero-length event as a sliver or not at all). (b) Omit `DTEND`, which is valid per the RFC.
3. **When a parent edits our event directly on the calendar.** (a) Stop pushing that appointment and ask in the chat whether to keep their edit or ours (recommended). (b) Always overwrite. (c) Always keep theirs and stop tracking.
4. **Unapproved events.** Should extracted-but-unapproved appointments appear on the calendar as `TENTATIVE`, or only after approval? This spec allows either. The first slice's flow (ADR 0001/0005) implies only after approval.

## Tests

In `packages/schema` (unit, no network):

- Every hearth timing combination in section 2 converts to the right `Timing` variant.
- `allDay` one day and multi-day produce the exclusive `DTEND` (the Thanksgiving case above).
- `timed` across the March and November DST changes keeps the wall time; the UTC instant shifts by the hour.
- A spring-forward gap time is rejected; a fall-back ambiguous time resolves as documented.
- `timed` crossing midnight (an overnight field trip) round-trips.
- `SEQUENCE` = `version - 1`; `UID` is stable across versions.
- Escaping and folding: commas, semicolons, newlines and a long description.
- `toICalendar` output parses back through the library to the same fields (round trip).
- A zone other than `America/Detroit` (e.g. `America/Los_Angeles`) works end to end.

In the calendar box (integration, against a recorded or local CalDAV server such as Radicale):

- Create, update, unchanged (idempotent retry), cancelled, and the `412` conflict path.

## Predictions and observations (later; not slice one)

An appointment whose time is still ahead of `now` is a **prediction**: "the concert will be at 6pm." Once `now` passes it, it can become an **observation**: it happened, it started at 6:20, two members went. Calendars never make that crossing; a past event stays phrased as a prediction forever, and nothing records whether it came true. hearth already does this for tasks (`DoneState`: `unknown` → `probably_done` → `done`); appointments have no equivalent.

Shape, when it's worth building:

- **Versions stay predictions.** `CalendarEvent` and its version chain are the plan, revised until the moment passes. Operational state, as now.
- **Settlement is a separate, empirical record.** An `AppointmentOutcome` per appointment, append-only (Parquet under the storage rule): `{ appointmentId, settledVersion, outcome: "happened" | "didnt_happen" | "unknown", actualStart?, actualEnd?, attendedMemberIds, evidence: Citation[], recordedAt }`. Several outcomes may be recorded; the latest wins, like everything else.
- **Crossing `now` is an event.** `Calendar.Event.Elapsed { appointmentId, version }`, emitted by a timer when `end` (or the end of the day, for all-day and TBD) has passed with no outcome. Automations settle it from evidence (a follow-up email, a photo's timestamp and place, a phone's location) or ask in the chat ("Did anyone make it to the concert?"), at most once.
- **Three time axes per event:** when it is *about* (timing), when each belief was *recorded* (versions), and whether and how it was *settled* (outcomes).
- **What it buys:** an honest history ("what did we actually do this year?"), and a measure of how reliable each source's predictions are, which can feed the authority ranking in the day calendars spec.

Anti-goal: settling on silence. No evidence and no answer stays `unknown`; it never defaults to `happened`.

## Later

- Recurrence for events we create: add `recurrence: { rrule: string, exDates: LocalDate[] } | null` to `CalendarEventSchema`, with overrides as separate versions keyed by recurrence id. Not needed for school mail.
- `VALARM` reminders, tied to the planned nag levels on tasks.
- Writing to more than one calendar (a kid's own calendar) is already supported by `calendarConnector` in the link key.

## Left to the builder

- `ical.js` vs `ical-generator` (must generate `VTIMEZONE`).
- Where `isIanaZone` lives and how it validates (`Intl.supportedValuesOf("timeZone")` vs a try/catch on `DateTimeFormat`).
- The migration adding `Household.timeZone` and `CalendarLink` follows the repo rule: add-only, compatible with the previous release.
