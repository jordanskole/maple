# Automations Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move automations' data hooks and plain logic out of `apps/web` into a new `@maple/automations` package, built like `@maple/calendar`.

**Architecture:** `packages/automations` holds the provider, queries, mutations (without toasts) and the screen-independent logic: describe, durations, settings fields and the draft. The web domain keeps its screens and a thin `hooks/mutations.ts` that wraps the package's mutations with the double-click guard, toasts and `maybeSaved`. Its exported names and signatures stay as they are, so the UI files change only their imports.

**Tech Stack:** TypeScript, React 19, TanStack Query 5, Zod 4, Vitest with jsdom, npm workspaces with Turborepo, changesets.

**Spec:** `docs/superpowers/specs/2026-12-17-automations-package-design.md`

## Global Constraints

- **The package's rules:**
  - no Chakra, router, DOM, `window`, `document` or toasts;
  - only `import type` from `@maple/identity`, so a refusal is matched by `error.name === "ApiRequestError"`;
  - React and `@tanstack/react-query` are peer dependencies at the versions `apps/web` uses.
  - Dependencies are `@maple/schema`, `@maple/library` and `zod`.
- **Package files:** `package.json`, `tsconfig.json`, `tsconfig.build.json` and `vitest.config.ts` are copied from `packages/calendar`, with the name `@maple/automations` and version `0.11.0` (the changesets `fixed` group keeps every `@maple/*` version the same).
- **Repo rules:**
  - no `unknown` or `any` in new code;
  - never add to `eslint-suppressions.json`;
  - no real family names or birthdates.
- **Behaviour:** nothing a person sees changes. The web's component tests pass unchanged apart from import paths.
- **Mutations:**
  - never retried;
  - `networkMode: "always"`;
  - in `onSettled` they start invalidating `["automations"]` and don't wait for it.
- **Queries:**
  - `networkMode: "always"` and `refetchOnReconnect: true`;
  - a refusal is never retried; any other error follows the `QueryClient`'s default `retry`, as in `packages/calendar/src/queries.ts` `retryPolicy`.
- **Worktrees lack the root `.env`.** Run each package's own `npm run typecheck|test|lint -w <pkg>` rather than turbo's prisma build.

## Review Focus

1. **Clicking Save twice while the new automation's page is opening** saves once, and the button stays busy until the page opens. This is pinned by the existing `apps/web/.../hooks/mutations.test.tsx`, which Task 3 keeps.
2. **Flipping the switch** shows the new state from the answer straight away, before the refetch. Task 2 has a test for it.
3. **After "Run now"**, runs are refetched every 3 s for 15 s; with no run in progress, they're not refetched. Task 2 tests `refreshAfter`.
4. **A refused request** (`ApiRequestError`) is not retried; a dropped connection is. Task 2 has a test for it.
5. **When the session's client changes**, the hooks use the new client. Task 2 tests a re-render with a new client.

---

### Task 1: Package scaffold and the plain logic

**Files:**
- Create: `packages/automations/{package.json,tsconfig.json,tsconfig.build.json,vitest.config.ts,CLAUDE.md}`, `packages/automations/src/index.ts`
- Move (`git mv`) from `apps/web/app/domains/automations/hooks/` to `packages/automations/src/`:
  - `describe.ts`, `describe.test.ts`
  - `durations.ts`, `durations.test.ts`
  - `settingsFields.ts`, `settingsFields.test.ts`
  - `useAutomationDraft.ts`
- Modify: these web UI files change only their imports, to `@maple/automations`:
  - `AutomationBuilder.tsx`, `AutomationCanvas.tsx`, `AutomationPage.tsx`, `AutomationsPage.tsx`
  - `DurationInput.tsx`, `RunItem.tsx`, `RunTimeline.tsx`
  - `SettingInput.tsx`, `SettingsForm.tsx`, `SettingsPanel.tsx`
- Modify: `apps/web/package.json` (add `"@maple/automations": "*"`).

**Interfaces:**
- Produces: `@maple/automations` exports everything these four files export today, under the same names. That includes `labelOf`, `scheduleOf`, `describeTrigger`, `describeDuration`, `splitDuration`, `UNITS`, `UNIT_MS`, `DurationUnit`, `settingsFields`, `durationFields`, `settingsProblems`, `startingValues`, `SettingsField`, `SettingsValues`, `useAutomationDraft`, `AutomationDraft`, `DraftStep` and `CardId`. Read the files for the full list.
- Inside the package, imports use `.js` suffixes (`./durations.js`).

