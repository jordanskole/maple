# Calendar screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A calendar screen in maple, an agenda by day where parents add, change and cancel appointments and kids read, over household API routes, with the household's time zone settable from it.

**Architecture:** The work is five stacked layers, each its own PR:
1. **Schema:** permissions and API shapes in `@maple/schema`.
2. **Prisma:** a role migration and the write rules in `@maple/prisma`.
3. **API:** Hono route tables in `apps/functions`, served by the main household Lambda.
4. **Hooks:** a new `@maple/calendar` package of TanStack Query hooks, shaped like `@maple/team`, with no browser-only imports.
5. **Web:** a `calendar` domain in `apps/web`.

**Tech Stack:** TypeScript, Zod 4, Prisma 7 on Postgres 18, Hono, TanStack Query 5, TanStack Router, Chakra UI v3, Vitest, Testing Library, changesets, `gh stack`.

**Spec:** `docs/superpowers/specs/2026-12-15-calendar-screen-design.md` (approved by Jordan 2026-12-15). It builds on `docs/superpowers/specs/2026-12-11-calendar-event-schema-design.md`.

## Global Constraints

- No real family names or birthdates: use the placeholder members ("Parent A", "Kid A", "Kid B").
- Access is checked by permission with `hasPermission`, never by role name. Every route is a row of a route table that names its guard.
- Write appointments with `AppointmentContentSchema`, read them with `AppointmentSchema`, and read the household's zone with `storedTimeZone`.
- Migrations only add, so the previous release keeps working.
- Nothing reachable from `apps/functions/src/team/lambda.ts` imports `@maple/datasets` or the root of `@maple/chat`.
- `@maple/calendar` imports no Chakra, no router, no DOM API and no identity provider. It takes only types from `@maple/identity`, and React and TanStack Query are peer dependencies.
- No title, description or location in logs; ids only.
- Every time on screen is on the household's clock. A timed appointment in another zone also names that zone's city.
- Branches, bottom to top:
  1. `feat/calendar-screen-1-schema` (Tasks 1–2, plus the spec and this plan);
  2. `-2-prisma` (Tasks 3–5);
  3. `-3-api` (Tasks 6–7);
  4. `-4-hooks` (Tasks 8–9);
  5. `-5-web` (Tasks 10–11).

  Each layer gets a changeset naming the `@maple/*` workspaces it touches (`minor`, since every layer has a `feat` commit).
- Local checks need `--concurrency=1`: `npx turbo run lint typecheck test build --concurrency=1`. Prisma and API int tests need `DATABASE_URL` (see Task 0).

## Review Focus

1. **A timed appointment in another zone near midnight.** A 10:30 PM Los Angeles appointment shows on the next day for a Detroit household. Tested in Task 7 (the list) and Task 9 (the grouping).
2. **A stale tab saves a change.** It gets a 409, and the form offers "Load their version" instead of overwriting. Tested in Task 7 and Task 11.
3. **Editing an appointment that has school extensions.** The new version keeps `extensions.school`, and keys the server doesn't know, unchanged. Tested in Task 4 and Task 7.
4. **A household whose stored zone this runtime doesn't know.**
   - `GET /v1/household` says `timeZone: null`.
   - The list is empty, and a parent sees the zone picker.
   - Tested in Task 5, Task 7 and Task 10.
5. **A start time the clock skips** (2:30 AM on a spring-forward day). The API answers 400 with the issue on `content.timing.start`, and the form shows it on the start field. Tested in Task 7 and Task 11.

---

### Task 0: Set up the worktree and the database

**Files:** `.env` (gitignored)

- [ ] **Step 1:** Rename the branch: `git branch -m worktree-calendar-screen feat/calendar-screen-1-schema`. The spec commit (`28acbcb`) stays on it.
- [ ] **Step 2:** Create `.env` with the root checkout's `DATABASE_URL`, with the database name changed to `maple_calendar_screen`. Then run `npm ci`, `npm run db:up` and `npm run db:migrate`.
  - Expected: the migrations apply cleanly.
  - If a command can't find `.env`, export `DATABASE_URL` for that command instead (see the worktree `.env` memory).
- [ ] **Step 3:** Commit this plan: `git add docs/superpowers/plans/2026-12-15-calendar-screen.md && git commit -m "docs(calendar): plan the calendar screen"`.

---

### Task 1: Permissions (layer 1)

**Files:**
- Modify: `packages/schema/src/identity/permissions.ts`
- Modify: `packages/schema/src/identity/roles.ts`
- Test: the existing `permissions.test.ts` and `roles.test.ts` beside them (add cases)
- Modify: `packages/schema/CLAUDE.md` (the `identity/` row mentions the household settings permission)

