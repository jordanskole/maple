# Apps domain

Connected apps: OAuth programs a parent registers and a person allows to act for them. The screens are Apps (`/apps`) and the Allow page (`/connect`). The data comes from `@maple/connected-apps`; the design is `docs/superpowers/specs/2026-12-18-connected-apps-design.md`.

## The Apps screen

- **Everyone sees the apps they allowed.** Registering, seeing and removing the household's apps each follow their own permission (`create:app`, `read:app`, `remove:app@household`), never a role. Without `read:app@household` the household's list isn't requested.
- **The client secret** lives only in the mutation's result. `AppSecretDialog` shows it once and closes only with Done, which calls the mutation's `reset()`. Never copy it into state, a toast, a URL, a log or storage.
- **The two addresses** an app is given come from `hooks/addresses.ts`: the authorize URL is our own `/connect`, with no trailing slash, and the token URL is on Cognito's domain. With the dev provider there is no token URL, and the dialog says so.
- **Dialogs belong to `AppsPage`**, not a row, because the lists refresh under them. A removal can cut the app off and still fail: the app leaves the list, and the open dialog offers Retry, which sends the `DELETE` again.
- **Registering** offers only the `APP_SCOPES` the person holds, and checks the form with `RegisterAppRequestSchema` before sending. A 409 is always the name, so it shows there. A failure that may have worked takes the form away, because the secret is lost and a second try would be refused or make a second app. Someone who can't both see and remove the household's apps is sent to a person who can.
- A connected app's `scopes` are what it can do for this person now. With none, the row says so.
- **"Used in the last hour"** (`hooks/lastUsed.ts`) is no finer than that on purpose: the API writes `lastUsedAt` at most every 15 minutes.
- **Focus** goes back to what opened a dialog, or to the page's heading (`hooks/appsHeading.ts`) when that may be gone: after Done, Remove, a removal that may have worked, and Disconnect. After a disconnect that failed, it goes back to the button beside the error (a browser takes it off the button while `loading` disables it; jsdom doesn't), and to the heading if the refreshed list drops the row. Neither takes it from another control.

## The Allow page

An app sends a person to `/connect?response_type=code&client_id=…&redirect_uri=…&state=…`. The page names the app and the person, saves the grant through the API, then hands the browser to Cognito, which sends the app its code.

- **Nothing leads to the app until the API has accepted its address**: not Cancel, not the `unsupported_response_type` answer, not a link. After a failed check the page shows only the error, because `useAppRequest` still holds the old answer. Allow is disabled while it asks again.
- **The address is read raw**, from `window.location.search` in `routes/connect.tsx`. The router parses search values and writes them back differently (`1e3` becomes `1000`), and an app refuses a `state` that changed. The router leaves the address of `/connect` alone on load (`app/router.test.tsx`), but it does rewrite `/connect/`, so the authorize URL given to an app has no trailing slash (`hooks/addresses.ts`).
- `hooks/connectRequest.ts` is pure: it reads the request and builds the two addresses the page leaves for. The app's own `scope` is ignored, and its redirect URL is never re-encoded.
- **Leaving uses `location.replace`**, so Back doesn't return to a request that has been answered.
- A scope missing from `PERMISSION_DESCRIPTIONS` is shown as it is, never left out (`hooks/describeScope.ts`). Here and on the Apps screen, names and scopes are rendered as text only.
- Any member may allow an app for themselves, so the page has no `RequirePermission`. The API sends only the scopes the person holds; with none, there is no Allow button.
- Signing in first is `SessionProvider`'s job, and `@maple/identity` brings the person back here. Cognito's own session may be another person's: their grant is then what counts, and the token trigger checks it, so the page doesn't.
- With the dev provider there is no Cognito (`getCognitoDomain()` is null): Allow saves the grant and the page says it stops there.
