# Cognito identity: design

- **Date:** 2026-12-09
- **Status:** draft, awaiting Jordan's approval
- **Answers:** `docs/strategy/open-questions/identity.md`; adopts ADR 0003's recommendation for people
- **Related:** ADR 0003 (identity and permissions), ADR 0008 (Matrix sign-in needs an OIDC provider)

## Intent

Replace the dev member picker with real sign-in so the five family members can use the app as themselves. Cognito is the provider, as ADR 0003 recommended (Jordan considered Clerk and chose Cognito on 2026-12-09). Matrix sign-in (ADR 0008) and every future API depend on this.

## Goals

- A real sign-in for the web app, backed by one Cognito user pool in `us-east-2`, defined in CDK.
- The signed-in `Session` (member id, household id, role, permissions) comes out of the sign-in token, and the member is resolved through the `IdentityLink` table, never from a Cognito id.
- A parent (Jordan, from the command line for now) can create an account for a member and link it.
- Local development without AWS keeps working with the dev picker.

## Non-goals (this pass)

- An API, or any server-side token checking beyond the trigger. The future API will verify tokens with `aws-jwt-verify`.
- Matrix delegated sign-in (ADR 0008 spike B comes after this).
- How a five-year-old signs in (open product question). Kids get a username and a password for now.
- Passkeys, MFA, threat protection, custom domain, branding, hosting the web app.
- An admin screen for managing accounts.

## Anti-goals

- Anything keyed on the Cognito `sub` outside `IdentityLink` and the trigger.
- Permissions coming from Cognito. They still come from `permissionsForRole(role)` in `@maple/schema`.
- Self sign-up. No account exists unless a parent created it.
- A client secret in the browser.

## Constraints

- All Regional resources are in `us-east-2`. Never use the `jarvis` profile; use `skole-family`.
- `cdk deploy` and any account creation against AWS need Jordan's go-ahead each time.
- No real family names in the repo. Real members live only in the Neon database and Cognito.
- **Cognito waits about 5 seconds for a Lambda trigger** (and retries up to 3 times). The trigger has to read Neon inside that budget, including a cold Lambda start and a Neon compute waking up. The builder measures this (see Risks).
- The pre token generation trigger can customize the **ID token** on every feature plan. Access-token customization needs a paid plan, and we don't need it.

## Approaches considered

| Approach | Verdict | Trade-off |
| --- | --- | --- |
| **A. A pre token generation trigger adds the member to the ID token** | **Chosen** | `IdentityLink` in Postgres stays the source of truth, and no API is needed yet. Sign-in now depends on Neon being reachable, and the first sign-in may be slow while Neon wakes. |
| B. Plain Cognito tokens, plus a small `GET /session` API that does the lookup | Not now | We'll need an API eventually, but this is more to build today: a route, CORS settings and a second deploy surface. |
| C. Store the member id in a Cognito custom attribute | Rejected | The simplest option, but Cognito would hold the mapping, which breaks the "never key on the provider's id" rule. |

Clerk was considered first and dropped. Like Auth0 in ADR 0003, it isn't AWS, and every household that clones the repo would have to sign up with an outside vendor.

## Design

### 1. Infrastructure: a new `MapleIdentity` stack (`packages/infra/lib/identity-stack.ts`)

It's a separate stack from `MapleRunner` because it changes far less often and must never be replaced by accident.

