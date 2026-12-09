# @maple/identity

The identity-provider seam and a local stand-in.

- `IdentityProvider` is the only interface the app uses to learn who is signed in. It returns a `Session` (member id, household id, role, permissions) from `@maple/schema`.
- `DevIdentityProvider` is for local development only: pick a placeholder member, stored under `maple.dev.memberId`. No passwords, tokens or network calls. A stale stored id is treated as signed out.
- `CognitoIdentityProvider` is the real provider (ADR 0003; `docs/superpowers/specs/2026-12-09-cognito-identity-design.md`). It signs in through Cognito's hosted page with `oidc-client-ts` (authorization code + PKCE) and reads the member from the ID token's claims, `CLAIMS` in `src/aws/claims.ts`: `maple:memberId`, `maple:householdId`, `maple:role`, `maple:displayName`. A token with a missing or invalid claim is signed out. `createCognitoProviderFromEnv` reads `VITE_COGNITO_AUTHORITY`, `VITE_COGNITO_CLIENT_ID` and `VITE_COGNITO_DOMAIN`.
- The claims come from the pre token generation trigger, `src/aws/pre-token-generation.ts`, deployed by the `MapleIdentity` stack. It finds the member through `IdentityLink` (`provider` `"cognito"`, `providerUserId` the Cognito `sub`) and refuses sign-in for an account with no link. It is exported only from `@maple/identity/aws`, never the package root, so Prisma stays out of the browser bundle. **Never key anything on a provider's user id** outside `IdentityLink` and this trigger.
- Permissions come from the member's role (`permissionsForRole`), never from the provider.
