# One unreadable appointment no longer blanks the calendar: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A client reads every appointment in a list that it can, leaves out the rest, and the agenda says when it left some out.

**Architecture:** A new client-side read schema in `@maple/schema` parses each appointment on its own and adds `unreadable: boolean`. `useAppointments` in `@maple/calendar` parses with it. The web agenda page shows a line when the flag is set. The wire shape and the server don't change.

**Tech Stack:** TypeScript, Zod 4, TanStack Query 5, React with Chakra v3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-calendar-unreadable-appointments-design.md`

## Global Constraints

- No `unknown` or `any` outside tests. Never add to `eslint-suppressions.json`.
- `AppointmentListResponseSchema` and the `AppointmentListResponse` type stay exactly as they are, because the server builds responses with that type.
- The notice's copy is exactly: `Some appointments can't be shown on this device. Update the app to see them.`
- The notice gives no count.
- The stack has four layers, bottom to top:
  1. the spec and plan
  2. schema
  3. `@maple/calendar`
  4. web
- Each layer gets its own changeset (patch), and each must pass `npx turbo run lint typecheck test build --concurrency=1` on its own.

## Review Focus

- **A response whose `members` is malformed, or whose `timeZone` isn't a string or null,** must still fail the whole parse, not be swallowed. Task 1 tests this. (A well-formed household zone the device doesn't know is out of scope; see the spec's non-goals.)
- **An element that isn't even an object** (`null`, a string) counts as unreadable, without throwing. Task 1 tests this.
- **Every appointment on a page unreadable:** the notice shows instead of "Nothing on …". Task 3 tests this.
- **A readable page next to an unreadable one:** only the page with the bad appointment shows the notice. The per-page rendering covers this; no extra test.
- **An unreadable appointment must not reach `agendaDays`** (where `toUtcRange` would throw on an unknown zone). Task 1's filter guarantees this, and Task 3's test with an unknown zone exercises it end to end.

---

### Task 1: `AppointmentListReadSchema` (layer 2: schema)

**Files:**
- Modify: `packages/schema/src/api/calendar.ts` (after `AppointmentListResponseSchema`)
- Test: `packages/schema/src/api/calendar.test.ts`
- Create: `.changeset/fix-calendar-unreadable-appointments-schema.md` (`@maple/schema`: patch)

**Interfaces:**
- Produces:
  - `AppointmentListReadSchema` (a Zod schema whose output is `AppointmentListRead`)
  - `type AppointmentListRead = z.output<typeof AppointmentListReadSchema>`, which is `AppointmentListResponse & { unreadable: boolean }`
  - The `appointments` field is `Appointment[]`.

- [ ] **Step 1: Write the failing tests** in a `describe("AppointmentListReadSchema")`. Use a `stored` appointment built as `{ ...validContent, id: APPOINTMENT, version: 1 }`.
  - `"keeps the readable appointments and flags an unknown zone"`: parse `{ timeZone: "America/Detroit", appointments: [stored, { ...stored, timing: { ...stored.timing, timeZone: "Mars/Olympus_Mons" } }], members: [] }`. Expect `appointments` to equal `[stored]` and `unreadable` to be `true`.
  - `"flags a timing kind it doesn't know"`: the second element's timing is `{ kind: "repeating", rule: "FREQ=WEEKLY" }`. Same expectations.
  - `"flags an element that isn't an appointment"`: `appointments: [null, "x", stored]`. Expect `[stored]` and `true`.
  - `"is not flagged when every appointment reads"`: expect `unreadable` to be `false`.
  - `"still refuses malformed members"`: `members: [{ id: "nope" }]` gives `success: false`.
- [ ] **Step 2: Run** `npx vitest run src/api/calendar.test.ts` in `packages/schema`. Expected: FAIL, because `AppointmentListReadSchema` is not exported.
- [ ] **Step 3: Implement it.**
  - Write `AppointmentListResponseSchema.extend({ appointments: z.array(AppointmentSchema.nullable().catch(null)) })`, then `.transform` the result to drop the nulls and set `unreadable` when any were dropped.
  - Export it and `AppointmentListRead` through `packages/schema/src/api/calendar.ts` (`api/index.ts` already re-exports the file).
  - Doc comment: "Read by clients. An appointment this runtime can't parse (a zone its time zone data lacks, a newer timing kind) is left out and flagged, so one doesn't blank the list."
