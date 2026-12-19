# @maple/identity

The identity-provider seam and a local stand-in.

- `IdentityProvider` is the only interface the app uses to learn who is signed in (`getIdentity`: member id, household id, display name) and to prove it to the API (`authHeaders(memberId)`, asked for on every request). It says nothing about permissions: those come only from `GET /v1/me`.
- `createApiClient` (`src/api-client.ts`) is the browser's API client. Create one per signed-in session: its session ends once, through `onUnauthenticated` (a 401) or `onSessionChanged`. It throws `ApiRequestError` when the API refuses and `ApiUnreachableError` when there is no answer from our API, or none in 35 seconds. A success that doesn't match its schema is logged with the issues' paths and codes only, never a value: a response can hold a password. `resolveApiUrl` reads `VITE_API_URL`.
- **Tabs share the stored sign-in**, so another tab can replace it at any time. Never cache who is signed in. `authHeaders(memberId)` reads storage each time and throws `SessionChangedError` rather than send someone else's; `signOut({ memberId })` removes only that member's. Cognito changes to the stored sign-in run under one `navigator.locks` lock, so two tabs never refresh at once and a refresh can't bring back a sign-in another tab ended.
- Keep the package root browser-safe: nothing reachable from `src/index.ts` imports Prisma, Node or the AWS SDK.
- `DevIdentityProvider` is for local development only: pick a placeholder member, stored under `maple.dev.memberId`. No passwords, tokens or network calls; `authHeaders` is `x-maple-dev-member`, which only the local API accepts. A stale stored id is treated as signed out.
- `CognitoIdentityProvider` is the real provider (ADR 0003; `docs/superpowers/specs/2026-12-09-cognito-identity-design.md`). It signs in through Cognito's hosted page with `oidc-client-ts` (authorization code + PKCE) and reads the member from the ID token's claims, `CLAIMS` in `src/aws/claims.ts`: `maple:memberId`, `maple:householdId`, `maple:displayName`. A token with a missing or invalid claim is signed out. `authHeaders` sends the ID token as a bearer token. An expired token is refreshed on load and before a request. Calls made together share one refresh, because Cognito rotates refresh tokens. If Cognito refuses the refresh token the member is signed out, but a network failure keeps the stored sign-in and the next call retries. A sign-in ends at the redirect address (`/`), except one started on an app's request: `signIn` keeps a path that begins with `/connect?` in the OIDC `state`, in this tab's `sessionStorage` (the library's default is `localStorage`), and the return goes back there with a full page load. The value is checked again on return, so never widen that prefix without thinking about where it could send someone. Only a load of the redirect address's own path counts as a return, because an app's request carries `state` too. A known limit: signing out from `/connect`, or a sign-in that Cognito refuses, loses the app's request, and the person starts again from the app. `createCognitoProviderFromEnv` reads `VITE_COGNITO_AUTHORITY`, `VITE_COGNITO_CLIENT_ID` and `VITE_COGNITO_DOMAIN`.
- The claims come from the pre token generation trigger, `src/aws/pre-token-generation.ts`, deployed by the `MapleIdentity` stack. It finds the member through `IdentityLink` (`provider` `"cognito"`, `providerUserId` the Cognito `sub`) and refuses sign-in for an account with no link or a removed member. See "The token trigger" below. It is exported only from `@maple/identity/aws`, never the package root, so Prisma stays out of the browser bundle. **Never key anything on a provider's user id** outside `IdentityLink` and this trigger.

## Accounts

Parents manage accounts on the Team screen, through the API. The command line is for a new household's first parent, and for a parent's own password when no other parent can reset it. Both scripts use the `MapleIdentity` user pool (or `MAPLE_USER_POOL_ID`) and the Neon database the trigger reads (SSM `/maple/runner/database-url`), and need `AWS_PROFILE`.

- `npm run add-member --workspace=@maple/identity -- (--household <id> | --new-household <name> --time-zone <IANA name>) --name <display name> --role <role name> --username <u> [--email <e>]` creates the member, a Cognito account (a UUID username nobody types; `preferred_username` and, for parents, a verified email to sign in with) and the `IdentityLink`. It sets a permanent password and prints it once, because Cognito accepts a `preferred_username` only on a confirmed account. Re-running it for an existing username repairs a missing link and changes nothing else.
- `npm run set-username --workspace=@maple/identity -- --from <old> --to <new>` changes the username someone signs in with.
- `--role` takes the name of a role in the household (`parent` and `kid` are the starter roles). With `--new-household` it seeds the starter roles first.
- `--time-zone` (such as `America/Detroit`) is required with `--new-household` and refused with `--household`, and is checked before anything is created, even on a re-run that creates nothing. The household's calendar is in that zone.
- Reset a password: `aws cognito-idp admin-set-user-password --user-pool-id <id> --username <uuid> --password <p> --permanent`, then end the old sessions (the API does both): `aws cognito-idp admin-user-global-sign-out --user-pool-id <id> --username <uuid>`.
- Names are arguments only. Never write a real family name into the repo.
- The logic lives in `src/aws/accounts.ts` (exported from `@maple/identity/aws`, shared with the API) behind `AccountStore` and `LinkStore`. `cognitoAccountStore` and `prismaLinkStore` are the real stores; `memoryAccountStore` and `memoryLinkStore` are the fakes for tests and local development; the fake pool's `signIn` and `sessionWorks` show who could get in. `scripts/aws-deps.ts` wires the real ones for the scripts, `apps/functions/src/team/lambda.ts` for the API; both use `generatePassword`. A password is never logged or put in an `AccountError`.
- `setUpAccount` adopts an unlinked account that has the username or email: new password, enable, end its old sessions, then the username and the link. Keep the link last: it is what lets the account act as the member.

## The token trigger

Cognito runs `pre-token-generation.ts` for every sign-in and every refresh, for the web app and for registered apps. If it breaks, nobody can sign in; if it is too lenient, an app nobody allowed gets a token.

| Client | Event version 1 | Event version 2 |
| --- | --- | --- |
| Not an app (no `App` row) | the three claims, ID token | the same three, ID token only |
| An app with a grant | refused | only `maple:memberId`, access token |
| An app without a grant, or removed | refused | refused |

- **Cognito sends the message of anything thrown here to the calling app, word for word.** Refuse with `SignInRefused` and a fixed sentence: no name, id or `cause`. Any other error, such as a failed query, is replaced by `Sign-in failed: try again later`.
- The log says which client a failed sign-in came from: the event version, `triggerSource` and client id, with the fixed sentence for a refusal (`console.warn`) or the real error for a failure (`console.error`). Never log the sub, the member id, a name or the user attributes.
- It answers both event versions because the function and the pool's setting don't change at the same moment in a deploy. Any other version is refused. Don't branch on `triggerSource`.
- `isApp` counts removed apps, or a removed app would be taken for the web app. `hasGrant` is `findGrant` from `@maple/prisma`, the one answer to "may this app act for this person?".
- Cognito waits about 5 seconds in all, cold start included. The web app's path is two lookups; add nothing slower.

## Checking tokens in code

`cognitoTokenVerifier` (`src/aws/tokens.ts`, exported from `@maple/identity/aws`) is how code checks a bearer token itself, because the gateway has no authorizer (one would accept only clients fixed at deploy, and apps' clients are made later). It is the API's only token check. It only reads the token; who calls it, and when, is the API's business. It accepts exactly two kinds: the web client's ID token (`{ memberId, clientId: null }`) and an access token from any other client of the pool (`{ memberId, clientId }`). Everything else is `null`: no `maple:memberId`, the web client's access token, an app's ID token, a wrong issuer, expired, a bad signature, a key id the pool doesn't have, garbage. Whether that client is a registered app the person allowed is checked later, against the database.

- **A bad token is `null` (a 401). Keys that can't be read throw (a 500).** A 401 signs the web app out, so a Cognito outage must never look like one. The throw covers a failed fetch, a key set that doesn't parse, and `WaitPeriodNotYetEndedJwkError`, which `aws-jwt-verify` throws instead of fetching again for 10 seconds after a key id it couldn't find. A cached key skips that wait, so a valid token is never refused because of someone else's made-up `kid`. But any second unknown key id within those 10 seconds throws, whoever sent it, so a stranger can cause such a 500 and one is not proof that Cognito is down. Only the issuer `https://cognito-idp.<region>.amazonaws.com/<pool id>` is accepted; the library's Cognito verifier would also accept an `issuer-cognito-idp` one, so the generic `JwtVerifier` is used.
- Create the verifier once per container so the keys stay cached. Nothing here logs or throws a token.

## App clients

`AppClientStore` (`src/aws/app-clients.ts`, exported from `@maple/identity/aws`) makes and removes the Cognito client each registered app gets. `cognitoAppClientStore` is the real one and `memoryAppClientStore` the fake. `create` returns `{ clientId, clientSecret }`: the secret is shown once, so never store, log or put it in an error, including as a `cause`.

- The settings are fixed, and were tried against real Cognito: authorization code grant only, the one scope `APP_OAUTH_SCOPE` (`maple/api`), `ALLOW_REFRESH_TOKEN_AUTH` as the only auth flow (Cognito's default also allows password sign-in), 1-hour access tokens, 365-day refresh tokens, token revocation on. Don't change them without trying them against Cognito again.
- A managed login branding style is created with the client, because Cognito's sign-in page doesn't work without one. If it fails, the new client is deleted and the original error is rethrown, even when that delete fails too. A response with no client id or secret is an error.
- `ClientName` allows only `[\w\s+=,.@-]`; anything else becomes `-`. The real name lives in our row.
- `delete` treats `ResourceNotFoundException` as done and rethrows anything else. Cognito removes the client's branding itself.
