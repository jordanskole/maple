# Apps domain

Connected apps: OAuth programs a parent registers and a person allows to act for them. This is the Allow page (`/connect`). The data comes from `@maple/connected-apps`; the design is `docs/superpowers/specs/2026-12-18-connected-apps-design.md`.

An app sends a person to `/connect?response_type=code&client_id=…&redirect_uri=…&state=…`. The page names the app and the person, saves the grant through the API, then hands the browser to Cognito, which sends the app its code.

- **Nothing leads to the app until the API has accepted its address**: not Cancel, not the `unsupported_response_type` answer, not a link. After a failed check the page shows only the error, because `useAppRequest` still holds the old answer. Allow is disabled while it asks again.
- **The address is read raw**, from `window.location.search` in `routes/connect.tsx`. The router parses search values and writes them back differently (`1e3` becomes `1000`), and an app refuses a `state` that changed. The router leaves the address of `/connect` alone on load (`app/router.test.tsx`), but it does rewrite `/connect/`, so the authorize URL given to an app has no trailing slash.
- `hooks/connectRequest.ts` is pure: it reads the request and builds the two addresses the page leaves for. The app's own `scope` is ignored, and its redirect URL is never re-encoded.
- **Leaving uses `location.replace`**, so Back doesn't return to a request that has been answered.
- A scope missing from `PERMISSION_DESCRIPTIONS` is shown as it is, never left out. Names and scopes are rendered as text only.
- Any member may allow an app for themselves, so the page has no `RequirePermission`. The API sends only the scopes the person holds; with none, there is no Allow button.
- Signing in first is `SessionProvider`'s job, and `@maple/identity` brings the person back here. Cognito's own session may be another person's: their grant is then what counts, and the token trigger checks it, so the page doesn't.
- With the dev provider there is no Cognito (`getCognitoDomain()` is null): Allow saves the grant and the page says it stops there.