- [ ] **Step 1: Scaffold the package without sources other than an empty `src/index.ts`; `npm install` at the root to link it.**
- [ ] **Step 2: `git mv` the files and their tests.** Fix the relative imports to `.js`, and have `index.ts` re-export the four modules.
- [ ] **Step 3: Run the moved tests in the package.**
  Run: `npm run test -w @maple/automations && npm run typecheck -w @maple/automations`
  Expected: PASS. These are the same 3 test files that passed in the web app.
- [ ] **Step 4: Run the web typecheck before fixing its imports.**
  Run: `npm run build -w @maple/automations && npm run typecheck -w @maple/web`
  Expected: FAIL with "Cannot find module '../hooks/describe'" (and similar).
- [ ] **Step 5: Point the web imports at `@maple/automations`.** Then run `npm run typecheck -w @maple/web && npm run test -w @maple/web && npm run lint -w @maple/web -w @maple/automations`.
  Expected: PASS.
- [ ] **Step 6: Commit.** `git add -A packages/automations apps/web package-lock.json && git commit -m "refactor(automations): move the plain logic into @maple/automations"`

### Task 2: The package's provider, queries and mutations

**Files:**
- Create in `packages/automations/src/`:
  - `context.ts`: `AutomationsClientContext` and `useAutomationsClient(): ApiClient`, which throws `"Automations hooks must be used inside <AutomationsProvider>."`;
  - `AutomationsProvider.tsx`: `AutomationsProvider({ client, children }: { client: ApiClient; children: ReactNode })`;
  - `api.ts`: `automationsApi(client)`, moved from web `api/client.ts`, not exported from `index.ts`;
  - `queries.ts` and `mutations.ts`;
  - the test file `hooks.test.tsx`.
- Modify: `src/index.ts`.

**Interfaces:**
- Consumes: the `@maple/schema` types and schemas used by web `api/client.ts` today.
- Produces, all exported from `index.ts`:
  - `AutomationsProvider`;
  - `AUTOMATIONS_KEY = ["automations"] as const` and `automationKey(id: string)`;
  - `useAutomations(): UseQueryResult<AutomationSummary[]>`;
  - `useAutomation(id: string): UseQueryResult<AutomationDetail>`;
  - `useRuns(id: string): { runs: UseQueryResult<AutomationRun[]>; watch: () => void }`.
  - Mutations take a common options type, `type MutationCallbacks<R, V> = Pick<UseMutationOptions<R, Error, V>, "onSuccess" | "onError">`, and its callbacks are passed straight to `useMutation`. If `onSuccess` returns a promise, the mutation stays pending until it settles.
    - `useSetEnabled(id: string, options?: MutationCallbacks<AutomationDetail, boolean>): UseMutationResult<AutomationDetail, Error, boolean>` writes the answer into `automationKey(id)` before it calls the caller's `onSuccess`.
    - `useRunNow(id: string, options?: MutationCallbacks<void, void>): UseMutationResult<void, Error, void>`. The API's answer is ignored: `automationsApi.runNow` returns `Promise<void>`.
    - `useSaveAutomation(options?: MutationCallbacks<SaveAutomationResponse, SaveAutomationRequest>): UseMutationResult<SaveAutomationResponse, Error, SaveAutomationRequest>`.
  - `refreshAfter(runs: AutomationRun[], watching: boolean): number | false` is exported from `queries.ts` for the test only, not from `index.ts`. Its constants don't change: 3000, 10 min, 30 000, and a 15 000 watch.

