# Calendar screen: design

## Intent

Maple now stores appointments (`@maple/schema` `calendar/`, `@maple/prisma` `appointments.ts`), but nothing reads or writes them. This step adds the calendar screen in the web app and the API behind it, built like chat and automations.

It is the pressure test for the appointment shapes (calendar event schema spec, "What comes next"). Building a real screen over them should show what needs to change before family data builds up, so changing a shape in this work is expected, not a failure. Extraction from school mail doesn't exist yet, so in this first version every appointment is typed in by a parent.

Mobile and kiosk apps are planned (Jordan, 2026-12-15), so the data layer between the API and the screen is a package that any React front end can use.

## Goals

- A **Calendar** screen: what's coming up, grouped by day (Jordan, 2026-12-15), starting today.
- Parents can add, change and cancel an appointment through one form.
- Kids see the calendar read-only (Jordan, 2026-12-15).
- A household with no time zone can choose one from the calendar screen. Households made before calendars have none and can hold no appointments until they choose.
- An API whose shapes live in `@maple/schema`, so the later MCP, REST and GraphQL interfaces validate against the same ones.
- Close the follow-ups the schema PRs left for this step (see "Follow-ups from the schema PRs").

## Non-goals (this pass)

- A week or month grid. Agenda by day only.
- Emitting `Calendar.Appointment.Confirmed`. That needs an outbox so the event can't be lost after the save, and it comes with the trigger's install. Saves ignore `becameConfirmed` for now.
- Approving extracted appointments, which is the tentative → confirmed flow from mail. The form can mark one tentative, but no review queue is built.
- Repeating appointments, day facts ("No school", half days), and publishing to iCloud or Skylight.
- A full household settings page. Only the time zone is settable, from the calendar screen.
- Splitting `update:calendar@household` into add, change and cancel.

## Anti-goals

- **A screen that hides a stored appointment.** A stored appointment that parses must show, even with a skipped time or an unusual zone. Reads use the lenient schemas.
- **Editing that loses data.** Fields the screen doesn't edit must survive a change unchanged, even from a tab running an older build. For `extensions` this is guaranteed by the server (§3); a new top-level appointment field is a schema change and gets its own round-trip rule then.
- **A second edit quietly overwriting the first.** A change made from an old version is refused and the person is told.
- **Times shown in the wrong zone.** Every time is shown on the household's clock, and any appointment set in another zone says so.
- **Data hooks that only work in a browser.** `@maple/calendar` imports no Chakra, router or DOM API.

## Constraints

- No real family names or birthdates in code, tests or docs: use the placeholder members.
- Access is checked by permission (`hasPermission`), never by role name. Every route is a row of a route table with its guard, as `apps/functions/CLAUDE.md` says.
- Write with `AppointmentContentSchema`; read with `AppointmentSchema`. Read the household's zone with `storedTimeZone`.
- Migrations only add, so the previous release keeps working.
- The calendar routes go in the main household Lambda (`team/lambda.ts`), which must never import `@maple/datasets` or the root of `@maple/chat`.

## Approaches

1. **Like automations, with the hooks in a package like team (chosen).**
   - Shapes go in `packages/schema/src/api/calendar.ts`.
   - Routes and logic go in `apps/functions/src/calendar/`.
   - TanStack Query hooks go in a new `packages/calendar` (`@maple/calendar`), shaped like `@maple/team`.
   - The screen goes in `apps/web/app/domains/calendar/`.
   - Jordan chose the package because mobile and kiosks are coming.
2. **Like automations exactly, with the hooks inside the web domain.** This is less to set up, but a mobile app would have to move them out later. Not chosen.
3. **Its own Lambda, like chat.** Chat needs its own Lambda because it loads DuckDB. The calendar only talks to Postgres, so it doesn't. Ruled out.

## Design

### 1. Permissions and roles (`@maple/schema` `identity/`, a Prisma migration)

- **New permission:** `UPDATE_HOUSEHOLD_HOUSEHOLD: "update:household@household"`, described as "Change the household's settings, such as its time zone." Parents get it through `STARTER_ROLES.parent` (which is `Object.values(PERMISSIONS)`).
- **Kids see the calendar:** `STARTER_ROLES.kid` gains `READ_CALENDAR_HOUSEHOLD`.
- **Migration** (`calendar_screen`), in the style of `appointments`, with no duplicates and handling a null list:
  - existing roles named `parent` gain `update:household@household`;
  - existing roles named `kid` gain `read:calendar@household`.

### 2. API shapes (`packages/schema/src/api/calendar.ts`, plus a household shape)

- `HouseholdResponseSchema`: `{ id, name, timeZone: string | null }`.
  - `timeZone` is what `storedTimeZone` makes of the column, so a zone this runtime doesn't know comes back as `null`. The screen then asks the person to choose again, which fixes it. *(My call: this settles "no zone vs unknown zone" without a second state, since the fix is the same either way. The server logs the unknown case, as `listAppointments` already does.)*
  - This is the lenient read shape. `HouseholdSchema` stays the strict write-side shape.