- **User pool:** `RemovalPolicy.RETAIN`.
  - Self sign-up off (admin create only).
  - **Sign-in (decided by Jordan, 2026-12-09; can't be changed after the pool is created):**
    - Sign-in aliases are `preferred_username` and `email`. People sign in with a username we can change later, or with their email if they have one.
    - The Cognito `username` is a generated UUID that nobody ever sees or types. Nothing keys on it; `IdentityLink` keys on `sub`.
  - Case-insensitive usernames, which is also fixed at creation.
  - Email is optional (kids have none) and unique, because it's an alias. `add-member` sets `email_verified=true` for parents, so Cognito sends no verification email.
  - Renaming a member's username means updating `preferred_username` (a `rename-member` script, or a flag on `add-member`; the builder picks).
  - Password policy: Cognito defaults.
  - Account recovery by admin only for now. Kids have no email, and parents reset passwords from the CLI.
- **Feature plan:** Essentials. It's free under 10,000 monthly users, as verified in ADR 0003, and includes managed login. The builder checks that the plan supports managed login with a prefix domain. If it doesn't, the builder uses Lite with the classic hosted UI.
- **Domain:** a Cognito prefix domain (for example `maple-<suffix>.auth.us-east-2.amazoncognito.com`). No custom domain, so no ACM certificate in `us-east-1`.
- **App client** `web`:
  - Public, with no secret.
  - Authorization code grant with PKCE only; scopes `openid profile`.
  - Callback and sign-out URLs: `http://localhost:3000/`, plus any URLs passed in through CDK context `webUrls`.
  - Token revocation and refresh-token rotation on.
  - ID and access tokens last 1 hour; refresh tokens last 30 days, so a session lasts on a phone.
- **Pre token generation trigger** (V1, ID token): a `NodejsFunction` built the same way as the runner's functions (ESM, node24, arm64, one-week log group). It reads the Neon URL from the existing SecureString `/maple/runner/database-url` with the same SSM and KMS grants.
  - Its timeout is 5 seconds.
  - Reusing the runner's parameter is my call. A read-only database role is a later hardening step.
- **Outputs:** user pool id, app client id, the hosted domain URL, and the Region. These are what the web app's env vars need.
- `bin/app.ts` instantiates the stack. Tests in `packages/infra/test/identity-stack.test.ts` assert the following: no self sign-up, no client secret, code grant only, the trigger is wired, and the user pool is retained.

### 2. The trigger (`packages/identity/src/aws/pre-token-generation.ts`)

- It looks up `IdentityLink` where `provider = "cognito"` and `providerUserId = event.request.userAttributes.sub`, and includes the member.
- If it finds the link, it sets `claimsOverrideDetails.claimsToAddOrOverride` to:
  - `maple:memberId`
  - `maple:householdId`
  - `maple:role`
  - `maple:displayName`
- If no link or no member is found, it **throws**, and sign-in fails. It fails closed: an account with no member never gets a token.
- The role is validated with `RoleSchema` before it's written.
- The handler is a thin shell around a pure function that maps (link, member) to claims, so that function can be unit tested without AWS or Postgres.
- It's exported from a separate subpath (`@maple/identity/aws`), never from the package root, so the web bundle never pulls in Prisma.
  - `@maple/prisma` becomes a dependency of `@maple/identity`. If that causes bundling trouble in `apps/web`, the builder may move the handler into its own small workspace instead.
- The Prisma client is created once per container, outside the handler.

### 3. The browser provider (`CognitoIdentityProvider` in `@maple/identity`)

- It implements the existing `IdentityProvider` interface using **`oidc-client-ts`**.
  - Choosing a generic OIDC client over Amplify is my call. It's smaller, and it keeps the provider swappable, because nothing Cognito-specific leaks into the web app beyond configuration.
- `signIn()` redirects to the hosted sign-in page, and the `memberId` option is ignored.
- `getSession()` works in three steps:
  1. If the URL holds an authorization `code`, it completes the redirect (`signinCallback`) and cleans the URL.
  2. It loads the stored user, refreshing silently if the token has expired.
  3. It builds the `Session` from the `maple:*` claims through `SessionSchema`, with `permissions` from `permissionsForRole(role)`. If any claim is missing or invalid, it returns `null`.
- `signOut()` removes the stored user and redirects to Cognito's `/logout` endpoint.
- `listSignInChoices()` returns only the signed-in member (from the token), or `[]` when nobody is signed in.
- Token storage is `localStorage`, so the session survives closing the tab on a phone. That's my call: it's acceptable with no third-party scripts, and a CSP comes when the app is hosted.

### 4. Web app changes (`apps/web`)

- `~/lib/identity.ts` picks the provider from `VITE_IDENTITY_PROVIDER` (`dev` is the default; `cognito` needs `VITE_COGNITO_AUTHORITY` and `VITE_COGNITO_CLIENT_ID`). An `apps/web/.env.example` documents them, and the real `.env` stays gitignored.
- `SessionProvider` shows a **"Sign in" button** when the provider offers no choices, and keeps `SignInPicker` for the dev provider.
- `SignedInAs` hides "switch to" when there are no other members.
- The chat's display names fall back to "Someone" for other members until an API can list the household. That's an accepted limit of this pass.
- The identity domain's `CLAUDE.md` is updated to describe both providers.

### 5. Creating accounts (`packages/identity/scripts/add-member.ts`, `npm run add-member --workspace=@maple/identity`)

- Usage: `--household <id> --name <displayName> --role parent|kid --username <u> [--email <e>]`.
- It writes to Neon through the same SSM parameter the trigger reads, so both see one database.
- It creates the `Member` row if it's missing, calls `AdminCreateUser` (with a generated UUID as the Cognito username, `preferred_username` set to `--username`, a temporary password printed once and no welcome message), and inserts `IdentityLink(provider "cognito", providerUserId = sub)`.
- It's idempotent: re-running for an existing username repairs a missing link instead of creating a duplicate.
- It uses `AWS_PROFILE=skole-family`, and the user pool id comes from the stack output or an env var.
- A household row has to exist. The script can create one with `--new-household <name>`.
- Names are command-line arguments only and never land in the repo.

### 6. Docs

- ADR 0003's status changes to accepted for people.
- A `decisions.md` entry is added (Cognito over Clerk, approach A).
- `open-questions/identity.md` is marked resolved. These go to chief-of-staff as a note if that session owns those files.
- The `CLAUDE.md` files are updated: identity package, infra (the new stack and what it creates), and the web identity domain.

## Risks

- **The 5-second trigger budget.** The builder measures a cold sign-in against a suspended Neon compute. If it's too slow, the options are, in order:
  1. Initialize Prisma lazily and use a smaller bundle.
  2. Use Neon's HTTP driver for this one query.
  3. Raise the Lambda's memory.

  Cognito's retries make an occasional slow start survivable, but not a routine one.
- **Neon outage means nobody can sign in.** That's accepted for now, since the app is useless without Neon anyway.

## Deployment and verification

1. Local: unit tests for claim mapping and for the provider's session building (with a mocked OIDC client); CDK template tests; `typecheck` and `lint` pass.
2. **With Jordan's go-ahead:** `npm run deploy --workspace=@maple/infra -- MapleIdentity`.
3. **With Jordan's go-ahead:** create one test parent account with `add-member`.
4. Run the web app locally with `VITE_IDENTITY_PROVIDER=cognito`. Then check that:
   - sign-in, the temporary-password change, the session and the Automations link all work for a parent;
   - sign-out works;
   - a Cognito user with no `IdentityLink` can't sign in.
5. Ask Jordan whether to keep or delete the test account and resources.

## Left to the builder

- Exact claim-mapping code, file layout within the stated packages, and test structure.
- How the OAuth callback is routed in TanStack Router (the root URL or a dedicated `/auth/callback` route).
- The user pool domain prefix.
- Whether the handler's bundle needs the Neon HTTP driver (see Risks).