**Interfaces:**
- Produces:
  - `PERMISSIONS.UPDATE_HOUSEHOLD_HOUSEHOLD = "update:household@household"`, described as "Change the household's settings, such as its time zone.";
  - `STARTER_ROLES.kid` = `[CREATE_MESSAGE_SELF, READ_CALENDAR_HOUSEHOLD]`.

- [ ] **Step 1: Write the failing tests**

```ts
it("lets a parent change the household's settings", () => {
  expect(STARTER_ROLES.parent).toContain("update:household@household");
  expect(PERMISSION_DESCRIPTIONS["update:household@household"]).toBe("Change the household's settings, such as its time zone.");
});
it("lets a kid see the calendar but not change it", () => {
  expect(STARTER_ROLES.kid).toContain("read:calendar@household");
  expect(STARTER_ROLES.kid).not.toContain("update:calendar@household");
});
```

- [ ] **Step 2:** `npm test -w @maple/schema -- identity`. Expected: both FAIL.
- [ ] **Step 3:** Add the permission, after `UPDATE_CALENDAR_HOUSEHOLD`, with its description, and add `READ_CALENDAR_HOUSEHOLD` to `kid`.
- [ ] **Step 4:** `npm test -w @maple/schema`. Expected: PASS, including the existing catalog tests (every permission described, grammar valid).
- [ ] **Step 5:** `git commit -m "feat(schema): a household settings permission, and kids see the calendar"`

### Task 2: API shapes (layer 1)

**Files:**
- Create: `packages/schema/src/api/calendar.ts`
- Create: `packages/schema/src/api/calendar.test.ts`
- Create: `packages/schema/src/api/household.ts`
- Create: `packages/schema/src/api/household.test.ts`
- Modify: `packages/schema/src/api/index.ts` (export both)
- Modify: `packages/schema/CLAUDE.md` (the `api/` row lists calendar and household)
- Create: `.changeset/feat-calendar-screen-1-schema.md` (`@maple/schema: minor`)

**Interfaces:**
- Consumes: `AppointmentSchema`, `AppointmentContentSchema`, `LocalDateSchema`, `TimeZoneSchema` and `addDays` from `calendar/`; `DisplayNameSchema` from `api/team.ts`.
- Produces:
  - `HouseholdResponseSchema = z.object({ id: z.uuid(), name: z.string(), timeZone: z.string().nullable() })`, type `HouseholdResponse`.
  - `SetHouseholdTimeZoneRequestSchema = z.object({ timeZone: TimeZoneSchema })`.
  - `CalendarMemberSchema = z.object({ id: z.uuid(), displayName: z.string(), removed: z.boolean() })`.
  - `ListAppointmentsQuerySchema = z.object({ from: LocalDateSchema, to: LocalDateSchema })`, refined so that:
    - `to >= from`, else "The end is before the start", on `to`;
    - `addDays(from, 61) >= to` (at most 62 days, counting both ends), else "Ask for 62 days or fewer", on `to`.
  - `MAX_LIST_DAYS = 62`.
  - `AppointmentListResponseSchema = z.object({ timeZone: z.string().nullable(), appointments: z.array(AppointmentSchema), members: z.array(CalendarMemberSchema) })`.
  - `AppointmentResponseSchema = z.object({ appointment: AppointmentSchema, members: z.array(CalendarMemberSchema) })`.
  - `CreateAppointmentRequestSchema = AppointmentContentSchema`.
  - `AppointmentChangeContentSchema`: `AppointmentContentSchema` without `extensions`. Build it from `AppointmentSchema.omit({ id, version, extensions })` with the same skipped-time `superRefine`. Pull that refinement into a named function in `event.ts` so both schemas use it.
  - `ChangeAppointmentRequestSchema = z.object({ fromVersion: z.number().int().positive(), content: AppointmentChangeContentSchema })`.
  - `CalendarPeopleResponseSchema = z.object({ members: z.array(z.object({ id: z.uuid(), displayName: z.string() })) })`.
  - Every exported schema has an inferred type of the same name without `Schema`.

- [ ] **Step 1: Write the failing tests**
  - `calendar.test.ts`:
    - "refuses a range that ends before it starts": `ListAppointmentsQuerySchema.safeParse({ from: "2026-12-20", to: "2026-12-19" })` fails with path `["to"]`.
    - "allows 62 days and refuses 63": `{ from: "2026-01-01", to: "2026-03-03" }` passes (Jan 1 to Mar 3 is 62 days, counting both ends); `to: "2026-03-04"` fails.
    - "refuses a skipped time in a change": a timed change content with start `2027-03-14T02:30` in `America/Detroit` fails with path `["content", "timing", "start"]`.
    - "a change carries no extensions": parsing `{ fromVersion: 1, content: { ...validContent, extensions: { school: {...} } } }` gives content with no `extensions` key.
    - "reads back a stored skipped time": `AppointmentListResponseSchema` parses an appointment whose timed start is `2027-03-14T02:30`.
  - `household.test.ts`:
    - "reads a household with no zone": `{ id, name: "Placeholder", timeZone: null }` parses.
    - "refuses setting an unknown zone": `SetHouseholdTimeZoneRequestSchema.safeParse({ timeZone: "Mars/Olympus" })` fails with "Choose a time zone".

