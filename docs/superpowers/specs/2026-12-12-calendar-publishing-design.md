# Publishing to iCloud and Skylight: design (deferred)

- **Date:** 2026-12-12
- **Status:** deferred by Jordan (2026-12-12). Not in scope now. Kept so the design is not lost; review it again before building.
- **Answers:** how appointments and day facts in maple reach the family's iCloud calendar, which Skylight follows
- **Related:** `2026-12-11-calendar-event-schema-design.md` and `2026-12-11-day-calendars-design.md`, which this was split out of; ADR 0005 (calendar box, `write_event`)

Which account writes to the calendar is still open (ADR 0005).

## Anti-goals

- Deleting remote events to express a cancellation.
- The calendar credential, or an iCalendar library, in `@maple/library`, which also loads in the browser.

## Design

### 1. What is published

A `CalendarEntry` is all the writer needs to know: `id`, `version`, `title`, `description`, `location`, `url`, `timing` and `status`, as in `AppointmentSchema`. An appointment already is one; a published day fact becomes one (section 5).

### 2. iCalendar mapping (the writer)

One `VEVENT` per `CalendarEntry`, always sent in full (CalDAV has no partial update).

| iCalendar | From |
| --- | --- |
| `UID` | `uidFor(id)` = `<id>@maple`, the same form for appointments and day facts. The UUID is globally unique, so no household domain is needed. |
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

**Cancellation:** a cancelled version is written with `STATUS:CANCELLED` and a bumped `SEQUENCE`. The writer never sends `DELETE` in this slice. **Check first, against a real iCloud calendar:** that iCloud keeps a cancelled event and that Skylight hides it or marks it. If Skylight shows it as a normal event, this rule needs another look.

**Library:** the builder picks between `ical.js` and `ical-generator`. Either must support `VTIMEZONE` generation and correct folding and escaping. No hand-rolled serializer.

### 3. `CalendarLink` (operational state, `@maple/prisma`)

ADR 0004 already names "the link from our appointment to the calendar's own event id" as operational state. One row per published entry per remote calendar. It is keyed by the entry's id, so appointments and day facts are tracked the same way:

```prisma
/// Where a published entry lives on a remote calendar, and which version is there.
/// Operational state: can be rebuilt by re-pushing current versions.
model CalendarLink {
  id                  String    @id @default(dbgenerated("uuidv7()")) @db.Uuid
  householdId         String    @db.Uuid
  /// An appointment's id or a DayPublication's id (day calendars spec). No foreign key: it can be either.
  entryId             String    @db.Uuid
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

  @@unique([entryId, calendarConnector])
  @@index([householdId])
}
```

Push rule for the calendar service:

1. No link → `PUT <collection>/<uid>.ics` with `If-None-Match: *`. Store `href`, the returned `ETag`, and `pushedVersion`.
2. Link and `version > pushedVersion` → `PUT` with `If-Match: <remoteEtag>`. On success, update the ETag and `pushedVersion`.
3. Link and `version <= pushedVersion` → nothing to do (idempotent, so a retried run is safe).
4. `412 Precondition Failed` with no link means an earlier `PUT` landed but its link was never stored: `GET` the object, and adopt it as the link if its `UID` and `SEQUENCE` match; otherwise treat it as below. `412` with a link → someone edited the event on the calendar. Set `remoteChangedAt`, do not overwrite, and emit `Calendar.Event.Conflicted` so the chat can ask a parent (decision 3).

### 4. The calendar service, its action and its events

**The service** is server-side code in its own Lambda. It alone reads the calendar credential, talks CalDAV, and reads and writes `CalendarLink`. It takes an entry id, loads the current version itself, and applies the push rule above. It does not need to know who called it.

**Why not an ordinary library action:** `@maple/library` also loads in the browser, and an action's `run` gets only the triggering event and an idempotency key. It has no credential and no database.

**The action** is `writeCalendarEvent`, in the `calendar` library. The definition holds only its description, params and permission, and is marked `handledByRunner`, like `wait`. The reactor gets a branch that calls the service in a durable step and records its result. It takes no appointment as a param, because params are fixed when the automation is saved; the entry id comes from the triggering event's `data`.

- **Permission:** `update:calendar@household`, added by the event spec.
- **Retries** are safe: the push rule skips a version already pushed.

**Events** are CloudEvents made with `createEvent`. The household is in the envelope (`householdid`), and `data` is:

| Type | `data` | Emitted when |
| --- | --- | --- |
| `Calendar.Event.Written` | `{ entryId, version, calendarConnector, outcome }`, where `outcome` is `created`, `updated` or `unchanged` | After the push |
| `Calendar.Event.Conflicted` | `{ entryId, version, calendarConnector }` | Case 4 above |

**Ids only.** The run log keeps a trigger's data, each action's result and any error for good. So none of them may hold a title, description, location or calendar URL, and the service's error messages follow the same rule. Whoever needs the details looks them up by id, with their own permissions.

`Calendar.Appointment.Confirmed` (event spec) triggers the write. Its `appointmentId` is the entry id. **Open:** it fires only when an appointment becomes confirmed, so a moved time or a cancellation would never reach iCloud or Skylight. This needs the event for every new version that the event spec lists under "Later" before it is built.

