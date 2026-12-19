# "Wait until" Implementation Plan

**Spec:** `docs/superpowers/specs/2026-12-18-wait-until-design.md`

## Task 1: Stop a waiting run when its automation is switched off (`fix/stop-waiting-runs`)

- `InstanceStore.isEnabled(id: string): Promise<boolean>` in `apps/durable-functions/src/instances/store.ts`: whether the instance's automation is on now. Prisma reads the definition's `enabled`; the memory store takes `{ enabled?: () => boolean }`, on by default.
- `runReactor`: after `ctx.wait`, the step `still-on-<n>` asks it, unless the event is `Core.Schedule.Fired` with `manual: true`. Off fails the wait step with the spec's sentence.
- Tests (`reactor.test.ts`): off while waiting stops before the next action and is recorded; still on carries on; a run by hand carries on while off. `prisma-store.int.test.ts`: `isEnabled` follows the definition.

## Task 2: The "Wait until" action (`feat/wait-until`)

- `packages/library/src/core/schedule.ts`: `nextOccurrence(settings: ScheduleSettings, after: Date): Date`, strictly later than `after`.
- `packages/library/src/core/wait-until.ts`: `waitUntil`, type `waitUntil`, label "Wait until", `params: ScheduleSettingsSchema`, `handledByRunner: true`, permission as `wait`. Added to `core`.
- `runReactor`: the step `wait-length-<n>` returns the milliseconds to `nextOccurrence(settings, new Date())`, then `ctx.wait`.
- `packages/automations/src/describe.ts`: `describeParams` gives "Tue, Thu at 5:00 PM, America/Chicago".
- Tests: the next match later today, on the next chosen day, a week later for the same day, at exactly the time, in another zone than UTC, across both clock changes; the runner waits that long and reads the clock once; the description; the builder saves the settings.
