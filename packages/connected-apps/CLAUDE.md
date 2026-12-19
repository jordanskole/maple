# @maple/connected-apps

React hooks for connected apps (OAuth apps a parent registers and a person allows), on TanStack Query. The screens are in `apps/web`; this package is the layer between them and the API (`packages/schema/src/api/apps.ts`, routes in `apps/functions/src/apps/routes.ts`). It follows `@maple/team`.

- `ConnectedAppsProvider({ client, children })` takes the `ApiClient` for the current session (`@maple/identity`), inside a `QueryClientProvider`. If the client changes, the hooks use the new one. Hooks outside it throw.
- Queries: `useRegisteredApps({ enabled })` (`["apps","registered"]`, parents only: `enabled: false` sends nothing), `useConnectedApps` (`["apps","connected"]`). A refusal (`ApiRequestError`) is not retried; other errors follow the app's default.
- `useAppRequest({ clientId, redirectUri })` is what the Allow page shows. Nothing is kept once no screen shows it (`gcTime: 0`), and `staleTime: 0` (overriding the app's default) asks again on every mount, focus and reconnect. While a screen shows it the result is React Query's normal one: the last answer stays during a refetch and after a failed one, so **the screen shows the error, not the data, when `isError`, and disables Allow while `isFetching`** (the API checks the app again when it is allowed). Both values go into the query string with `encodeURIComponent`, and into the query key on purpose: neither is a secret.
- Mutations: `useRegisterApp`, `useRemoveApp`, `useAllowApp`, `useDisconnectApp`. Never retried, no optimistic updates. Each invalidates both lists in `onSettled` (so a failed one still refreshes them) and settles once those refetches have started, not finished.
- **Offline** is a failure, not a wait: everything uses `networkMode: "always"`. Queries load again on reconnect.
- **The client secret** (`useRegisterApp`) lives only in the mutation's own result, with `gcTime: 0`, so it leaves the cache after `reset()` or unmount. Never put it in a query, a query or mutation key, a log or storage. The test searches both caches.
- Responses are parsed with `@maple/schema`, through `ApiClient.request`; errors reach the caller unchanged. App ids go into paths with `encodeURIComponent`.
- The package knows nothing about permissions, Chakra, routing or the identity provider, and imports only types from `@maple/identity`. A refusal is recognised by its error `name`, not `instanceof`.
- React and `@tanstack/react-query` are peer dependencies, at the versions `apps/web` uses.
