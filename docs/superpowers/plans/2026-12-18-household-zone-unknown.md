# A household time zone the device doesn't know: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a device that doesn't know the household's time zone, the Calendar screen says so instead of breaking.

**Architecture:** `useHousehold` in `@maple/calendar` adds `timeZoneUnknown` with TanStack Query's `select`, so the cache still holds the API's shape. `CalendarPage` in the web app checks the flag before it uses the zone.

**Tech Stack:** TypeScript, TanStack Query 5, React with Chakra v3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-household-zone-unknown-design.md`

## Global Constraints

- No `unknown` or `any` outside tests. Never add to `eslint-suppressions.json`.
- `@maple/schema`, the server and the database don't change.
- The copy is exactly: `This device doesn't know your household's time zone (<zone>). Update the app to see the calendar.`
- The stack, bottom to top: the spec and plan, `@maple/calendar`, web. The two code layers each get a patch changeset.
- Each layer passes `npx turbo run lint typecheck test build --concurrency=1`.
- The repo has no formatter config: don't run Prettier.

## Review Focus

- **A parent on an old device** must not see the zone chooser. Task 2 tests this.
- **A household with no zone yet** still gets the chooser, or the kid's message. The flag is false for null (Task 1), and the existing page tests cover the screen.
- **The zone changes to one the device doesn't know while the page is open:** the message replaces the list and any open dialog. Task 2 tests the list.
- **The zone changes to a known one while the message shows:** the calendar appears after the next refetch. The flag is worked out from the current data, and Task 2 tests that a dialog open before does not come back.

---

### Task 1: `useHousehold` says when the zone isn't known here

**Files:**
- Modify: `packages/calendar/src/queries.ts`, `packages/calendar/src/index.ts`, `packages/calendar/CLAUDE.md`
- Test: `packages/calendar/src/hooks.test.tsx`
- Create: `.changeset/fix-household-zone-unknown-calendar.md` (`@maple/calendar`: patch)

**Interfaces:**
- Consumes: `isTimeZone(name: string): boolean` from `@maple/schema`.
- Produces: `type HouseholdRead = HouseholdResponse & { timeZoneUnknown: boolean }`, exported from the package, and `useHousehold(): UseQueryResult<HouseholdRead>`.

- [ ] **Step 1: Write the failing test** `"says when the household's zone isn't one this device knows"`, with `it.each` over the zone the fake client answers:
  - `"Mars/Olympus_Mons"`: `data` equals `{ ...household, timeZone: "Mars/Olympus_Mons", timeZoneUnknown: true }`
  - `"America/Detroit"`: `timeZoneUnknown` is `false`
  - `null`: `timeZoneUnknown` is `false`
- [ ] **Step 2: Run** `npx vitest run src/hooks.test.tsx` in `packages/calendar`. Expected: the three new cases FAIL, because `timeZoneUnknown` is undefined.
- [ ] **Step 3: Implement it** with a module-level `select` function, so its identity is stable between renders. The hook's doc comment says what the flag means, and that a screen must not offer to choose a zone when it is set.
- [ ] **Step 4: Run the tests, lint and typecheck** in `packages/calendar`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `fix(calendar): useHousehold says when this device doesn't know the household's zone`, with the changeset and the `useHousehold` entry in `CLAUDE.md`.

### Task 2: The Calendar screen says so

**Files:**
- Modify: `apps/web/app/domains/calendar/ui/CalendarPage.tsx` (`Calendar`), `apps/web/app/domains/calendar/CLAUDE.md`
- Test: `apps/web/app/domains/calendar/ui/CalendarPage.test.tsx`
- Create: `.changeset/fix-household-zone-unknown-web.md` (`@maple/web`: patch)

**Interfaces:**
- Consumes: `useHousehold().data.timeZoneUnknown` (Task 1). The web tests read the built package, so run `npm run build --workspace=@maple/calendar` first.

- [ ] **Step 1: Write the failing tests** with the existing `server({ timeZone })` helper and the zone `"Mars/Olympus_Mons"`.
  - `"says so when this device doesn't know the household's zone"`, run for a parent and for `KID`. Expect the exact copy; no `combobox`, no "Add" button and no "Show more" button; and no request whose path starts with `/v1/calendar/appointments`.
  - `"replaces the list when the zone becomes one this device doesn't know"`: start with Detroit and one appointment, change the server's zone, then refetch the household. Expect the copy, and the appointment gone.
- [ ] **Step 2: Run** `npx vitest run app/domains/calendar/ui/CalendarPage.test.tsx` in `apps/web`. Expected: FAIL, with `Intl`'s invalid time zone error.
- [ ] **Step 3: Implement it.** In `Calendar`, the zone handed to the Add button, `Agenda` and `AppointmentDialog` is null when the flag is set. The chooser and the kid's message show only when the household's own `timeZone` is null. The new text is `Text color="fg.muted"`.
- [ ] **Step 4: Run the tests, then the full check.** Expected: all pass.
- [ ] **Step 5: Commit** `fix(web): the calendar says when this device doesn't know the household's time zone`, with the changeset and the `CLAUDE.md` line.
