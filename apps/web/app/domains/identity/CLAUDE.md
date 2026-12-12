# Identity domain

Who is signed in, in the browser.

- `SessionProvider` asks the `IdentityProvider` (`@maple/identity`) who is signed in, then loads their permissions from `GET /v1/me`. The order of events lives in `hooks/sessionStore.ts`, which is plain TypeScript so it can be tested. While loading it shows a spinner. With nobody signed in it shows `SignInPicker` when the provider offers choices (the dev stand-in), or `SignInButton` when it offers none (Cognito, which redirects to its hosted page). Children only render for a signed-in member.
- The query cache is cleared on every sign-in, switch and sign-out, before the new session renders, and the page content is rebuilt.
- A 401 from the API signs the person out, but only the session that sent the request. If another tab changes who is signed in, this one restarts as that person without signing anyone out: at its next request, which is not sent, or on the browser's `storage` event. Any other failure of `GET /v1/me` shows `ApiUnavailable` with Retry and Sign out. If picking a member in the dev picker returns to the picker, the API doesn't know that member: run `npm run db:seed`.
- Even with the dev picker the app needs the API and Postgres: `npm run dev -w @maple/functions` and `npm run db:up`.
- `useSession()` gives the session, the member, the members it knows (for display names), `can(permission)`, `switchTo(memberId)` and `signOut()`.
- With Cognito, `members` holds only the signed-in member, so other authors show as "Someone" and "Switch to" is hidden.
- `RequirePermission` gates a page on a catalog permission. Gate in the UI for convenience; the API checks again for security.
- The provider instance comes from `~/lib/identity`, chosen by `VITE_IDENTITY_PROVIDER` (`dev` or `cognito`; see `apps/web/.env.example`). Unset means `dev` in development, but a production build refuses to start without it, so a deployed app never ships the pick-anyone picker. The API's address is `VITE_API_URL`, empty for the page's own origin; `cognito` refuses to start without it, in any build, and says to set it to the `ApiUrl` output of the `MapleApi` stack. Other domains get the API client from `getApiClient()` in `~/lib/api`. If the provider cannot be created, `SessionProvider` shows the error instead of spinning. Never read a provider's user id here; use member ids.
