# Cognito identity implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real sign-in for the web app through one Cognito user pool. A pre token generation trigger resolves the member through `IdentityLink` and puts it in the ID token.

**Architecture:** There's a new CDK stack, `MapleIdentity`, with the user pool, a hosted sign-in domain, a public PKCE app client and a V1 pre token generation Lambda. The Lambda reads `IdentityLink` from Neon. The browser uses `CognitoIdentityProvider`, which implements the existing `IdentityProvider` seam on `oidc-client-ts`; an env var chooses between it and the dev picker. A CLI script creates members and their Cognito accounts and links them.

**Tech stack:** AWS CDK (TypeScript), Cognito, Lambda (Node 24, arm64), Prisma 7 on Neon, `oidc-client-ts`, AWS SDK v3, React 19 with Chakra v3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-cognito-identity-design.md`. Read it first.

## Global constraints

- Region `us-east-2`. AWS profile `skole-family`. Never the `jarvis` profile. Never write an account id in the repo.
- **Never** run `cdk deploy`, `cdk bootstrap`, or any script that calls AWS write APIs without Jordan's go-ahead in the conversation. `synth`, `diff` and tests are fine.
- Nothing outside `IdentityLink` and the trigger keys on the Cognito `sub` or username. Permissions come only from `permissionsForRole(role)`.
- No real family names in the repo. Tests use the placeholder members from `@maple/schema`.
- The working tree holds Jordan's unrelated uncommitted changes. **Stage only the files your task names; never `git add -A` or `git add .`.**
- Claim names, exactly: `maple:memberId`, `maple:householdId`, `maple:role`, `maple:displayName`. The `IdentityLink.provider` value is exactly `"cognito"`.
- User pool settings that are fixed at creation, exactly as the spec says:
  - sign-in aliases `preferred_username` and `email` (plus `username`, which CDK needs for alias mode);
  - case-insensitive sign-in;
  - self sign-up off;
  - a generated UUID as the Cognito username.
- App client: public with no secret; authorization code grant with PKCE only; scopes `openid profile`; token revocation and refresh-token rotation on; ID and access tokens last 1 hour; refresh tokens last 30 days.
- Trigger: V1 (ID token only), with a 5-second timeout. It reads the SecureString `/maple/runner/database-url`.

## Review focus

These are input classes the spec implies but nothing else tests. Each has a test in the task named:

1. **A redirect race.** On the return from sign-in, `getSession()` and `listSignInChoices()` run at the same time (see `SessionProvider`). If the choices are read before the code exchange finishes, the signed-in member isn't found and the sign-in screen shows again. → Task 3: `listSignInChoices` waits for the same callback handling.
2. **A return from sign-in with `?error=...` instead of `?code=`.** This is what Cognito sends when the trigger refuses an unlinked user. `getSession()` should return `null`, clean the URL, and not throw or redirect again. → Task 3.
3. **An expired ID token with a valid refresh token on page load.** That should refresh silently and still be signed in. If the refresh fails, the result is `null`, not a thrown error. → Task 3.
4. **A token with missing claims or an unknown `maple:role`** (for example, issued before a link existed, or by a role removed later). The result is a `null` session, not a crash. → Task 3 (`sessionFromClaims`). The trigger also refuses a stored role that isn't in `ROLES` (Task 1).
5. **Re-running `add-member` with a username that already exists, or an email another account already uses.** It shouldn't create a second `Member` or `IdentityLink`. It repairs a missing link, or reports the conflict and exits non-zero. → Task 5.

---

### Task 1: Claim mapping and the pre token generation trigger

**Files:**
- Create: `packages/identity/src/aws/claims.ts`, `packages/identity/src/aws/pre-token-generation.ts`, `packages/identity/src/aws/index.ts`
- Test: `packages/identity/src/aws/claims.test.ts`, `packages/identity/src/aws/pre-token-generation.test.ts`
- Modify: `packages/identity/package.json` (add the `"./aws"` export pointing at `dist/aws/index.js`; add the dependencies `@maple/prisma`, `@aws-sdk/client-ssm`, and the dev dependency `@types/aws-lambda`)

**Interfaces:**
- Produces:
  - `COGNITO_PROVIDER = "cognito"`
  - `CLAIMS = { memberId: "maple:memberId", householdId: "maple:householdId", role: "maple:role", displayName: "maple:displayName" } as const`. Exported from `claims.ts` and re-exported from the package root, because Task 3 reads these names in the browser. `claims.ts` must import nothing from Prisma or Node.
  - `memberClaims(member: Member): Record<string, string>`. It throws if `MemberSchema.parse` fails.
  - `createHandler(deps: { findMemberBySub(sub: string): Promise<Member | null> }): (event: PreTokenGenerationTriggerEvent) => Promise<PreTokenGenerationTriggerEvent>`
  - `handler`, built from the default dependencies. Those are a Prisma lookup of `IdentityLink` with `provider = COGNITO_PROVIDER` and `providerUserId = sub`, including `member`. The database URL comes from SSM through `DATABASE_URL_PARAMETER`. Load and cache it once per container, forgetting any failure (the same pattern as `cacheUntilRejected` in `apps/durable-functions/src/adapters/aws-durable/config.ts`; reimplement it, since packages can't import from apps).

- [ ] **Step 1:** Write the failing tests.
  - `memberClaims(PLACEHOLDER_MEMBERS[0])` deep-equals the four claims with that member's values.
  - `memberClaims({...m, role: "admin"})` throws.
  - The handler, with a fake lookup returning `PLACEHOLDER_MEMBERS[2]`, sets `event.response.claimsOverrideDetails.claimsToAddOrOverride` to the kid's claims.
  - The handler, with a fake returning `null`, rejects with an error whose message contains `"not linked"` and leaves no claims set.
- [ ] **Step 2:** Run `npm test --workspace=@maple/identity`. Expected: FAIL (the module isn't found).
- [ ] **Step 3:** Implement the files above. The root `src/index.ts` exports only `claims.ts` from `aws/`, never the handler.
- [ ] **Step 4:** Run `npm test --workspace=@maple/identity && npm run typecheck --workspace=@maple/identity && npm run build --workspace=@maple/web`. Expected: all PASS. The web build proves no Prisma reached the browser bundle.
- [ ] **Step 5:** Commit: `git add packages/identity package-lock.json && git commit -m "feat(identity): pre token generation trigger resolves the member through IdentityLink"`

### Task 2: The `MapleIdentity` stack

**Files:**
- Create: `packages/infra/lib/identity-stack.ts`, `packages/infra/test/identity-stack.test.ts`
- Optional: `packages/infra/lib/node-function.ts`. Extract the runner's shared `NodejsFunction` bundling options (ESM, node24, arm64, the `createRequire` banner, `projectRoot`, `depsLockFilePath`) so both stacks use them, if you can do it without changing the runner's template. `runner-stack.test.ts` must still pass unchanged.
- Modify: `packages/infra/bin/app.ts`, `packages/infra/CLAUDE.md`, `packages/infra/package.json` (add `@maple/identity` as a dev dependency, so `turbo` builds it before synth)

**Interfaces:**
- Consumes: the handler entry `packages/identity/src/aws/pre-token-generation.ts` (export `handler`) and `DATABASE_URL_PARAMETER` from `runner-stack.ts`.
- Produces:
  - `class IdentityStack extends Stack` with `props: StackProps & { webUrls: string[] }`.
  - Stack outputs named exactly `UserPoolId`, `UserPoolClientId`, `HostedDomainUrl` (`https://<prefix>.auth.us-east-2.amazoncognito.com`), `Issuer` (`https://cognito-idp.us-east-2.amazonaws.com/<UserPoolId>`).
  - In `bin/app.ts`: `new IdentityStack(app, "MapleIdentity", { env, webUrls: ["http://localhost:3000/", ...(context webUrls, comma-separated)] })`.