- `SetHouseholdTimeZoneRequestSchema`: `{ timeZone: TimeZoneSchema }`.
- `ListAppointmentsQuerySchema`: `{ from: LocalDate, to: LocalDate }`. `to` may not be before `from`, and the span is at most 62 days. *(My call: this bounds the query the review on PR 89 flagged. The screen asks for three weeks at a time.)*
- `AppointmentListResponseSchema`: `{ timeZone, appointments: Appointment[], members: { id, displayName, removed: boolean }[] }`.
  - `timeZone` is the household's zone, used for grouping. A household with none gets `null` and an empty list.
  - `members` holds every member the listed appointments name, so a kid, who lacks `read:member@household`, still sees names.
- `AppointmentResponseSchema`: `{ appointment: Appointment, members: [...] }`, with `members` the same as above.
- `CreateAppointmentRequestSchema` = `AppointmentContentSchema`.
- `ChangeAppointmentRequestSchema`: `{ fromVersion: positive int, content: AppointmentContentSchema without extensions }`. The screen never edits extensions, and the server keeps them (§3).
- `CalendarPeopleResponseSchema`: `{ members: { id, displayName }[] }`, the household's current members, for the form's picker.
- Reads parse with `AppointmentSchema` (lenient); writes with `AppointmentContentSchema`.

### 3. Routes (`apps/functions/src/calendar/`: `routes.ts`, `calendar.ts` logic; `household.ts` for the household)

| Route | Guard | Answer |
| --- | --- | --- |
| `GET /v1/household` | signed-in | 200 `HouseholdResponse` |
| `PATCH /v1/household` | `update:household@household` | 200 `HouseholdResponse` |
| `GET /v1/calendar/appointments?from&to` | `read:calendar@household` | 200 `AppointmentListResponse` |
| `GET /v1/calendar/appointments/:id` | `read:calendar@household` | 200 `AppointmentResponse`, or 404 |
| `POST /v1/calendar/appointments` | `update:calendar@household` | 201 `AppointmentResponse` |
| `PUT /v1/calendar/appointments/:id` | `update:calendar@household` | 200 `AppointmentResponse` |
| `GET /v1/calendar/people` | `update:calendar@household` | 200 `CalendarPeopleResponse` |

- **Cancelling** is a `PUT` with `status: "cancelled"`. There is no `DELETE`, because appointments are versioned.
- **Errors:**
  - `AppointmentConflict` → 409 `CONFLICT`: "Someone changed this appointment while you were editing it."
  - `HouseholdNeedsTimeZone` → 409 `CONFLICT` with its message.
  - A member who isn't in the household, or a non-UUID id → 400 `VALIDATION_ERROR` on `memberIds` or 404.
  - Unknown appointment → 404.
