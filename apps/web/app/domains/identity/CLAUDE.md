# Identity domain

Who is signed in, in the browser.

- `SessionProvider` loads the session from an `IdentityProvider` (`@maple/identity`). While loading it shows a spinner; with nobody signed in it shows `SignInPicker`. Children only render for a signed-in member.
- `useSession()` gives the session, the member, every member (for display names), `can(permission)`, `switchTo(memberId)` and `signOut()`.
- `RequirePermission` gates a page on a catalog permission. Gate in the UI for convenience; the future API checks again for security.
- The provider instance comes from `~/lib/identity` (the dev stand-in locally). Never read a provider's user id here; use member ids.
