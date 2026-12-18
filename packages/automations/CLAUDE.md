# @maple/automations

Everything a screen needs for automations except the drawing: the hooks on TanStack Query and the plain logic for showing and building one. The web screens are `apps/web`'s `automations` domain; mobile or a kiosk would use the same package. It sits between the screens and the API (`packages/schema/src/api/automations.ts`, routes in `apps/functions/src/automations/`), and reads the triggers and actions from `@maple/library`.

- `AutomationsProvider({ client, children })` takes the `ApiClient` for the current session (`@maple/identity`), inside a `QueryClientProvider`. If the client changes, the hooks use the new one. Hooks outside it throw.
- **Queries:**
  - `useAutomations` (`["automations"]`) and `useAutomation(id)` (`["automations", id]`).
  - `useRuns(id)` (`["automations", id, "runs"]`) returns `{ runs, watch }`. The runs are refetched every 3 seconds while one started under 10 minutes ago is in progress, every 30 seconds while an older one is, and every 3 seconds for 15 seconds after `watch()`.
  - An error the API answered (`ApiRequestError`, matched by name) is not retried; other errors follow the app's default.
- **Mutations:**
  - `useSetEnabled(id)` writes the answer into the automation's query straight away. `useRunNow(id)` ignores the API's answer. `useSaveAutomation()` saves a new automation, and saving twice makes two.
  - Each takes optional `onSuccess` and `onError` (`MutationCallbacks`). If `onSuccess` returns a promise, the mutation stays pending until it settles.
  - Never retried, no optimistic updates. Every one starts a refetch of `["automations"]` in `onSettled` without waiting for it.
  - **No toasts and no click guard:** the screen decides how a failure shows and stops a second click.
- **Plain logic:**
  - `labelOf` and the `describe*` and `format*` functions put triggers, actions, runs and times into words. Show a trigger or action by its label, never its type; an unknown type shows its type and never throws.
  - `durations.ts` turns milliseconds into words and back.
  - `settingsFields` makes a settings form from a schema's `z.toJSONSchema` (its `input` metadata, and its `format`, one of `SETTING_FORMATS` in `@maple/schema`, pick the special inputs), and throws on a type the form can't show. A test checks every shipped trigger and action.
  - `useAutomationDraft` holds a draft and checks it with `validateAutomationConfig` on every change. `problemsOf(card)` and `resultsOf(card)` give one step's problems (each with its path, such as `card.blocks.1.items`) and what its placeholders may use.
  - `stepNames.ts` names a step when it is added (`getForecast` → `forecast`, then `forecast2`). Renaming one rewrites the placeholders of the steps after it, and does nothing while the name is invalid or taken. Removing one leaves later placeholders alone, and the check says what is wrong.
  - `insertOptions.ts` turns results into the "Insert a result" menu's choices and puts one in a text. Inside an `{{#each}}` it offers the item's fields first.
  - `card.ts` is the card while it is written. A card without blocks is `undefined`, because the schema needs one.
- **Offline** is a failure, not a wait: `networkMode: "always"`, and queries load again on reconnect.
- **Responses** are parsed with `@maple/schema` through `ApiClient.request`; errors reach the caller unchanged. Ids go into paths with `encodeURIComponent`.
- **Nothing tied to the browser or the web app:** no Chakra, no router, no DOM, `window` or toasts, and only types from `@maple/identity`. A test reads the sources to check.
- React and `@tanstack/react-query` are peer dependencies, at the versions `apps/web` uses.
