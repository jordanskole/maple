# One unreadable appointment no longer blanks the calendar

Written 2026-12-18, for Jordan's approval. This is a small change and a calendar follow-up, promised on PR 93.

## Why

A phone, a kiosk or an old browser can carry older time zone data than the server. The server checks each zone name when an appointment is saved, so a zone added recently saves fine. An older device then can't read that appointment. `AppointmentListResponseSchema` checks the list as one unit, so that one appointment fails the whole list, and the agenda page shows an error instead of the day. A later writer that adds a new timing `kind` (repeats, say) would break older readers in the same way. This has to be settled before mobile or a kiosk reads the calendar.

## Goals

- A device reads every appointment it can, and leaves out any it can't.
- When it leaves any out, the page says so, and says that updating the app fixes it.
- Covers any reason an appointment fails to parse: an unknown zone, a new timing kind, a new status.

## Non-goals

- Showing an appointment the device can't read at a guessed time. Jordan chose against this: a time hours off that no one notices is worse than a gap the page explains.
- The single-appointment read (`useAppointment`). An appointment is only opened from the list, so one this device can't read is not offered. If another device saves a version this one can't read after the list loaded, the dialog shows an error; that is narrow and blanks nothing.
- The household's own zone. `timeZone` is a plain string in the response, so a zone this device's data lacks passes the parse and still breaks the page when `agendaDays` uses it. That is a follow-up: it needs its own design for what the page shows.
- The server. It checks every zone it saves, and server updates only add zones.

## Approaches

1. **Skip and say so** (chosen). Parse each appointment on its own. Leave out the ones that fail, and note that some were left out.
2. **Lenient zone on read.** Accept any zone name and place it on the household's clock. Rejected: it can show a wrong time, and it doesn't cover a new timing kind.

## Design

- **`@maple/schema`, `api/calendar.ts`:** the wire shape and the server's `AppointmentListResponse` type stay as they are. Add `AppointmentListReadSchema` for clients. It parses each element of `appointments` with `AppointmentSchema`, keeps the ones that pass, and adds `unreadable: boolean`, true when any failed. Its type is `AppointmentListRead`. A `timeZone` that isn't a string or null, malformed `members`, or an `appointments` that isn't a list still fail the whole response, as they do now: those mean a broken API, not a newer writer. Any appointment that fails `AppointmentSchema`, for whatever reason, is left out.
- **`@maple/calendar`:** `useAppointments` parses with `AppointmentListReadSchema` and returns `AppointmentListRead`.
- **Web agenda (`CalendarPage.tsx`, `AgendaPage`):** when `unreadable` is true, show a muted line above that page's days: "Some appointments can't be shown on this device. Update the app to see them." This line also replaces "Nothing on …" when every appointment on the page failed.
- **No count.** An appointment that spans two agenda pages is listed on both, and an unreadable one has no trusted id to dedupe on, so a count could be wrong. The line says "some".

## Left to the builder

- How the schema keeps the passing elements (for example, `z.array` of a Zod schema that turns a failure into null, then a transform that filters and sets the flag), as long as no `unknown` or `any` reaches non-test code.
- Tests: the schema keeps the good appointments and flags the bad one (an unknown zone, and an unknown timing kind). The hook returns the flag. The page shows the line beside the good days, and instead of "Nothing on …".
