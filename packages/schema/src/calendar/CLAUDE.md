# Calendar

- **Wall-clock time plus a zone, never only UTC.** A time is stored as the clock on the wall (`2026-12-18T18:00`) and an IANA zone, so a rule change or a clock change never moves it. `localToUtc` (`local-time.ts`) turns one into an instant: a time the clock skips gives null and is refused by the shape; a time it repeats means the first. Turn to UTC only to sort or compare (`toUtcRange`).
- **Three kinds of timing** (`event.ts`): `allDay` (whole days, `endInclusive` the last, in the household's zone), `timed` (a start, maybe an end, its own zone; it may cross midnight) and `timeTbd` (the date is known, the time is not). Each is a strict object, so one kind's fields can't ride along on another. A timing never gains a field: a new need is a new `kind`. The appointment and its extensions are not strict, so a key added later is dropped by older readers instead of refused.
- **Appointments are versioned.** A change, a cancellation (`status: "cancelled"`) or approving an extracted one (`tentative` to `confirmed`) is a new version; nothing is edited in place. The current state is the highest version.
- **"No school" and half days are not appointments.** They are facts about days (day calendars spec), so `SchoolEventExtSchema` has no kind for them.
- **Events carry ids only.** The run log keeps a trigger's data for good, so no title, description or location goes in an event. A consumer reads the appointment by id.
- **Links** are `http` or `https` only, and titles are trimmed. Title, description and location are plain text.
