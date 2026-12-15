# Step Labels and Plain-Word Waits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every trigger and action a label the app shows instead of its code name, and show and enter a wait as a number with a unit.

**Architecture:** `label` joins `description` on `EventDef` and `ActionDef` in `@maple/schema`, and each library sets it. The web app looks labels up in `registries` and falls back to the type. A new form input, `duration`, is chosen by `.meta({ input: "duration" })`; it shows milliseconds as a number with a unit, and `describeParams` uses the same conversion.

**Tech Stack:** TypeScript, Zod 4 (`z.toJSONSchema`, `.meta()`), React 19, Chakra UI v3 (`Input`, `NativeSelect`), Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-step-labels-design.md`

## Global Constraints

- Stored data doesn't change: types and `durationMs` stay as they are. No API or runner logic changes.
- No new `unknown` or `any`, no new lint suppressions, no new dependency.
- Web: one component per file, `<Stack direction="…">`, semantic tokens.
- Placeholder names and places only in tests.
- One `gh stack` in this worktree, four layers: docs, labels in schema and libraries (Tasks 1–2), labels in the web app (Task 3), and waits (Task 4). Each code layer has its changeset.
- Run build, typecheck, lint and all tests before each push.

## Review Focus

- A trigger or action the libraries don't have shows its type everywhere, with no throw. The existing page test covers the page; Task 3 adds the timeline and `labelOf`.
- A wait that isn't a whole number of seconds (1500 ms) shows "1.5 seconds" and opens as 1.5 seconds. Covered in Task 4.
- The unit is kept while the number is empty, and applies to what is typed next. Covered in Task 4's builder test.
- A cleared number still makes the card show the problem, not "0 seconds". The existing builder test is extended to a wait in Task 4.
- A label of only spaces is refused when the libraries load. Covered in Task 1.

---

### Task 1: `label` in the schema

**Files:**
- Modify: `packages/schema/src/automations/events.ts`, `actions.ts`, `library.ts`, `test-fixtures.ts`, `CLAUDE.md`
- Test: `packages/schema/src/automations/library.test.ts`, `events.test.ts`

**Interfaces:**
- Produces: `EventDef.label: string` and `ActionDef.label: string`, both required. `createRegistries` throws `Event "<type>" needs a label` / `Action "<type>" needs a label` when `label.trim() === ""`.

- [ ] **Step 1: Write the failing tests** in `library.test.ts`: give the `event` and `action` helpers a `label` ("Thing" / "Note it"), then:

```ts
it("refuses a trigger or action with a blank label", () => {
  expect(() => createRegistries([{ name: "x", events: [{ ...event("A.B.C"), label: "  " }], actions: [] }])).toThrow('Event "A.B.C" needs a label');
  expect(() => createRegistries([{ name: "x", events: [], actions: [action({ label: "" })] }])).toThrow('Action "noteIt" needs a label');
});
```

- [ ] **Step 2: Run it.** `cd packages/schema && npx vitest run src/automations/library.test.ts`. Expected: FAIL, nothing is thrown.
- [ ] **Step 3: Implement.** Add `label: string` with a doc comment ("What people see: short, in sentence case; an action's starts with a verb") to both types, add the check in `createRegistries`, add labels to `test-fixtures.ts` ("Thing happened", "Clock ticked", "Note it") and `events.test.ts`, and add `label` to the Libraries section of the schema's `CLAUDE.md`.
- [ ] **Step 4: Run** the schema package's tests and typecheck. Expected: PASS. Other packages fail to compile until Task 2.
- [ ] **Step 5:** Commit nothing yet. Task 2 lands in the same commit, so every commit builds.

### Task 2: Labels on every trigger and action

**Files:**
- Modify: `packages/library/src/core/schedule.ts`, `core/wait.ts`, `weather/get-forecast.ts`, `packages/library/CLAUDE.md`, `apps/durable-functions/src/test-entries.ts`
- Test: `packages/library/src/index.test.ts`
- Create: `.changeset/step-labels.md` (`@maple/schema` minor, `@maple/library` minor, `@maple/durable-functions` patch)

**Interfaces:**
- Consumes: `label` from Task 1.
- Produces: labels "On a schedule", "Get the forecast" and "Wait", and the test-only "Test run", "Write a note" and "Always fail".

- [ ] **Step 1: Write the failing test** in `index.test.ts`:

```ts
it("give each trigger and action a label", () => {
  expect(registries.events.get("Core.Schedule.Fired")?.label).toBe("On a schedule");
  expect(registries.actions.get("getForecast")?.label).toBe("Get the forecast");
  expect(registries.actions.get("wait")?.label).toBe("Wait");
});
```

Also extend "have no test entries" to check `label` as well as `type` and `description`.
- [ ] **Step 2: Run it.** `cd packages/library && npx vitest run`. Expected: FAIL (a type error and undefined labels).
- [ ] **Step 3: Implement** the labels above. Add to the library's `CLAUDE.md`: "Every event and action has a `label`, what people see."
- [ ] **Step 4: Run** build, typecheck, lint and all tests from the root. Expected: all pass.
- [ ] **Step 5: Commit** Tasks 1 and 2 together: `feat(schema): give every trigger and action a label`.

### Task 3: The web app shows labels

**Files:**
- Modify in `apps/web/app/domains/automations/`: `hooks/describe.ts`, `ui/PickerPanel.tsx`, `ui/AutomationBuilder.tsx`, `ui/AutomationCanvas.tsx`, `ui/SettingsPanel.tsx`, `ui/AutomationPage.tsx`, `ui/RunTimeline.tsx`, `CLAUDE.md`
- Test: `hooks/describe.test.ts`, `ui/AutomationBuilder.test.tsx`, `ui/AutomationPage.test.tsx`
- Create: `.changeset/step-labels-web.md` (`@maple/web` minor)

**Interfaces:**
- Consumes: `label` on `registries` entries.
- Produces: `labelOf(kind: "event" | "action", type: string): string` in `hooks/describe.ts`, returning the label, or `type` when the libraries don't have it. `PickerEntry` becomes `{ type: string; label: string; description: string }`.

- [ ] **Step 1: Write the failing tests.**
  - `describe.test.ts`: `labelOf("action", "getForecast")` is `"Get the forecast"`, `labelOf("event", "Core.Schedule.Fired")` is `"On a schedule"`, `labelOf("action", "logNote")` is `"logNote"`. `describeStart` keeps its four cases.
  - `AutomationBuilder.test.tsx`: the helpers pick `/^Get the forecast/` and `/^On a schedule/` and open the card `"Get the forecast"`. The settings panel's heading is "Get the forecast".
  - `AutomationPage.test.tsx`: the page shows `"1. Get the forecast"`. The timeline's steps are titled "Get the forecast" and "Wait". A run of an action the libraries don't have keeps `logNote` as its step's title. The existing "copes with…" test still expects `Maple.Test.Triggered` and `1. logNote`.
- [ ] **Step 2: Run them.** `cd apps/web && npx vitest run app/domains/automations`. Expected: FAIL on the new names.
- [ ] **Step 3: Implement.** Use `labelOf` for:
  - the picker entries (show `label`, then `description`)
  - the card title in `cardData`
  - `Drawer.Title`
  - the action line on the page
  - `describeTrigger`'s fallback
  - `RunStep`'s title
  - `describeStart`'s fallback

  Add a line to the domain's `CLAUDE.md`: show `labelOf`, never the raw type.
- [ ] **Step 4: Run** build, typecheck, lint and all tests. Expected: all pass.
- [ ] **Step 5: Commit** `feat(web): show triggers and actions by their labels`.

### Task 4: Waits in plain words

**Files:**
- Create: `apps/web/app/domains/automations/hooks/durations.ts`, `hooks/durations.test.ts`, `ui/DurationInput.tsx`
- Modify: `hooks/settingsFields.ts`, `hooks/describe.ts` (`describeParams`), `ui/SettingInput.tsx`, the domain's `CLAUDE.md`, `packages/library/src/core/wait.ts`, `packages/library/CLAUDE.md`
- Test: `hooks/settingsFields.test.ts`, `hooks/describe.test.ts`, `ui/AutomationBuilder.test.tsx`, `ui/AutomationPage.test.tsx`
- Create: `.changeset/plain-waits.md` (`@maple/web` minor, `@maple/library` patch)

**Interfaces:**
- Produces:
  - `type DurationUnit = "seconds" | "minutes" | "hours"`
  - `UNIT_MS: Record<DurationUnit, number>`
  - `splitDuration(ms: number): { amount: number; unit: DurationUnit }`: the largest unit that divides `ms` exactly, else seconds.
  - `describeDuration(ms: number): string`: "1 minute", "90 seconds", "1.5 seconds", "2 hours".
  - `SettingsField.input` gains `"duration"`.

- [ ] **Step 1: Write the failing tests.**
  - `durations.test.ts`, as `it.each`:

    | ms | split | words |
    | --- | --- | --- |
    | 1000 | 1 seconds | 1 second |
    | 60000 | 1 minutes | 1 minute |
    | 90000 | 90 seconds | 90 seconds |
    | 5400000 | 90 minutes | 90 minutes |
    | 7200000 | 2 hours | 2 hours |
    | 1500 | 1.5 seconds | 1.5 seconds |

  - `settingsFields.test.ts`: wait's field is `{ name: "durationMs", title: "How long", input: "duration" }`.
  - `describe.test.ts`: `describeParams({ type: "wait", durationMs: 60000 })` is `"1 minute"`. `describeParams({ type: "logNote", text: "hi" })` is `"hi"`.
  - `AutomationBuilder.test.tsx`: add a wait, choose "minutes", type 5, then save. The body has `{ type: "wait", durationMs: 300000 }`, and the card says "5 minutes". Clearing the number shows "How long: Enter a value" on the card.
  - `AutomationPage.test.tsx`: an automation with a 60000 ms wait shows "1. Wait" and "1 minute".
- [ ] **Step 2: Run them.** `cd apps/web && npx vitest run app/domains/automations`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `wait.ts`: `durationMs: z.number().int().positive("Enter a time longer than 0").meta({ title: "How long", input: "duration" })`.
  - `settingsFields.ts`: `input: "duration"` is taken for a number or integer.
  - `DurationInput`: a number `Input` and a `NativeSelect` of units, side by side, under one `Field.Label`. The unit is kept in state, starting from `splitDuration(value)` (or minutes when empty). It sends `Math.round(amount * UNIT_MS[unit])`, or `undefined` when the number is empty. `SettingInput` renders it for `input === "duration"`.
  - `describeParams` looks up the action's params schema. For a field whose input is `duration`, it writes `describeDuration`. Without a schema, it does what it does today.
  - Docs: in both `CLAUDE.md` files, `input: "duration"` is for a number of milliseconds.
- [ ] **Step 4: Run** build, typecheck, lint and all tests. Expected: all pass.
- [ ] **Step 5: Commit** `feat(web): show and enter a wait as a time with a unit`.

### Task 5: Check it in the running app

- [ ] Start Postgres, the API and the web app as in the README "Run it". Build an automation with a schedule, a forecast and a 5-minute wait. Check the picker, cards, settings title, the page ("1. Wait", "5 minutes") and a run's timeline. Check light, dark and 390 px. Stop what you started.
