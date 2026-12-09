# Identity domain

Who is signed in, in the browser.

- `SessionProvider` loads the session from an `IdentityProvider` (`@maple/identity`). While loading it shows a spinner. With nobody signed in it shows `SignInPicker` when the provider offers choices (the dev stand-in), or `SignInButton` when it offers none (Cognito, which redirects to its hosted page). Children only render for a signed-in member.
- `useSession()` gives the session, the member, the members it knows (for display names), `can(permission)`, `switchTo(memberId)` and `signOut()`.
- With Cognito, `members` holds only the signed-in member until there is an API that lists the household, so other authors show as "Someone" and "Switch to" is hidden.
- `RequirePermission` gates a page on a catalog permission. Gate in the UI for convenience; the future API checks again for security.
- The provider instance comes from `~/lib/identity`, chosen by `VITE_IDENTITY_PROVIDER` (`dev` or `cognito`; see `apps/web/.env.example`). Unset means `dev` in development, but a production build refuses to start without it, so a deployed app never ships the pick-anyone picker. If the provider cannot be created, `SessionProvider` shows the error instead of spinning. Never read a provider's user id here; use member ids.
