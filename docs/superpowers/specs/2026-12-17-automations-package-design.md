# Automations package design

## Why

Team and calendar each have a package (`@maple/team`, `@maple/calendar`) that any screen can use: web today, a kiosk or mobile app later. Automations was built inside `apps/web`, so a second screen would have to copy code out of the web app. This change gives automations the same shape.

## Goals

- A new `@maple/automations` package, built like `@maple/calendar`. A kiosk or mobile app could list automations, show runs and build one using only this package and `@maple/library`.
- `apps/web`'s `automations` domain keeps only the screens, the canvas, and how failures are shown (toasts, "may have worked").
- Nothing a person sees changes. The existing component tests keep passing, unchanged apart from imports.

## Non-goals

- No new features or screens, and no change to the API or `@maple/schema`.
- Issue #106 (share settings input kinds through `@maple/schema`). My call: it stays a separate change. After this one, the list it moves lives in `@maple/automations` rather than the web app.
- The chat domain, which is also built inside the web app.

## Approaches

1. **Data hooks only**, as in team and calendar. This is the smallest move, but labels, durations, settings forms and the draft stay in the web app, so a second screen that builds or shows automations would copy them.
2. **Data hooks plus the plain logic** (picked by Jordan). Everything a screen needs except the drawing moves.
3. **Also move the toasts and the double-click guard.** Rejected: the toasts are web UI, and team and calendar leave how failures are shown to the screen.

## What moves to `packages/automations` (`@maple/automations`)

| From `apps/web/app/domains/automations/` | To `packages/automations/src/` |
| --- | --- |
| `api/client.ts`, `hooks/automationsContext.ts`, `ui/AutomationsProvider.tsx` | `context.ts`, `AutomationsProvider.tsx` (named export; `automationsApi` stays internal) |
| `hooks/queries.ts` (`useAutomations`, `useAutomation`, `useRuns` and its refresh rule, keys) | `queries.ts` |
| The request half of `hooks/mutations.ts` | `mutations.ts`: `useSetEnabled(id)`, `useRunNow(id)`, `useSaveAutomation()` as plain TanStack mutations. Never retried, `networkMode: "always"`, and every one refetches `["automations"]` in `onSettled`. `useSetEnabled` also writes the answer into the automation's query. |
| `hooks/describe.ts`, `durations.ts`, `settingsFields.ts`, `useAutomationDraft.ts` and their tests | same names |

- **The package's rules** are calendar's:
  - no Chakra, router, DOM, `window` or toasts;
  - only types from `@maple/identity`, so a refusal is matched by the error's `name`;
  - React and TanStack Query are peer dependencies.
  - It depends on `@maple/schema`, `@maple/library` and `zod`, and has a `CLAUDE.md` like calendar's.
- **Retries.** A refusal is matched by name, not `instanceof`, and is never retried.
- **What stays in the web app.** A small `useChange` wrapper in the web domain keeps today's behaviour around the package's mutations:
  - it ignores a second click while the first is on its way;
  - it shows a toast on failure;
  - it shows the `maybeSaved` banner (decided with `mayHaveWorked`).
- `routes/_layout.tsx` imports `AutomationsProvider` from `@maple/automations`, and the domain's `index.ts` stops exporting it. Both `CLAUDE.md` files are updated.
- **Changeset:** minor bumps for `@maple/automations` and `@maple/web`.

## Left to the builder

The file-by-file order. The package's hook tests use a fake `ApiClient`, as calendar's do (they can't reach the web app's `testApp`).
