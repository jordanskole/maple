# @maple/team

React hooks for managing a household's people, on TanStack Query. The screen is in `apps/web`'s `team` domain; this package is the layer between it and the API (`packages/schema/src/api/team.ts`, routes in `apps/functions/src/team/app.ts`).

- `TeamProvider({ client, children })` takes the `ApiClient` for the current session (`@maple/identity`), inside a `QueryClientProvider`. If the client changes, the hooks use the new one. Hooks outside it throw.
- Queries: `useMembers` (`["team","members"]`), `useRoles` (`["team","roles"]`). A refusal (`ApiRequestError`) is not retried; other errors follow the app's default.
- Mutations: `useAddMember`, `useSetUpSignIn`, `useRenameMember`, `useSetUsername`, `useAssignRoles`, `useResetPassword`, `useRemoveMember`, `useRestoreMember`. Never retried, no optimistic updates. Each invalidates only `["team","members"]` in `onSettled` (so a half-finished add still lists the person) and settles once that refetch has started, not finished; a failed refetch never fails the mutation.
- **Offline** is a failure, not a wait: everything uses `networkMode: "always"`, so a removal can't be sent later when the connection returns. Queries load again on reconnect.
- **Passwords** (add, set up sign-in, reset) live only in the mutation's own result. Those mutations have `gcTime: 0`, so they leave the cache after `reset()` or unmount. Never put a result in a query, a query or mutation key, a log or storage. The test searches both caches.
- Responses are parsed with `@maple/schema`, through `ApiClient.request`; errors reach the caller unchanged. Member ids go into paths with `encodeURIComponent`.
- The package knows nothing about permissions, Chakra, routing or the identity provider, and imports only types from `@maple/identity`. A refusal is recognised by its error `name`, not `instanceof`, for that reason.
- React and `@tanstack/react-query` are peer dependencies, at the versions `apps/web` uses.