- [ ] **Step 1:** Write the failing template tests:
  - `AdminCreateUserConfig.AllowAdminCreateUserOnly` is `true`.
  - `AliasAttributes` contains exactly `preferred_username` and `email`, and `UsernameAttributes` is absent.
  - `UsernameConfiguration.CaseSensitive` is `false`.
  - The user pool's `DeletionPolicy` is `Retain`.
  - The client has `GenerateSecret` false or absent, `AllowedOAuthFlows` `["code"]`, `AllowedOAuthScopes` containing `openid` and `profile`, `EnableTokenRevocation` true, and a refresh-token rotation setting present.
  - `CallbackURLs` contains `http://localhost:3000/`.
  - `LambdaConfig.PreTokenGeneration` is set, and the trigger function has `Timeout: 5`, `nodejs24.x` and arm64.
  - The four outputs exist.
- [ ] **Step 2:** Run `npm test --workspace=@maple/infra`. Expected: FAIL.
- [ ] **Step 3:** Implement the stack.
  - `featurePlan: FeaturePlan.ESSENTIALS`. Use `signInAliases: { username: true, preferredUsername: true, email: true }`, `signInCaseSensitive: false`, `selfSignUpEnabled: false` and `accountRecovery: AccountRecovery.NONE`.
  - Use a prefix domain (for example `maple-${this.account}`; check that it's allowed). Managed login (the newer version, with `CfnManagedLoginBranding` and `useCognitoProvidedValues: true`) is preferred if the Essentials plan supports it. Otherwise use the classic hosted UI, and say which in `CLAUDE.md`.
  - For refresh rotation, use the CDK property if your `aws-cdk-lib` has one; otherwise use an escape-hatch override on `RefreshTokenRotation`. Verify the CloudFormation property name against the docs.
  - Grant the trigger SSM and KMS read access the same way the runner does.
- [ ] **Step 4:** Run `npm test --workspace=@maple/infra && npm run synth --workspace=@maple/infra -- MapleIdentity`. Expected: PASS, and the synth succeeds. **Don't deploy.**
- [ ] **Step 5:** Update `packages/infra/CLAUDE.md`: the second stack, what it creates, that the user pool is retained and that its sign-in settings are fixed at creation, and the `webUrls` context.
- [ ] **Step 6:** Commit only `packages/infra` and the lockfile: `git commit -m "feat(infra): MapleIdentity stack with the user pool and the sign-in trigger"`

### Task 3: `CognitoIdentityProvider`

**Files:**
- Create: `packages/identity/src/cognito-provider.ts`, `packages/identity/src/cognito-provider.test.ts`
- Modify: `packages/identity/src/index.ts`, `packages/identity/package.json` (add the dependency `oidc-client-ts`)

**Interfaces:**
- Consumes: `CLAIMS` (Task 1); `SessionSchema`, `RoleSchema`, `permissionsForRole` from `@maple/schema`.
- Produces:
  - `sessionFromClaims(claims: Record<string, unknown>): { session: Session; choice: SignInChoice } | null`.
  - `type CognitoConfig = { authority: string; clientId: string; domain: string; redirectUri: string }`.
  - `interface OidcClient { signinRedirect(): Promise<void>; signinCallback(url: string): Promise<unknown>; getUser(): Promise<{ profile: Record<string, unknown>; expired?: boolean } | null>; signinSilent(): Promise<{ profile: Record<string, unknown> } | null>; removeUser(): Promise<void> }`. This is the subset of `UserManager` used.
  - `class CognitoIdentityProvider implements IdentityProvider`, constructed with `{ config: CognitoConfig; client?: OidcClient; location?: Pick<Location, "href" | "assign">; history?: Pick<History, "replaceState"> }`. The defaults are a real `UserManager` (`response_type: "code"`, `scope: "openid profile"`, `userStore: new WebStorageStateStore({ store: window.localStorage })`), `window.location` and `window.history`.
  - `createCognitoProviderFromEnv(env: Record<string, string | undefined>): CognitoIdentityProvider`. It reads `VITE_COGNITO_AUTHORITY`, `VITE_COGNITO_CLIENT_ID` and `VITE_COGNITO_DOMAIN`, and throws, naming the first one that's missing. `redirectUri` is `window.location.origin + "/"`.

**Behavior:**
- **One memoized "settle" promise.** If the URL has `code` or `error` and `state` in the query, run `signinCallback` (on an error, swallow it and resolve signed out). Then `replaceState` to drop the query in both cases. Then `getUser()`. If the user has expired, `signinSilent()`; if that rejects, `removeUser()` and settle as signed out.
- Both `getSession()` and `listSignInChoices()` await that same promise.
- `signIn()` → `signinRedirect()`, ignoring `memberId`.
- `signOut()` → `removeUser()`, then `location.assign(`${domain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(redirectUri)}`)`. Cognito's discovery document has no `end_session_endpoint`.

- [ ] **Step 1:** Write the failing tests, using a fake `OidcClient`:
  - `sessionFromClaims` with the four claims for Parent A returns a session whose `permissions` equal `permissionsForRole("parent")`.
  - A missing `maple:memberId` → `null`; `maple:role: "admin"` → `null`; a non-UUID member id → `null`.
  - **Race (Review focus 1):** with `href` `http://localhost:3000/?code=c&state=s` and a fake whose `signinCallback` resolves after a tick, call `getSession()` and `listSignInChoices()` together. The session's member id equals the first choice's `memberId`, and `signinCallback` is called once.
  - **Error return (Review focus 2):** `?error=access_denied&state=s` with `signinCallback` rejecting → `getSession()` resolves `null`, `replaceState` was called with a URL without the query, and `signinRedirect` was not called.
  - **Refresh (Review focus 3):** `getUser` returns `{ expired: true }` and `signinSilent` returns a valid profile → a session. If `signinSilent` rejects → `null`, and `removeUser` was called.
  - Signed out → `listSignInChoices()` resolves `[]`.
  - `signOut()` calls `assign` with `https://d.example/logout?client_id=cid&logout_uri=http%3A%2F%2Flocalhost%3A3000%2F`.
- [ ] **Step 2:** Run `npm test --workspace=@maple/identity`. Expected: FAIL.
- [ ] **Step 3:** Implement as described above.
- [ ] **Step 4:** Run `npm test --workspace=@maple/identity && npm run typecheck --workspace=@maple/identity`. Expected: PASS.
- [ ] **Step 5:** Commit `packages/identity` and the lockfile: `git commit -m "feat(identity): Cognito provider on oidc-client-ts"`

### Task 4: Wire the web app

**Files:**
- Modify:
  - `apps/web/app/lib/identity.ts`
  - `apps/web/app/domains/identity/hooks/SessionProvider.tsx`
  - `apps/web/app/domains/identity/hooks/sessionContext.ts` (if the `signIn` type changes)
  - `apps/web/app/domains/identity/ui/SignedInAs.tsx`
  - `apps/web/app/domains/identity/CLAUDE.md`
  - `packages/identity/CLAUDE.md`
- Create:
  - `apps/web/app/domains/identity/ui/SignInButton.tsx`
  - `apps/web/.env.example`

**Interfaces:**
- Consumes: `createCognitoProviderFromEnv` (Task 3) and `DevIdentityProvider`.
- Produces: `getIdentityProvider()`. It returns `createCognitoProviderFromEnv(import.meta.env)` when `import.meta.env.VITE_IDENTITY_PROVIDER === "cognito"`; otherwise it returns the dev provider. Any other non-empty value throws, naming the value.

- [ ] **Step 1:** In `SessionProvider`, when nobody is signed in:
  - if `state.members` is empty, render `<SignInButton onSignIn={() => state.provider.signIn()} />` (a centered "Sign in" button);
  - otherwise render `SignInPicker` as today.

  If the session exists but its member isn't in `members`, render the sign-in button rather than a blank screen.
- [ ] **Step 2:** In `SignedInAs`, render the "Switch to" group and its separator only when `others.length > 0`.
- [ ] **Step 3:** Write `.env.example` with `VITE_IDENTITY_PROVIDER=dev`, plus empty `VITE_COGNITO_AUTHORITY=`, `VITE_COGNITO_CLIENT_ID=` and `VITE_COGNITO_DOMAIN=`, and a comment saying where each comes from (the `MapleIdentity` stack outputs `Issuer`, `UserPoolClientId` and `HostedDomainUrl`). Check that `apps/web/.env` is gitignored (the root `.gitignore` covers `.env`).
- [ ] **Step 4:** Update both `CLAUDE.md` files: two providers chosen by env, the sign-in button, other members showing as "Someone" until there's an API, and the claim names.
- [ ] **Step 5:** Run `npm run typecheck --workspace=@maple/web && npm run lint --workspace=@maple/web && npm run build --workspace=@maple/web`. Then start `npm run dev --workspace=@maple/web` with no `.env` and confirm the dev picker still signs in as Parent A. Expected: PASS, and the picker works.
- [ ] **Step 6:** Commit the files listed: `git commit -m "feat(web): choose the Cognito or dev identity provider by env"`

### Task 5: Account scripts

**Files:**
- Create:
  - `packages/identity/scripts/add-member.ts`
  - `packages/identity/scripts/set-username.ts`
  - `packages/identity/scripts/accounts.ts` (logic)
  - `packages/identity/scripts/accounts.test.ts`
- Modify:
  - `packages/identity/package.json`: the scripts `add-member` and `set-username` (via `tsx`); the dev dependencies `tsx`, `@aws-sdk/client-cognito-identity-provider` and `@aws-sdk/client-cloudformation`; and `scripts/**/*.test.ts` added to `vitest.config.ts`.
  - `packages/identity/CLAUDE.md`

**Interfaces:**
- Consumes: `COGNITO_PROVIDER` (Task 1) and the `MapleIdentity` output `UserPoolId` (Task 2).
- Produces:
  - `addMember(deps: AccountDeps, input: { householdId?: string; newHousehold?: string; name: string; role: Role; username: string; email?: string }): Promise<{ memberId: string; temporaryPassword?: string; repaired: boolean }>`
  - `setUsername(deps: AccountDeps, input: { from: string; to: string }): Promise<void>`
  - `AccountDeps`, a narrow interface over the Cognito calls used:
    - `findByPreferredUsername` and `findByEmail` (both through `ListUsers` with a filter);
    - `createUser` (`AdminCreateUser` with a UUID username, `MessageAction: "SUPPRESS"` and a generated `TemporaryPassword`);
    - `setAttributes` (`AdminUpdateUserAttributes`);

    and over Prisma (`findOrCreateHousehold`, `findOrCreateMember`, `findLink`, `createLink`).

**Behavior:**
- Set `preferred_username` and, when an email is given, `email` with `email_verified: "true"`. Check against the Cognito docs whether `preferred_username` can be set in `AdminCreateUser` while it's an alias. If it can't, set it with `AdminUpdateUserAttributes` right after creating the user.
- An existing user with that `preferred_username`: don't create anything. Ensure the member and link exist (`repaired: true` if anything was added), and return no password.
- An email that belongs to a different user: throw with `"email already used"`.
- The CLI reads the database URL from the SSM parameter `/maple/runner/database-url` (the one the trigger reads) and the pool id from `MapleIdentity`'s outputs. It requires `AWS_PROFILE`, prints the temporary password once, and never prints the database URL.

- [ ] **Step 1:** Write the failing tests with in-memory fakes:
  - A new member → one `createUser`, one member, one link, a temporary password returned.
  - **Re-run (Review focus 5):** an existing username with no link → no `createUser`, one link added, `repaired: true`. A second call → nothing added, `repaired: false`.
  - **An email held by a different user (Review focus 5)** → rejects with `"email already used"`, and nothing is written.
  - The link's provider is `"cognito"` and its `providerUserId` is the created user's `sub`.
  - `setUsername` for an unknown `from` rejects, and for a known one it calls `setAttributes` with `preferred_username`.
- [ ] **Step 2:** Run `npm test --workspace=@maple/identity`. Expected: FAIL.
- [ ] **Step 3:** Implement `accounts.ts`, then the two thin CLI entry points that build the real dependencies and parse `--household`, `--new-household`, `--name`, `--role`, `--username`, `--email`, `--from` and `--to`.
- [ ] **Step 4:** Run `npm test --workspace=@maple/identity && npm run typecheck --workspace=@maple/identity`. Expected: PASS. **Don't run the CLIs against AWS.**
- [ ] **Step 5:** Document the scripts in `packages/identity/CLAUDE.md`: usage, that names are arguments only, and that a parent resets passwords with `aws cognito-idp admin-set-user-password`.
- [ ] **Step 6:** Commit `packages/identity` and the lockfile: `git commit -m "feat(identity): add-member and set-username scripts"`

### Task 6: Docs

**Files:**
- Modify:
  - `docs/architecture/adr/0003-identity-and-permissions.md`: set the status to `accepted for people (2026-12-09)`, and add a line pointing to the spec. Also add the decided sign-in aliases and the trigger approach under "People".
- Create:
  - `docs/strategy/delegations/2026-12-09-note-identity-decided.md`: a short note for chief-of-staff asking them to add the `decisions.md` entry (Cognito over Clerk, the trigger approach, changeable usernames) and to mark `open-questions/identity.md` resolved. Both files have Jordan's uncommitted edits, so don't touch them.

- [ ] **Step 1:** Make the edits above.
- [ ] **Step 2:** Check that `git diff --stat` shows only those two paths staged.
- [ ] **Step 3:** Commit: `git commit -m "docs: accept ADR 0003 for people; note for chief-of-staff"`

### Task 7: Deploy and verify (each step gated on Jordan)

- [ ] **Step 1:** Run `AWS_PROFILE=skole-family npm run diff --workspace=@maple/infra -- MapleIdentity` and show Jordan the resources it would create.
- [ ] **Step 2:** **Ask Jordan.** Then run `AWS_PROFILE=skole-family npm run deploy --workspace=@maple/infra -- MapleIdentity`.
- [ ] **Step 3:** **Ask Jordan.** Then create one test parent with `add-member`, using a placeholder name such as "Test Parent", in a placeholder household.
- [ ] **Step 4:** Fill in `apps/web/.env` from the outputs. Then, in a browser:
  - sign in;
  - change the temporary password;
  - see the parent's name and the Automations link;
  - reload and still be signed in;
  - sign out.
- [ ] **Step 5:** Run a negative check: an unlinked account (`aws cognito-idp admin-create-user` with no link) can't sign in, and the app shows the "Sign in" button, not a loop. Then delete that account.
- [ ] **Step 6:** Measure the trigger in its CloudWatch logs (the `Init Duration` plus the `Duration` on a cold start, after Neon has been idle for more than 5 minutes). If the total is over about 3 s, report it to Jordan along with the spec's fallbacks, and don't change anything yet.
- [ ] **Step 7:** Ask Jordan whether to keep or delete the test account and the stack.