- [ ] **Step 4: Run the tests again.** Expected: PASS. Then run `npm run lint` and `npm run typecheck` in `packages/schema`, and expect them clean.
- [ ] **Step 5: Commit** `fix(schema): a client reads each listed appointment on its own, and flags the ones it can't`, with the changeset.

### Task 2: `useAppointments` returns the read shape (layer 3: `@maple/calendar`)

**Files:**
- Modify: `packages/calendar/src/queries.ts` (`useAppointments`)
- Test: `packages/calendar/src/hooks.test.tsx`
- Modify: `packages/calendar/CLAUDE.md` (the queries line: it leaves out what it can't read and sets `unreadable`)
- Create: `.changeset/fix-calendar-unreadable-appointments-calendar.md` (`@maple/calendar`: patch)

**Interfaces:**
- Consumes: `AppointmentListReadSchema` and `AppointmentListRead` from Task 1.
- Produces: `useAppointments({ from, to }): UseQueryResult<AppointmentListRead>`.

- [ ] **Step 1: Write the failing tests.**
  - Add `expect(result.current.data?.unreadable).toBe(false)` to "lists a range with from and to in the query".
  - New test `"leaves out an appointment it can't read, and says so"`: the fake client answers the list with `[appointment, { ...appointment, timing: { ...appointment.timing, timeZone: "Mars/Olympus_Mons" } }]`. Expect `data.appointments` to equal `[appointment]` and `data.unreadable` to be `true`.
- [ ] **Step 2: Run** `npx vitest run src/hooks.test.tsx` in `packages/calendar`. Expected: FAIL. Today the whole list errors on the second element, and `unreadable` is undefined.
- [ ] **Step 3: Implement it.** Swap the schema and the return type in `useAppointments`.
- [ ] **Step 4: Run the tests again,** then lint and typecheck. Expected: PASS and clean.
- [ ] **Step 5: Commit** `fix(calendar): useAppointments leaves out what it can't read and flags it`, with the changeset and the CLAUDE.md line.

### Task 3: The agenda says when it left some out (layer 4: web)

**Files:**
- Modify: `apps/web/app/domains/calendar/ui/CalendarPage.tsx` (`AgendaPage`)
- Test: `apps/web/app/domains/calendar/ui/CalendarPage.test.tsx`
- Create: `.changeset/fix-calendar-unreadable-appointments-web.md` (`@maple/web`: patch)

**Interfaces:**
- Consumes: `useAppointments` returning `AppointmentListRead` (Task 2).

- [ ] **Step 1: Write the failing tests.** Both use the existing `server({ appointments })` helper, with `const lost = appointment({ timing: { kind: "timed", start: "2026-12-15T14:00", end: null, timeZone: "Mars/Olympus_Mons" } })`.
  - `"shows what it can read, and says some can't be shown"`: give `[appointment(), lost]`. Expect the readable appointment's title, and the exact notice text from Global Constraints.
  - `"says some can't be shown instead of nothing on"`: give `[lost]`. Expect the notice, and no `"Nothing on from Tue Dec 15 to Mon Jan 4."`.
- [ ] **Step 2: Run** `npx vitest run app/domains/calendar/ui/CalendarPage.test.tsx` in `apps/web`. Expected: FAIL (no notice).
- [ ] **Step 3: Implement it.** In `AgendaPage`, render the notice as `Text color="fg.muted"` above the days when `list.data.unreadable` is true. When there are no days, show the notice in place of "Nothing on …".
- [ ] **Step 4: Run the tests again,** then the full check (`npx turbo run lint typecheck test build --concurrency=1`). Expected: all pass.
- [ ] **Step 5: Commit** `fix(web): the agenda says when some appointments can't be shown on this device`, with the changeset. Remove the zone-data item from the memory file `calendar-followups.md` (it is outside the repo).