- [ ] **Step 1: Write `hooks.test.tsx`.** Use a `fakeClient` and an `ApiRequestError` class matched by name, as in `packages/calendar/src/hooks.test.tsx`, with placeholder ids. Tests:
  - `it("lists automations, reads one and its runs")`: calls are `GET /v1/automations`, `GET /v1/automations/<id>` and `GET /v1/automations/<id>/runs`.
  - `it("encodes the id in paths")`: id `"a/b"` gives path `/v1/automations/a%2Fb`.
  - `it("switching PATCHes enabled and shows the answer before the refetch")`: after `mutate(false)`, `queryClient.getQueryData(automationKey(id))` equals the PATCH answer, and the call body is `{ enabled: false }`.
  - `it("run now POSTs to the runs and refetches automations")`.
  - `it("saving POSTs the request and waits for the caller's onSuccess")`: an `onSuccess` promise that isn't resolved yet keeps `isPending` true.
  - `it("refreshAfter: every 3 s while watching or a recent run is running, 30 s for an old running run, else false")`.
  - `it("a refusal is not retried")`: one call. `it("a dropped connection follows the app's retry default")`: a plain `Error` with `retry: 1` gives two calls.
  - `it("a mutation is never retried")`.
  - `it("uses a new client after the provider's client changes")`.
  - `it("hooks outside the provider throw")`.
  - `it("the package imports nothing browser-only")`: the same regex as calendar's, plus `toaster`.
- [ ] **Step 2: Run it.** `npm run test -w @maple/automations`. Expected: FAIL, "AutomationsProvider is not exported" (or similar).
- [ ] **Step 3: Implement `context.ts`, `AutomationsProvider.tsx`, `api.ts`, `queries.ts` and `mutations.ts`** to the interfaces above. The retry policy and `CONNECTION` follow calendar's `queries.ts`.
- [ ] **Step 4: Run the checks.** `npm run test -w @maple/automations && npm run typecheck -w @maple/automations && npm run lint -w @maple/automations`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(automations): the provider, queries and mutations in @maple/automations"`

### Task 3: The web domain uses the package

**Files:**
- Modify:
  - `apps/web/app/domains/automations/hooks/mutations.ts`
  - `hooks/mutations.test.tsx`
  - `ui/testApp.tsx`, `ui/AutomationPage.tsx`, `ui/AutomationsPage.tsx`
  - `index.ts`
  - `apps/web/app/routes/_layout.tsx`
  - `apps/web/app/domains/automations/CLAUDE.md`
- Delete: `api/client.ts`, `hooks/automationsContext.ts`, `hooks/queries.ts`, `ui/AutomationsProvider.tsx`.
- Create: `packages/automations/CLAUDE.md` (in the style of calendar's), `.changeset/feat-automations-package.md` (`"@maple/automations": minor` and `"@maple/web": minor`).

**Interfaces:**
- Consumes: Task 2's exports.
- Produces: the web `hooks/mutations.ts` keeps these exact exports:
  - `useSetEnabled(id)`, `useRunNow(id, onStarted)` and `useSaveAutomation(onSaved)` return `{ send, isPending }`;
  - `useSaveAutomation(onSaved)` also returns `maybeSaved`.
  - Each imports the package hook with an alias (`useSaveAutomation as useSaveRequest`), passes its own `onSuccess` and `onError` (the toast, `onUnclear` through `mayHaveWorked`), and keeps the `busy` ref. The busy ref is reset in an `onSettled` passed to `mutate`.

- [ ] **Step 1: Point `mutations.test.tsx` at the package.** The wrapper becomes `<AutomationsProvider client={fakeClient}>`, where `fakeClient`'s `request` answers the POST with `{ automation: { id: "a", name: "x" }, switchOnError: null }` and counts calls. Keep both existing tests and their assertions.
- [ ] **Step 2: Run it.** `npm run test -w @maple/web -- mutations`. Expected: FAIL with "Automations hooks must be used inside <AutomationsProvider>", because the old `hooks/mutations.ts` still reads the web's own context.
- [ ] **Step 3: Rewrite the web domain.**
  - Rewrite `hooks/mutations.ts` as a wrapper over the package.
  - Switch `queries` imports to `@maple/automations`.
  - In `_layout.tsx` and `testApp.tsx`, import `AutomationsProvider` from `@maple/automations`.
  - Drop it from the domain's `index.ts`.
  - Delete the four files.
  - Update both `CLAUDE.md` files: the web one names `@maple/automations` as the data layer and keeps the UI rules. The package one lists its hooks, keys, the retry and offline rules, and that the package has no toasts.
- [ ] **Step 4: Run the checks.** `npm run build -w @maple/automations && npm run typecheck -w @maple/web && npm run test -w @maple/web && npm run lint -w @maple/web -w @maple/automations`. Expected: PASS, with every existing component test unchanged apart from imports. Run `git diff --stat main -- 'apps/web/**/*.test.tsx'` to confirm.
- [ ] **Step 5: Commit.** `git commit -m "refactor(web): automations screens use @maple/automations"`