### 5. Publishing day facts

Published through the same writer as all-day entries, per calendar and not per member. What is published comes from each calendar's **own** facts that change its default and apply to everyone on it. So a district closure appears once, not once per school, and a sick day or a trip is never published.

Consecutive days with the same label become one entry ("Winter break, Dec 22 – Jan 2"). Each entry is a row with a permanent id:

```prisma
/// A day, or a run of days, we have published. The writer sees it as a CalendarEntry.
model DayPublication {
  /// Becomes the iCalendar UID. Never built from a date, so the dates can move.
  id          String @id @default(dbgenerated("uuidv7()")) @db.Uuid
  householdId String @db.Uuid
  calendarId  String @db.Uuid
  from        String // local date, inclusive
  to          String // local date, inclusive
  label       String
  /// Goes up by one with each change. Becomes SEQUENCE (version - 1).
  version     Int    @default(1)
  status      String // "confirmed" | "cancelled"

  @@index([householdId, calendarId])
}
```

When a calendar's facts change, compare the runs of days it should show with its confirmed rows:

1. Match each run to the row it shares the most days with, preferring the same label. Each row is used at most once.
2. Matched and different: update the row and raise `version`. A break that now starts a day earlier keeps its id, so the same event moves.
3. Matched and the same: nothing to do.
4. A run with no match: a new row.
5. A row with no match, such as a retracted snow day: set `status` to `cancelled` and raise `version`.

Each changed row is then pushed as a `CalendarEntry`: its `id`, `version` and `status`, `title` `<calendar name>: <label>` ("Placeholder Elementary: Half day, out 11:30"), and all-day `timing` from `from` to `to`. `CalendarLink` tracks it by `id`, exactly as it does an appointment.

The flattening into events happens only at this edge. Inside maple, a half day stays a fact about a day.

### 6. Reading external calendars

The house agent will need to answer "what's on Saturday" from the family's existing calendars, which contain recurring events. Those are not appointments and are not stored as versions. The calendar service offers a read that runs a CalDAV `calendar-query` for a time window, expands `RRULE`/`RDATE`/`EXDATE`/`RECURRENCE-ID` overrides with the library, and returns occurrences:

```ts
export const OccurrenceSchema = z.object({
  calendarConnector: z.string(),
  uid: z.string(),
  recurrenceId: LocalDateTimeSchema.or(LocalDateSchema).nullable(),
  title: z.string(),
  timing: z.discriminatedUnion("kind", [AllDayTimingSchema, TimedTimingSchema]),
  location: z.string().nullable(),
  isOurs: z.boolean(), // UID ends with @maple
});
```

This is read-only and needs nothing stored. It is listed here so the shapes line up, and can ship after the writer.

## Decisions for Jordan

1. **How "time TBD" goes onto the calendar.** (a) Write it as all-day with "(time TBD)" appended to the title, and update it when the time arrives (recommended: it shows on Skylight on the right day). (b) Hold it back until a time is known. (c) Write a placeholder time. Not recommended, because it looks real.
2. **A timed event with no end time.** (a) Write it with a 1-hour `DTEND` and add "End time not given" to the description (recommended: most clients render a zero-length event as a sliver or not at all). (b) Omit `DTEND`, which is valid per the RFC.
3. **When a parent edits our event directly on the calendar.** (a) Stop pushing that appointment and ask in the chat whether to keep their edit or ours (recommended). (b) Always overwrite. (c) Always keep theirs and stop tracking.
4. **Where published day facts go.** (a) The family iCloud calendar, alongside appointments. (b) A separate "School days" calendar people can hide (recommended: Skylight can color it differently and it doesn't crowd appointments).

## Tests

In the calendar service (unit, no network):

- `allDay` one day and multi-day produce the exclusive `DTEND` (the Thanksgiving case above).
- Escaping and folding: commas, semicolons, newlines and a long description.
- `toICalendar` output parses back through the library to the same fields (round trip).
- A zone other than `America/Detroit` (e.g. `America/Los_Angeles`) works end to end.

In the calendar service (integration, against a recorded or local CalDAV server such as Radicale):

- Create, update, unchanged (idempotent retry), cancelled, and the `412` conflict path.
- The same paths for a day fact's entry.
- The action's result, its errors and every emitted event contain ids only: no title, description, location or calendar URL.
- `SEQUENCE` = `version - 1`; `UID` is stable across versions.
- Publishing: consecutive same-label days merge into one entry; a retracted deviation becomes a cancelled version.
- Publishing: moving a break's first day keeps its id and raises its version by one, with nothing left over.
- Publishing: splitting a break keeps the id on the larger part and gives the other a new one.
- Publishing: a district closure is published once, not once per school, and a sick day is never published.

## Left to the builder

- What starts a `DayPublication` write. `Calendar.Appointment.Confirmed` starts an appointment's; day publications need their own trigger, probably `Calendar.Day.Changed` from the day calendars spec. Settle it when this is picked up.
- `ical.js` vs `ical-generator` (must generate `VTIMEZONE`).
- How the calendar service is split into functions.
