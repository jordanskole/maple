# Calendar domain

The Calendar screen (`/calendar`): the household's appointments as an agenda by day, from today, three weeks a page. Needs `read:calendar@household`; adding and changing need `update:calendar@household`. The data comes from `@maple/calendar`'s hooks; `routes/_layout.tsx` gives `CalendarProvider` the session's API client.

- **Whose clock:** every time is on the household's clock (`useHousehold().timeZone`). A timed appointment set in another zone adds that zone's city, "3:00 PM (Chicago)". `agendaDays` (in `@maple/calendar`) does the grouping; `hooks/format.ts` only words it.
- **No zone yet:** a parent (`update:household@household`) gets `TimeZonePanel` in place of the list, defaulting to the browser's zone; anyone else reads "Your calendar isn't set up yet."
- **Pages:** each "Show more" adds one three-week query of its own (`useAppointments({ from, to })`), so no query passes the API's 62 days. A page with nothing on says so.
- **Rows** show the time, the title, "Tentative" when it is, and who it's about (a removed person says "(removed)"). For someone who can change the calendar, a row is a button that opens it; for a kid it is text.
- **Errors:** `readError` (in `~/lib`) turns a failure into words; it says nothing for a 401 or a changed session, which `SessionProvider` handles.
- Tests render through `ui/testApp.tsx`: the real session, API client and router over a fake server.
