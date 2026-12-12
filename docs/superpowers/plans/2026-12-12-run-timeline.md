# Run Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the steps of an automation's run as a Chakra Timeline, starting with what started it.

**Architecture:** `RunItem` keeps the row that opens and closes. Its content moves to `RunTimeline`, which puts the steps in order, each drawn by `RunStep`. `describeStart` finds the words for the first step.

**Tech Stack:** React 19, Chakra UI v3 (`Timeline`, `Spinner`), `@tabler/icons-react`, Zod 4 schemas from `@maple/library`, Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-12-run-timeline-design.md`

## Global Constraints

- Only `apps/web` changes, plus a changeset. No new dependency.
- Icons from `@tabler/icons-react` only. One component per file, `export default function Name()`.
- `<Stack direction="…">`, not `HStack` or `VStack`. Semantic tokens for color.
- No new `unknown` or `any`, and no new lint suppressions.
- Placeholder names and places only in tests.
- Work in a worktree. The docs are the bottom PR; the code is the one above it.

## Review Focus

- A trigger the libraries don't have, or whose data doesn't parse: show its type, never throw.
- A run that failed with no failed action: its reason is shown, before the actions that didn't run.
- A failed action: its error appears once, not again as "Run failed".
- A run with no actions listed: the start still shows.
- State without color: `pending`, `running` and `failed` as text, "done" as the icon's label.

---

### Task 1: The words for a run's start

**Files:**
- Modify: `apps/web/app/domains/automations/hooks/describe.ts`
- Test: `apps/web/app/domains/automations/hooks/describe.test.ts`

**Interfaces:**
- Produces: `describeStart(trigger: AutomationRun["trigger"]): string`

- [ ] **Step 1: Write the failing test**

```ts
it.each([
  ["Core.Schedule.Fired", { scheduledAt: "2026-12-12T14:00:00.000Z", manual: true }, "Started by hand"],
  ["Core.Schedule.Fired", { scheduledAt: "2026-12-12T14:00:00.000Z", manual: false }, "Started on schedule"],
  ["Core.Schedule.Fired", {}, "Started by Core.Schedule.Fired"],
  ["Maple.Test.Triggered", { note: "x" }, "Started by Maple.Test.Triggered"],
])("says what started a run: %s %j", (type, data, words) => {
  expect(describeStart({ type, data })).toBe(words);
});
```

- [ ] **Step 2: Run it.** `cd apps/web && npx vitest run app/domains/automations/hooks/describe.test.ts`. Expected: FAIL, `describeStart` is not a function.
- [ ] **Step 3: Implement `describeStart`.** Only for `scheduleFired.type`, read the data with `scheduleFired.data.safeParse`.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(web): say what started a run`

### Task 2: The timeline

**Files:**
- Create: `apps/web/app/domains/automations/ui/RunTimeline.tsx`, `apps/web/app/domains/automations/ui/RunStep.tsx`
- Modify: `apps/web/app/domains/automations/ui/RunItem.tsx`, `apps/web/app/domains/automations/CLAUDE.md`
- Create: `.changeset/run-timeline.md` (`"@maple/web": minor`)
- Test: `apps/web/app/domains/automations/ui/AutomationPage.test.tsx`

**Interfaces:**
- Consumes: `describeStart` (Task 1); `formatTime`, `formatDuration`; `ActionResult` (unchanged)
- Produces:
  - `RunTimeline({ run: AutomationRun; timeZone?: string })`
  - `RunStep({ state: "started" | "done" | "failed" | "running" | "pending"; title: string; note?: string; children?: ReactNode })`

- [ ] **Step 1: Write the failing tests** in `AutomationPage.test.tsx`, with this helper:

