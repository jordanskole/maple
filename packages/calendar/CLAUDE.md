# @maple/calendar

React hooks for the household's calendar and its time zone, on TanStack Query. The web screen is `apps/web`'s `calendar` domain; mobile or a kiosk would use the same hooks. This package sits between the screen and the API (`packages/schema/src/api/calendar.ts` and `household.ts`, routes in `apps/functions/src/calendar/` and `src/household/`).

- `CalendarProvider({ client, children })` takes the `ApiClient` for the current session (`@maple/identity`), inside a `QueryClientProvider`. Hooks outside it throw.
- Queries: `useHousehold` (`["household"]`; `timeZoneUnknown` is set when the household has a zone this device's time zone data lacks: don't use the zone then, and don't offer to choose another), `useAppointments({ from, to })` (`["calendar","appointments",from,to]`; leaves out an appointment this runtime can't read, such as one in a zone its time zone data lacks, and sets `unreadable`), `useAppointment(id)` (`["calendar","appointment",id]`; a null id asks for nothing), `useCalendarPeople` (`["calendar","people"]`, needs `update:calendar@household`). An error the API answered (`ApiRequestError`, matched by name, whatever its status) is not retried; other errors, such as no connection, follow the app's default.
- Mutations: `useSetHouseholdTimeZone` (invalidates `["household"]` and `["calendar"]`), `useAddAppointment` and `useChangeAppointment` (invalidate `["calendar"]`). Cancelling is a change to `status: "cancelled"`. Never retried, no optimistic updates; the refetch is started in `onSettled`, not awaited, and can't fail the mutation.
- `agendaDays(appointments, timeZone, range)` groups a list into the household's days for an agenda.
- **Offline** is a failure, not a wait: `networkMode: "always"`, and queries load again on reconnect.
- Responses are parsed with `@maple/schema` through `ApiClient.request`; errors reach the caller unchanged. Ids go into paths with `encodeURIComponent`.
- No Chakra, no router, no DOM or `window`, no identity provider: only types from `@maple/identity`. A test reads the sources to check (lint does not: TypeScript's ESLint rules leave `no-undef` off).
- React and `@tanstack/react-query` are peer dependencies, at the versions `apps/web` uses.