- [ ] **Step 2:** `npm test -w @maple/schema -- api/`. Expected: FAIL (the modules don't exist).
- [ ] **Step 3:** Implement the shapes in the Interfaces block. `household.ts` holds the two household shapes, and `calendar.ts` holds the rest.
- [ ] **Step 4:** `npm test -w @maple/schema && npm run build -w @maple/schema`. Expected: PASS, and the build succeeds.
- [ ] **Step 5:** Run the full checks (Global Constraints). Expected: all successful. Then `git commit -m "feat(schema): the calendar and household API shapes"`.

---

### Task 3: Role migration (layer 2, branch `feat/calendar-screen-2-prisma`)

**Files:**
- Create: `packages/prisma/prisma/migrations/<timestamp>_calendar_screen/migration.sql` (from `npx prisma migrate dev --create-only --name calendar_screen` in `packages/prisma`; it has no schema change, so hand-write the SQL)
- Create: `packages/prisma/src/calendar-screen-migration.int.test.ts` (copy the structure of `appointments-migration.int.test.ts`: a scratch schema, earlier migrations applied, then this one)
- Modify: `packages/prisma/CLAUDE.md` (the appointments bullet: kids read, parents settle the zone)

- [ ] **Step 1: Write the failing test**
  - Cases:
    - "gives parent roles the household settings permission";
    - "gives kid roles the calendar to read";
    - "doesn't add a permission twice" (a role that already holds it);
    - "handles a role with no permissions list" (`NULL`);
    - "leaves other roles alone" (a role named `coach`).
  - Assert on `SELECT permissions FROM "Role" WHERE id = …`.
- [ ] **Step 2:** `npm test -w @maple/prisma -- calendar-screen-migration`. Expected: FAIL (no migration).
- [ ] **Step 3:** Write two `UPDATE`s in the same `COALESCE … unnest … WHERE NOT p = ANY(…)` form as the end of `20261215024025_appointments/migration.sql`. One adds `update:household@household` to roles named `parent`; the other adds `read:calendar@household` to roles named `kid`. Add a comment saying why.
- [ ] **Step 4:** Rerun the test. Expected: PASS (5 tests).
- [ ] **Step 5:** `git commit -m "feat(prisma): parents settle the household's zone and kids read the calendar"`

### Task 4: Write rules in `saveAppointment` (layer 2)

**Files:**
- Modify: `packages/prisma/src/appointments.ts`
- Test: `packages/prisma/src/appointments.int.test.ts`

**Interfaces:**
- Produces:
  - `class AppointmentNotFound extends Error` (`name = "AppointmentNotFound"`). Thrown for a non-UUID id or an id that isn't in the household, where a plain `Error` is thrown today.
  - `class AppointmentMembersRefused extends Error` (`name = "AppointmentMembersRefused"`, with `memberIds: string[]` set to the ids refused). Thrown when a member isn't in the household, or is removed and not already named by the version being changed.
  - `SaveAppointment.change` gains `keepExtensions?: boolean`. When it is true, the new version's `extensions` column is the latest version's stored JSON exactly as stored, and `content.extensions` is ignored.
  - The return value is unchanged: `{ appointment, becameConfirmed }`.

- [ ] **Step 1: Write the failing tests**

```ts
it("refuses a removed member on a new appointment", async () => {
  await prisma.member.update({ where: { id: home.kidId }, data: { removedAt: new Date() } });
  await expect(saveAppointment(prisma, add({ memberIds: [home.kidId] }))).rejects.toMatchObject({ name: "AppointmentMembersRefused", memberIds: [home.kidId] });
});
it("keeps a removed member an appointment already names, so it can still be cancelled", async () => {
  const { appointment } = await saveAppointment(prisma, add({ memberIds: [home.kidId] }));
  await prisma.member.update({ where: { id: home.kidId }, data: { removedAt: new Date() } });
  const { appointment: cancelled } = await saveAppointment(prisma, change(appointment, { status: "cancelled" }));
  expect(cancelled.memberIds).toEqual([home.kidId]);
});
it("refuses a member from another household by name", async () => {
  await expect(saveAppointment(prisma, add({ memberIds: [other.kidId] }))).rejects.toMatchObject({ name: "AppointmentMembersRefused" });
});
it("says an unknown appointment is not found", async () => {
  await expect(saveAppointment(prisma, { ...add(), change: { id: "not-a-uuid", fromVersion: 1 } })).rejects.toMatchObject({ name: "AppointmentNotFound" });
});
it("keeps the stored extensions, even keys this build doesn't know", async () => {
  const { appointment } = await saveAppointment(prisma, add({ extensions: { school: { kind: "conference", parentAttendance: "required" } } }));
  // A later release's key, written straight to the row.
  await prisma.$executeRaw`UPDATE "AppointmentVersion" SET extensions = extensions || '{"later":{"x":1}}' WHERE "appointmentId" = ${appointment.id}::uuid`;
  const { appointment: next } = await saveAppointment(prisma, { ...change(appointment, { title: "Conference (moved)" }), change: { id: appointment.id, fromVersion: 1, keepExtensions: true } });
  expect(next.extensions.school).toEqual({ kind: "conference", parentAttendance: "required" });
  const [row] = await prisma.$queryRaw<{ extensions: unknown }[]>`SELECT extensions FROM "AppointmentVersion" WHERE "appointmentId" = ${appointment.id}::uuid AND version = 2`;
  expect(row.extensions).toMatchObject({ later: { x: 1 } });
});
```

  `add` and `change` are the file's existing helpers. If the file has none, add small ones that build a valid `SaveAppointment` for `home`.

- [ ] **Step 2:** `npm test -w @maple/prisma -- appointments.int`. Expected: the 5 new tests FAIL, and the old ones pass.
- [ ] **Step 3:** Implement the rules.
  - **Members:**
    - Find the household's members among `memberIds`, with `removedAt`.
    - On a change, read the latest version's member ids before the check.
    - Refused ids = ids not in the household, plus ids that are removed and not in the latest version.
  - **Existing tests:** update the ones that matched the old messages to match the error names.
- [ ] **Step 4:** Rerun the test. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(prisma): name save refusals, refuse removed members on new appointments, keep stored extensions"`

### Task 5: Household and member reads (layer 2)

**Files:**
- Create: `packages/prisma/src/households.ts`
- Create: `packages/prisma/src/households.int.test.ts`
- Modify: `packages/prisma/src/index.ts` (export it)
- Modify: `packages/prisma/CLAUDE.md`
- Create: `.changeset/feat-calendar-screen-2-prisma.md` (`@maple/prisma: minor`)

**Interfaces:**
- Produces:
  - `findHousehold(prisma, id: string): Promise<{ id: string; name: string; timeZone: string | null } | null>`. `timeZone` is `storedTimeZone(column)`, and an unknown stored zone logs `Household ${id} has a stored time zone this runtime doesn't know` (ids only).
  - `setHouseholdTimeZone(prisma, id: string, timeZone: string): Promise<{ id; name; timeZone: string }>`. It parses with `TimeZoneSchema` first and throws its `ZodError` if the zone is invalid.
  - `calendarMembers(prisma, householdId: string, ids: readonly string[]): Promise<{ id: string; displayName: string; removed: boolean }[]>`. It returns the household's members among `ids`, sorted by `displayName` with `"en"` collation.
  - `currentMembers(prisma, householdId: string): Promise<{ id: string; displayName: string }[]>`. It returns members with `removedAt` null, sorted the same way.

- [ ] **Step 1: Write the failing tests**
  - "reads a household with no zone as null".
  - "reads an unknown stored zone as null and logs only the id": set the column to `Mars/Olympus` with raw SQL, then spy on `console.warn`. The logged text contains the id and not the household's name.
  - "sets a zone and reads it back".
  - "refuses setting an unknown zone, writing nothing".
  - "names members, marking the removed".
  - "lists only current members for the picker".
  - "never names a member of another household": an id from another household is left out.
- [ ] **Step 2:** `npm test -w @maple/prisma -- households.int`. Expected: FAIL.
- [ ] **Step 3:** Implement the four functions above.
- [ ] **Step 4:** Rerun the test, then the layer's full checks. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(prisma): read and set the household's zone, and name calendar members"`

---

### Task 6: Household routes (layer 3, branch `feat/calendar-screen-3-api`)

**Files:**
- Create: `apps/functions/src/household/routes.ts`
- Create: `apps/functions/src/household/routes.int.test.ts`
- Modify: `apps/functions/src/team/lambda.ts`, `apps/functions/src/team/local.ts` and `apps/functions/src/shared/api.test.ts` (add the table)
- Modify: `apps/functions/src/automations/test-household.ts`:
  - `create({ timeZone?: string | null })` defaults to `"America/Detroit"`;
  - `cleanUp` deletes `appointmentVersionMember`, `appointmentVersion` and `appointment` rows first.
- Modify: `apps/functions/CLAUDE.md`

**Interfaces:**
- Consumes: `findHousehold` and `setHouseholdTimeZone` (Task 5); `HouseholdResponseSchema` and `SetHouseholdTimeZoneRequestSchema` (Task 2); `PERMISSIONS.UPDATE_HOUSEHOLD_HOUSEHOLD` (Task 1).
- Produces: `HOUSEHOLD_ROUTES: ApiRoute<{ prisma: PrismaClient }>[]`:
  - `GET /v1/household`, guarded `"signed-in"`;
  - `PATCH /v1/household`, guarded `[UPDATE_HOUSEHOLD_HOUSEHOLD]`.

  Both answer `HouseholdResponse` for the caller's household.

- [ ] **Step 1: Write the failing tests** (`createApi(HOUSEHOLD_ROUTES, { prisma, memberIdOf: x-test-member header })`, as in `automations.int.test.ts`)
  - "a kid reads the household": 200, and the body parses with `HouseholdResponseSchema`.
  - "a household with no zone reads as null": `create({ timeZone: null })`.
  - "a parent sets the zone": PATCH `{ timeZone: "America/Chicago" }` → 200 with `timeZone: "America/Chicago"`.
  - "a kid may not set the zone": 403 `FORBIDDEN`.
  - "an unknown zone is a 400 on timeZone".
- [ ] **Step 2:** `npm test -w @maple/functions -- household`. Expected: FAIL.
- [ ] **Step 3:** Implement the routes, using `readBody` for the PATCH, and add the table to both entries and to the route-table test.
- [ ] **Step 4:** Rerun the test, plus `api.test.ts` and the bundle test. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(functions): read and set the household's time zone"`

### Task 7: Calendar routes (layer 3)

**Files:**
- Create: `apps/functions/src/calendar/calendar.ts` (logic, no `hono`)
- Create: `apps/functions/src/calendar/calendar.test.ts` (pure: `agendaWindow`)
- Create: `apps/functions/src/calendar/routes.ts`
- Create: `apps/functions/src/calendar/routes.int.test.ts`
- Modify: the same three wiring files as Task 6, and `apps/functions/CLAUDE.md`
- Create: `.changeset/feat-calendar-screen-3-api.md` (`@maple/functions: minor`)

**Interfaces:**
- Consumes:
  - from Task 4: `saveAppointment`, `findAppointment`, `listAppointments`, `AppointmentConflict`, `HouseholdNeedsTimeZone`, `AppointmentNotFound`, `AppointmentMembersRefused`;
  - from Task 5: `calendarMembers`, `currentMembers`, `findHousehold`;
  - from Task 2: the calendar shapes.
- Produces:
  - `agendaWindow(appointments: Appointment[], timeZone: string, range: { from: string; to: string }): Appointment[]`. It keeps an appointment only if `toUtcRange(timing, timeZone)` overlaps `[startOfLocalDay(from, tz), startOfLocalDay(addDays(to, 1), tz))`.
    - A zero-length range (a timed appointment with no end) counts if its start is inside.
    - It keeps the input order.
  - `CALENDAR_ROUTES: ApiRoute<{ prisma: PrismaClient }>[]`:

    | Route | Guard |
    | --- | --- |
    | `GET /v1/calendar/appointments` | read |
    | `GET /v1/calendar/appointments/:id` | read |
    | `POST /v1/calendar/appointments` | update |
    | `PUT /v1/calendar/appointments/:id` | update |
    | `GET /v1/calendar/people` | update |

  - List logic:
    1. Parse the query with `ListAppointmentsQuerySchema`. A failure is a 400 with the zod issues, built the way `chat/routes.ts` builds query errors.
    2. Call `listAppointments` with `from - 1`, `to + 1` and `statuses: ["confirmed", "tentative"]`.
    3. Filter the result with `agendaWindow`.
    4. Attach `calendarMembers` for every id the result names.
    5. With no household zone, answer `{ timeZone: null, appointments: [], members: [] }`.
  - Error mapping, thrown as `ApiError`:

    | Error | Answer |
    | --- | --- |
    | `AppointmentConflict` | 409 `CONFLICT`, "Someone changed this appointment while you were editing it." |
    | `HouseholdNeedsTimeZone` | 409 `CONFLICT`, with its message |
    | `AppointmentNotFound` (and `findAppointment` → null) | 404 `NOT_FOUND`, "There is no such appointment." |
    | `AppointmentMembersRefused` | 400 `VALIDATION_ERROR`, issue path `memberIds`, "Choose people who are in the household" |

  - PUT calls `saveAppointment` with `content: { ...content, extensions: {} }` and `change: { id, fromVersion, keepExtensions: true }`.
  - `createdById` is the caller's id. `becameConfirmed` is ignored, with a comment: "Calendar.Appointment.Confirmed waits for the outbox (calendar screen spec, non-goals)."

- [ ] **Step 1: Write the failing pure tests** (`calendar.test.ts`)

```ts
const DETROIT = "America/Detroit";
it("moves a late Los Angeles appointment to the next Detroit day", () => {
  const la = timed("2026-12-18T22:30", null, "America/Los_Angeles"); // 1:30 AM on the 19th in Detroit
  expect(agendaWindow([la], DETROIT, { from: "2026-12-18", to: "2026-12-18" })).toEqual([]);
  expect(agendaWindow([la], DETROIT, { from: "2026-12-19", to: "2026-12-19" })).toEqual([la]);
});
it("keeps an all-day appointment that started before the range", () => {
  const fair = allDay("2026-12-14", "2026-12-17");
  expect(agendaWindow([fair], DETROIT, { from: "2026-12-16", to: "2026-12-20" })).toEqual([fair]);
});
it("keeps a timed appointment with no end that starts in the range", () => { /* start 2026-12-20T09:00, range 12-20..12-20 → kept */ });
```

- [ ] **Step 2:** `npm test -w @maple/functions -- calendar.test`. Expected: FAIL. Then implement `agendaWindow`, and expect PASS.
- [ ] **Step 3: Write the failing route tests** (`routes.int.test.ts`)
  - "a parent adds an appointment and a kid lists it with names": POST → 201, then GET as the kid → 200. The body parses, and `members` holds "kid" with `removed: false`.
  - "a timed Los Angeles appointment at 10:30 PM lists on the next Detroit day".
  - "lists tentative, leaves cancelled out".
  - "a household with no zone lists nothing": `timeZone: null`.
  - "a stored unknown zone lists nothing and is read as null": set the column with raw SQL.
  - "a change from an old version is a 409 CONFLICT".
  - "a change keeps the school extension": POST with `extensions.school`, PUT a new title, then GET. `extensions.school` is unchanged.
  - "a skipped start time is a 400 on content.timing.start": PUT with start `2027-03-14T02:30` in Detroit.
  - "a removed person can't be added": 400 with the issue path `memberIds`.
  - "a kid can't add": 403.
  - "a kid can't list the people for the picker": 403.
  - "an appointment from another household is a 404".
  - "a range over 62 days is a 400 on to".
- [ ] **Step 4:** `npm test -w @maple/functions -- calendar`. Expected: FAIL. Then implement `routes.ts` and the logic in `calendar.ts`, and expect PASS.
- [ ] **Step 5:** Run the full checks. Expected: all successful, including the bundle test.
- [ ] **Step 6:** `git commit -m "feat(functions): the calendar API"`

---

### Task 8: `@maple/calendar` hooks (layer 4, branch `feat/calendar-screen-4-hooks`)

**Files:**
- Create: `packages/calendar/` — copy the build, test and lint configuration from `packages/team/`:
  - `package.json` (`"name": "@maple/calendar"`, the same scripts, dependencies and peers);
  - `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `eslint.config.js`;
  - `CLAUDE.md`.
- Create: `packages/calendar/src/context.ts`, `CalendarProvider.tsx`, `queries.ts`, `mutations.ts`, `index.ts`
- Create: `packages/calendar/src/hooks.test.tsx`
- Modify: the root `CLAUDE.md` layout block and `.claude/rules/start-here.md` (one line: `packages/calendar @maple/calendar` React hooks for the calendar)
- Modify: `apps/web/package.json` (dependency `"@maple/calendar": "*"`)

**Interfaces:**
- Consumes: the API shapes (Task 2); `ApiClient` (type only, `@maple/identity`).
- Produces:
  - `CalendarProvider({ client, children })`; outside it, hooks throw "Calendar hooks must be used inside <CalendarProvider>.".
  - Keys: `HOUSEHOLD_KEY = ["household"]`, `CALENDAR_KEY = ["calendar"]`.
  - Queries:
    - `useHousehold(): UseQueryResult<HouseholdResponse>`;
    - `useAppointments(range: { from: string; to: string }): UseQueryResult<AppointmentListResponse>`;
    - `useAppointment(id: string): UseQueryResult<AppointmentResponse>`;
    - `useCalendarPeople(): UseQueryResult<CalendarPeopleResponse>`.
  - Mutations:
    - `useSetHouseholdTimeZone()`, which takes `{ timeZone }`;
    - `useAddAppointment()`, which takes `AppointmentContent`;
    - `useChangeAppointment()`, which takes `{ id, fromVersion, content }`.

    Each returns the response.
  - Connection and retry: copy `CONNECTION` and `retryPolicy` from `@maple/team`. Mutations are never retried.
  - Invalidation in `onSettled`: the zone invalidates `HOUSEHOLD_KEY` and `CALENDAR_KEY`; add and change invalidate `CALENDAR_KEY`.
  - Ids in paths use `encodeURIComponent`.

- [ ] **Step 1: Write the failing tests** (a fake `ApiClient` recording calls, as in `packages/team/src/hooks.test.tsx`)
  - "lists a range with from and to in the query".
  - "a change PUTs to the appointment and refetches the calendar".
  - "setting the zone refetches the household and the calendar".
  - "a refusal is not retried".
  - "hooks outside the provider throw".
  - "the package imports nothing browser-only": read every `src/*.ts(x)` file and assert none matches `/@chakra-ui|@tanstack\/react-router|\bwindow\.|\bdocument\./`.
- [ ] **Step 2:** `npm test -w @maple/calendar`. Expected: FAIL. Then implement, and expect PASS.
- [ ] **Step 3:** `git commit -m "feat(calendar): hooks for the calendar API"`

### Task 9: `agendaDays` (layer 4)

**Files:**
- Create: `packages/calendar/src/agenda.ts`
- Create: `packages/calendar/src/agenda.test.ts`
- Modify: `packages/calendar/src/index.ts`
- Create: `.changeset/feat-calendar-screen-4-hooks.md` (`@maple/calendar: minor`, `@maple/web: minor`)

**Interfaces:**
- Produces:
  - `type AgendaEntry = { appointment: Appointment; part: { day: number; of: number } | null; continues: boolean }`. `part` is set for an all-day appointment over several days. `continues` is true on the later days of a timed appointment that crosses midnight.
  - `agendaDays(appointments: Appointment[], timeZone: string, range: { from: string; to: string }): { date: string; entries: AgendaEntry[] }[]`.
    - Each day of the appointment's household-clock span inside the range gets an entry.
    - Days with no entries are left out, and dates are in ascending order.
    - Within a day: all-day first, then time TBD, then timed. Each group sorts by start instant, then title (`"en"`).
    - A timed appointment's days come from `toUtcRange` and are read on the household's clock (`Intl.DateTimeFormat` with `timeZone`). A zero-length one is on its start day only.

- [ ] **Step 1: Write the failing tests**
  - "an all-day appointment over two days gets a row on each": `part` is `{1,2}` and then `{2,2}`.
  - "an all-day appointment that began before the range numbers its days from its own start": starts 12-14, range from 12-16 → the first entry has `part.day` 3.
  - "a late Los Angeles appointment groups on the next Detroit day".
  - "an overnight appointment appears on both days, continuing on the second".
  - "orders all-day, then time TBD, then timed".
  - "leaves out empty days".
- [ ] **Step 2:** `npm test -w @maple/calendar -- agenda`. Expected: FAIL. Then implement, and expect PASS.
- [ ] **Step 3:** Run the full checks. Then `git commit -m "feat(calendar): group appointments into agenda days"`

---

### Task 10: Calendar page (layer 5, branch `feat/calendar-screen-5-web`)

**Files:**
- Create: `apps/web/app/domains/calendar/` with:
  - `index.ts`, `CLAUDE.md`;
  - `ui/CalendarPage.tsx`, `ui/AgendaDay.tsx`, `ui/TimeZonePanel.tsx`;
  - `ui/testApp.tsx` (modelled on the automations one, with `CalendarProvider`);
  - `ui/CalendarPage.test.tsx`;
  - `hooks/format.ts`, `hooks/format.test.ts`.
- Create: `apps/web/app/routes/_layout.calendar.tsx`
- Modify:
  - `apps/web/app/routes/_layout.tsx`: wrap in `<CalendarProvider client={getApiClient()}>`;
  - `apps/web/app/domains/menu/ui/Sidebar.tsx`: a "Calendar" link with `IconCalendar` when `can(PERMISSIONS.READ_CALENDAR_HOUSEHOLD)`.

**Interfaces:**
- Consumes: Tasks 8 and 9.
- Produces:
  - `formatEntryTime(entry: AgendaEntry, timeZone: string): string`, which gives:
    - `"All day"`, or `"All day (2 of 3)"` for a multi-day one;
    - `"Time TBD"`;
    - `"3:30 PM"`;
    - `"3:00 PM (Chicago)"` for another zone; the city is the zone's last segment with `_` → space;
    - `"Continues"` for a continuation.
  - `formatDayHeading(date: string, today: string): string` → `"Today · Tue Dec 15"` or `"Wed Dec 16"`.
  - The page fetches three weeks at a time (`WEEKS = 3`). "Show more" extends `to` by 21 days in the same query. If the range would pass 62 days, it starts a second query from the next day instead. *(Implementer's choice, as long as both pages show.)*

- [ ] **Step 1: Write the failing tests**
  - `format.test.ts`: one case per output listed above.
  - `CalendarPage.test.tsx`, with a fake server:
    - "lists appointments under their days, with names";
    - "marks a tentative appointment";
    - "shows the zone panel to a parent when the household has none": a select and Save.
    - "saving a zone PATCHes it and then shows the list";
    - "tells a kid the calendar isn't set up yet": no picker.
    - "a kid sees no Add button, and their rows don't open";
    - "Show more asks for the next three weeks";
    - "an empty range says so and still offers Show more".
  - Sidebar test, or extend an existing one: "Calendar appears only with read:calendar@household".
- [ ] **Step 2:** `npm test -w @maple/web -- calendar`. Expected: FAIL.
- [ ] **Step 3:** Implement the page, using `useSession().can` for gating and `ErrorAlert` for a failed load. The zone picker lists `Intl.supportedValuesOf("timeZone")` and defaults to the browser's zone, `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- [ ] **Step 4:** Rerun the test. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat(web): the calendar agenda and the household zone panel"`

### Task 11: Appointment form (layer 5)

**Files:**
- Create: `apps/web/app/domains/calendar/ui/AppointmentDialog.tsx`
- Create: `apps/web/app/domains/calendar/hooks/draft.ts` (form state ↔ content)
- Create: `hooks/draft.test.ts`, `ui/AppointmentDialog.test.tsx`
- Modify: `CalendarPage.tsx` (Add opens it; a parent's row opens it in edit mode), `domains/calendar/CLAUDE.md`
- Create: `.changeset/feat-calendar-screen-5-web.md` (`@maple/web: minor`)

**Interfaces:**
- Consumes: `useAddAppointment`, `useChangeAppointment` and `useCalendarPeople` (Task 8); `mayHaveWorked` and `readError` from `~/lib/readError`.
- Produces:
  - `type Draft`, the form's state;
  - `emptyDraft(householdTimeZone: string, date: string): Draft`;
  - `draftFrom(appointment: Appointment): Draft`;
  - `toContent(draft: Draft): AppointmentContent | AppointmentChangeContent`. Blank description, location and link become `null`; "When" maps to the three timing kinds; the end is null when left empty.

- [ ] **Step 1: Write the failing tests**
  - `draft.test.ts`:
    - "a draft from an appointment and back is the same content, less extensions";
    - "blank notes become null";
    - "time not known yet becomes timeTbd in the chosen zone".
  - `AppointmentDialog.test.tsx`:
    - "adds an appointment and closes": the POST body parses with `CreateAppointmentRequestSchema`.
    - "shows a skipped time on the start field": the server answers 400 with path `content.timing.start`, or the client's own parse catches it first. Either way the message "The clock skips this time that day" is shown next to Start.
    - "a 409 keeps the form and offers Load their version": clicking it refetches and replaces the fields.
    - "a timeout on add turns Save into Save again".
    - "cancelling asks first, then PUTs status cancelled".
    - "a removed person it already names stays checked and is marked removed".
    - "editing sends no extensions": the PUT body's `content` has no `extensions` key.
    - "Tentative is off by default, and ticking it saves status tentative".
- [ ] **Step 2:** `npm test -w @maple/web -- calendar`. Expected: FAIL.
- [ ] **Step 3:** Implement the dialog. Check each field with `AppointmentContentSchema` (or the change schema) on submit, and map issues to fields by path.
- [ ] **Step 4:** Rerun the test, then the full checks. Expected: PASS, all successful.
- [ ] **Step 5:** `git commit -m "feat(web): add, change and cancel appointments"`

---

### Task 12: Stack and hand over

- [ ] **Step 1:** Make sure each layer branch holds exactly its tasks: create each branch at its last commit as you go. Then run `gh stack init feat/calendar-screen-1-schema feat/calendar-screen-2-prisma feat/calendar-screen-3-api feat/calendar-screen-4-hooks feat/calendar-screen-5-web`.
- [ ] **Step 2:** Run the full checks on each layer, bottom to top (`git checkout <branch> && npx turbo run lint typecheck test build --concurrency=1`). Expected: all successful on every layer.
- [ ] **Step 3:** Run the final whole-branch review (the execution skill's last step), then ask Jordan before pushing and opening the stacked PRs.