```ts
const steps = async () => within(await screen.findByRole("list", { name: "Steps" })).getAllByRole("listitem").map((step) => step.textContent);

it("shows a run's steps in order, from what started it", async () => {
  const trigger = { type: "Core.Schedule.Fired", data: { scheduledAt: "2026-12-12T14:00:00.000Z", manual: true } };
  const waiting = action({ position: 1, type: "wait", status: "running", finishedAt: null, output: null });
  const next = action({ position: 2, status: "pending", startedAt: null, finishedAt: null, output: null });
  setup({ runs: [run({ status: "running", finishedAt: null, trigger, actions: [action(), waiting, next] })] });
  expect(await steps()).toEqual([
    "Started by hand8:00 AM",
    expect.stringMatching(/^getForecast0\.4sChicago, Illinois: high 56°/),
    "waitrunning since 8:00 AM",
    "getForecastpending",
  ]);
  expect(screen.getByRole("img", { name: "done" })).toBeTruthy();
});

it("puts a failure that belongs to no action before the actions that didn't run", async () => {
  const next = action({ status: "pending", startedAt: null, finishedAt: null, output: null });
  setup({ runs: [run({ status: "failed", error: "Invalid automation config: x", actions: [next] })] });
  expect(await steps()).toEqual(["Started by Core.Schedule.Fired8:00 AM", "Run failedInvalid automation config: x", "getForecastpending"]);
});

it("shows a failed action's error once, on its step", async () => {
  const failed = action({ status: "failed", output: null, error: "boom" });
  setup({ runs: [run({ status: "failed", error: "Action 0 (getForecast) failed: boom", actions: [failed] })] });
  expect(await steps()).toEqual(["Started by Core.Schedule.Fired8:00 AM", "getForecastfailed, 0.4sboom"]);
});
```

  Change the existing `"since 8:00 AM"` checks to `"running since 8:00 AM"`.

- [ ] **Step 2: Run them.** `cd apps/web && npx vitest run app/domains/automations/ui/AutomationPage.test.tsx`. Expected: the three new tests FAIL with no list named "Steps", and the "looks again every 3 seconds" test FAILS on the new text.
- [ ] **Step 3: Implement `RunStep`**: one `Timeline.Item` (`as="li"`) with `Timeline.Connector` (`Separator`, `Indicator`) and `Timeline.Content`. `title` and `note` go in `Timeline.Title`, the note muted and of normal weight; `children` go below.

  | `state` | Indicator | `colorPalette` |
  | --- | --- | --- |
  | `started` | `IconPlayerPlay`, hidden from screen readers | `gray` |
  | `done` | `IconCheck`, `role="img"`, `aria-label="done"` | `green` |
  | `failed` | `IconX`, hidden (the note or title says it) | `red` |
  | `running` | Chakra `Spinner` `size="xs"`, hidden (the note says it) | `blue` |
  | `pending` | `IconPointFilled`, hidden (the note says it) | `gray` |

- [ ] **Step 4: Implement `RunTimeline`**: `Timeline.Root` (`as="ol"`, `aria-label="Steps"`, `variant="subtle"`). The steps in order: the start; the actions that aren't `pending`; "Run failed" with `run.error`, only when the run has an error and no action has one; the `pending` actions. Notes: `0.4s`; `failed, 0.4s`; `running since 8:00 AM`; `pending`. A done action with no times has no note.
- [ ] **Step 5: Use it in `RunItem`** in place of everything inside `Collapsible.Content`, keeping that padding. Remove what is no longer used.
- [ ] **Step 6: Run the tests.** Expected: PASS. If an old test now finds a text twice, fix the test's query, not the page.
- [ ] **Step 7: Update the domain's `CLAUDE.md`** (the automation page's line: a run is a timeline, from what started it) and add the changeset.
- [ ] **Step 8: Run every check.** `npm run build && npm run typecheck && npm run lint && npm test`. Expected: all pass, and `apps/web/eslint-suppressions.json` is unchanged.
- [ ] **Step 9: Look at it** in the running app, in light and dark mode and at phone width, with a finished, a failed and a running run. Expected: the line joins the icons, nothing overflows, and the row still opens and closes. Show Jordan a screenshot.
- [ ] **Step 10: Commit.** `feat(web): show a run as a timeline`

### Task 3: Ship

- [ ] **Step 1:** Submit the two branches with `gh stack submit --auto --open`: `feat/run-timeline-1-design` (these documents), then `feat/run-timeline-2-web`.
- [ ] **Step 2:** Look after both with `pr-shepherd`.
