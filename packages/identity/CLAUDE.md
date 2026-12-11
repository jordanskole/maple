# @maple/identity

The identity-provider seam and a local stand-in.

- `IdentityProvider` is the only interface the app uses to learn who is signed in. It returns a `Session` (member id, household id, role, permissions) from `@maple/schema`.
- `DevIdentityProvider` is for local development only: pick a placeholder member, stored under `maple.dev.memberId`. No passwords, tokens or network calls. A stale stored id is treated as signed out.
- `CognitoIdentityProvider` is the real provider (ADR 0003; `docs/superpowers/specs/2026-12-09-cognito-identity-design.md`). It signs in through Cognito's hosted page with `oidc-client-ts` (authorization code + PKCE) and reads the member from the ID token's claims, `CLAIMS` in `src/aws/claims.ts`: `maple:memberId`, `maple:householdId`, `maple:role`, `maple:displayName`. A token with a missing or invalid claim is signed out. An expired token is refreshed on load: if Cognito refuses the refresh token the member is signed out, but a network failure keeps the stored sign-in for the next load to retry. `createCognitoProviderFromEnv` reads `VITE_COGNITO_AUTHORITY`, `VITE_COGNITO_CLIENT_ID` and `VITE_COGNITO_DOMAIN`.
- The claims come from the pre token generation trigger, `src/aws/pre-token-generation.ts`, deployed by the `MapleIdentity` stack. It finds the member through `IdentityLink` (`provider` `"cognito"`, `providerUserId` the Cognito `sub`) and refuses sign-in for an account with no link. It is exported only from `@maple/identity/aws`, never the package root, so Prisma stays out of the browser bundle. **Never key anything on a provider's user id** outside `IdentityLink` and this trigger.
- Permissions come from the member's role (`permissionsForRole`), never from the provider.

## Accounts (no admin screen yet)

A parent creates every account from the command line. Both scripts use the `MapleIdentity` user pool (or `MAPLE_USER_POOL_ID`) and the Neon database the trigger reads (SSM `/maple/runner/database-url`), and need `AWS_PROFILE`.

- `npm run add-member --workspace=@maple/identity -- (--household <id> | --new-household <name>) --name <display name> --role parent|kid --username <u> [--email <e>]` creates the member, a Cognito account (a UUID username nobody types; `preferred_username` and, for parents, a verified email to sign in with) and the `IdentityLink`. It sets a permanent password and prints it once, because Cognito accepts a `preferred_username` only on a confirmed account. Re-running it for an existing username repairs a missing link and changes nothing else.
- `npm run set-username --workspace=@maple/identity -- --from <old> --to <new>` changes the username someone signs in with.
- Reset a password: `aws cognito-idp admin-set-user-password --user-pool-id <id> --username <uuid> --password <p> --permanent`.
- Names are arguments only. Never write a real family name into the repo.
- The logic lives in `src/aws/accounts.ts` (exported from `@maple/identity/aws`, shared with the API) behind `AccountStore` and `LinkStore`. `cognitoAccountStore` and `prismaLinkStore` are the real stores; `memoryAccountStore` and `memoryLinkStore` are the fakes for tests and local development. `scripts/aws-deps.ts` wires the real ones for the scripts. A password is never logged or put in an `AccountError`.
