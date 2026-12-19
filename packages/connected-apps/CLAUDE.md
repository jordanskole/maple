# @maple/connected-apps

React hooks for connected apps (OAuth apps a parent registers and a person allows), on TanStack Query. The screens are in `apps/web`; this package is the layer between them and the API (`packages/schema/src/api/apps.ts`, routes in `apps/functions/src/apps/routes.ts`). It follows `@maple/team`.

- `ConnectedAppsProvider({ client, children })` takes the `ApiClient` for the current session (`@maple/identity`), inside a `QueryClientProvider`. If the client changes, the hooks use the new one. Hooks outside it throw.
- Queries: `useRegisteredApps({ enabled })` (`["apps","registered"]`, parents only: `enabled: false` sends nothing), `useConnectedApps` (`["apps","connected"]`). A refusal (`ApiRequestError`) is not retried; other errors follow the app's default.
- `useAppRequest({ clientId, redirectUri })` is what the Allow page shows, so it must be what the app may do now: `gcTime: 0` drops the entry once nothing shows it, and `staleTime: 0` (overriding the app's default) fetches it again on every mount, focus and reconnect. Both values go into the query string with `encodeURIComponent`.
- Mutations: `useRegisterApp`, `useRemoveApp`, `useAllowApp`, `useDisconnectApp`. Never retried, no optimistic updates. Each invalidates both lists in `onSettled` (so a failed one still refreshes them) and settles once those refetches have started, not finished.
- **Offline** is a failure, not a wait: everything uses `networkMode: "always"`. Queries load again on reconnect.
- **The client secret** (`useRegisterApp`) lives only in the mutation's own result, with `gcTime: 0`, so it leaves the cache after `reset()` or unmount. Never put it in a query, a query or mutation key, a log or storage. The test searches both caches.
- Responses are parsed with `@maple/schema`, through `ApiClient.request`; errors reach the caller unchanged. App ids go into paths with `encodeURIComponent`.
- The package knows nothing about permissions, Chakra, routing or the identity provider, and imports only types from `@maple/identity`. A refusal is recognised by its error `name`, not `instanceof`.
- React and `@tanstack/react-query` are peer dependencies, at the versions `apps/web` uses.