- `saveAppointment` throws named errors for these (today the member check throws a plain `Error`), so the API can map them without matching on message text.
- **Removed members** (follow-up from PR 89): `saveAppointment` refuses a removed member unless the version it changes already names them. So an old appointment about someone who has left can still be changed or cancelled, but nobody removed can be added. *(My call, in `@maple/prisma` because it is the write gate for every caller.)*
- **Whose clock** (follow-up): the list logic asks `listAppointments` for one day more on each side, then keeps an appointment only if its instant range (`toUtcRange` on the household's zone) overlaps `from` 00:00 to `to` + 1 day 00:00 on the household's clock. This way a 10pm Los Angeles appointment lands on the 19th for a Detroit household. The list shows confirmed and tentative appointments; cancelled ones are left out.
- **Extensions survive a change** *(my call, from the builder check)*: a change writes the base version's stored `extensions` JSON as it is, without parsing it through this build's schema, so keys this build doesn't know are kept. Unknown keys are dropped on read, so passing extensions through the client could never protect them. Editing extensions comes with the first interface that needs to (the mail approval flow or MCP).
- **People for the picker** *(my call, from the builder check)*: `GET /v1/calendar/people` is guarded by the calendar's own write permission, not `read:member@household`. So the screen depends only on calendar permissions, and gives away display names only, never usernames or roles.
- `becameConfirmed` is ignored, with a comment pointing at the outbox follow-up.
- The household creator for a save is the caller (`createdById` = the caller's id).

### 4. `@maple/calendar` (`packages/calendar`)

This has the same rules as `@maple/team` (read its `CLAUDE.md`):
- TanStack Query hooks over the session's `ApiClient`, under a `CalendarProvider({ client, children })`.
- Responses are parsed with `@maple/schema`.
- `networkMode: "always"`. Mutations are never retried and are not optimistic.
- No Chakra, router, DOM or identity-provider imports. React and TanStack Query are peer dependencies.

What it provides:
- **Queries:**
  - `useHousehold()` (`["household"]`);
  - `useAppointments({ from, to })` (`["calendar", "appointments", from, to]`);
  - `useAppointment(id)` (`["calendar", "appointment", id]`);
  - `useCalendarPeople()` (`["calendar", "people"]`).
- **Mutations:**
  - `useSetHouseholdTimeZone()` invalidates `["household"]` and `["calendar"]`;
  - `useAddAppointment()` and `useChangeAppointment()` each invalidate `["calendar"]`.
- **Pure helper:** `agendaDays(appointments, timeZone, { from, to })` returns `{ date, entries }[]`.
  - Only days with something on them are included.
  - An all-day appointment over several days gets a row under each of its days, with "day n of m". There are no merged range headings: one group is one date.
  - A timed one appears on the household-clock day it starts. If it crosses midnight, it also appears on its later days, marked as continuing.
  - Order within a day is all-day, then time TBD, then by start time, then by title.
  - It lives here because a mobile agenda needs exactly the same grouping.

### 5. The screen (`apps/web/app/domains/calendar/`, route `/calendar`)

```
Calendar                                     [+ Add]
──────────────────────────────────────────────────────
Today · Tue Dec 15
  3:30 PM          Dentist                Kid B, Parent A
  Time TBD         Field trip forms due   Kid A
Wed Dec 16
  6:00 PM          Holiday concert  ·Tentative   Kid A, Kid B
Thu Dec 17
  All day (1 of 2) Science fair           Kid B
Fri Dec 18
  All day (2 of 2) Science fair           Kid B
──────────────────────────────────────────────────────
                    [Show more]
```

- **Sidebar:** a "Calendar" link for anyone with `read:calendar@household`. "Add" and editing need `update:calendar@household`. A kid gets the same list with no Add button, and their rows don't open the form.
- **Range:** from today on the household's clock, three weeks at a time. "Show more" loads the next three weeks. If the household has nothing on in the range, the page says so and still offers "Show more".
- **Rows:** time, title, and who it's about (display names; a removed person is shown as "(removed)").
  - Tentative appointments are marked.
  - Timed appointments in another zone add the zone's city, for example "3:00 PM (Chicago)", and show the time on the household's clock.
  - A row opens the form for a parent.
- **No time zone yet:** a parent sees a "Choose your household's time zone" panel, with the zone picker defaulting to the browser's zone, in place of the list. A kid sees "Your calendar isn't set up yet."
- **Form** (a dialog, used to add and to edit):
  - title;
  - **When:** "All day", "At a time" or "Time not known yet";
  - the date fields that go with that choice;
  - for "At a time", start and an optional end. The time zone defaults to the household's and can be changed;
  - who it's about (current members from `useCalendarPeople` as checkboxes, plus any removed ones it already names, left checked);
  - location, notes, link;
  - **Tentative** as a checkbox, off by default.
  - Editing adds **Cancel appointment**, which asks first.
  - Field errors come from the schema's messages, on the field they belong to.
  - Editing starts from the appointment's current version and sends back every field the change request carries.
- **Conflict:** a 409 on save keeps the form open, says someone else changed it, and offers "Load their version", which discards the edits.
- **A save that may have worked:** a timeout or 5xx on *add* keeps the form and turns Save into "Save again". This is the same as automations, since adding twice makes two appointments.

### 6. Follow-ups from the schema PRs

| Follow-up | Here |
| --- | --- |
| Setting an existing household's zone | §2, §3 and §5 |
| Write and read schemas | §2 |
| Household read shape; "no zone" vs "unknown" | §2 (one `null`, logged) |
| Whose clock for listing | §3 |
| Removed members on new appointments | §3 |
| Unbounded `IN` list; reversed range | §2 (62-day bound, `to ≥ from`) |
| Outbox and emitting `Confirmed` | Not here (non-goal) |
| Permission split | Not here (non-goal) |
| Canonical zone names | The picker writes the names it lists. Typed names are still accepted by the API. |
| Date index without `householdId` | Not here. Revisit when real data shows it is slow. |

## Decisions (Jordan, 2026-12-15)

- Agenda by day, starting today, is the first view.
- Kids can see the calendar, read-only.
- Built like automations, with the hooks in their own package like `@maple/team`, because mobile and kiosk apps are planned.
- Everything shown in the household's time zone; other zones labelled. Cancelled appointments hidden; tentative marked.
- The time zone is chosen from the calendar screen when missing; a full settings page is later.
- Removed people can't be added to appointments; ones already named stay.
- `Calendar.Appointment.Confirmed` is not emitted yet.

## Suggested order (stacked PRs)

1. **Schema:** the permission, kid read, household and calendar API shapes, and their tests.
2. **Prisma:** the role migration; named errors, the removed-member check and keeping the base version's `extensions` in `saveAppointment`; `setHouseholdTimeZone`; and listing current members' names.
3. **API:** household and calendar routes in `apps/functions`, with their tests (including the clock widening).
4. **`@maple/calendar`:** the hooks and `agendaDays`.
5. **Web:** the route, sidebar link, agenda, time-zone panel and form.

## Left to the builder

- Component structure, Chakra details and copy beyond what's quoted above.
- How the form state is held, as long as it round-trips fields it doesn't show.
- The zone picker's list and its search.
- Whether `GET /v1/household` belongs in `team/app.ts`'s table or a new `HOUSEHOLD_ROUTES`, as long as it is in a table with a guard.
