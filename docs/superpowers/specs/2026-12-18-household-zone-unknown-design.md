# A household time zone the device doesn't know no longer breaks the calendar

Approved by Jordan on 2026-12-18. A small change, and the follow-up named in `2026-12-18-calendar-unreadable-appointments-design.md`.

## Why

A phone, a kiosk or an old browser can carry older time zone data than the server. `useHousehold` passes the household's zone on as a plain string. `CalendarPage` gives it to `localDate` while rendering, and `Intl` throws for a zone the device doesn't know, so the whole Calendar screen breaks. This has to be settled before a kiosk ships.

## Goals

- The screen says what is wrong and how to fix it.
- A device that doesn't know the zone never offers to choose one. Treating the zone as "none yet" would show a parent `TimeZonePanel`, and saving there would replace the household's correct zone for everyone.
- Every screen built on `@maple/calendar` gets the same answer.

## Non-goals

- Showing the calendar on another clock. Times could be hours off without anyone noticing.
- Having the server work out every time. It would show the calendar on such a device, but it is a much bigger change for a rare case.
- A zone the server doesn't know. It already reads as null there (`storedTimeZone`), and the household is asked again.

## Approaches

1. **A separate "not known here" state, with a message** (chosen).
2. **Treat the zone as none.** Rejected: it invites the overwrite above.
3. **Use the device's zone, or times from the server.** Rejected: see the non-goals.

## Design

- **`@maple/calendar`:** `useHousehold` returns `HouseholdRead`, which is `HouseholdResponse & { timeZoneUnknown: boolean }`. The flag is true when there is a zone and `isTimeZone` refuses it. `timeZone` keeps the stored name, so a screen can say which one it is.
- **Web, `CalendarPage`:** when the flag is set, the page shows its heading and this text, to parents and kids alike: "This device doesn't know your household's time zone (America/Example). Update the app to see the calendar." There is no Add button, zone chooser, list or dialog, and no request for appointments. An open dialog is closed for good, so it does not come back by itself if the zone becomes known again.
- The server, the database and `@maple/schema` don't change.
