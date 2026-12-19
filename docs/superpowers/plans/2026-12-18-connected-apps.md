# Connected Apps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A parent registers an app in maple's web app, a person allows it, and it calls maple's API as that person through standard OAuth.

**Architecture:** Cognito issues the tokens, one app client per registered app. Maple holds the app and each person's grant in Postgres, shows the Allow page, and refuses tokens for apps nobody allowed through the pre token generation trigger. The API checks tokens inside its Lambdas and narrows the caller's permissions to the app's scopes on every request.

**Tech Stack:** Zod 4, Prisma 7 on Postgres 18, Cognito (Essentials), `aws-jwt-verify`, Hono 5 on Lambda, CDK, TanStack Router and Query, Chakra v3, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-18-connected-apps-design.md`

## Global Constraints

- `APP_SCOPES` is exactly `read:calendar@household` and `update:calendar@household`.
- New permissions: `read:app@household` "See the apps registered in the household.", `create:app@household` "Register an app.", `remove:app@household` "Remove an app for everyone."
- The Cognito scope is `maple/api`. App clients never get `openid`, `profile` or `aws.cognito.signin.user.admin`.
- Access tokens last 1 hour. App refresh tokens last 365 days and don't rotate.
- Redirect URLs: `https`, or `http` for `localhost`, `127.0.0.1` and `[::1]` only. Matching is exact string equality.
- The client secret is returned once with `Cache-Control: no-store`, and is never stored, logged or put in a query key.
- A bad token is a 401. Not being able to fetch Cognito's keys is a 500.
- The live user pool is retained and never replaced. Its web client's settings don't change.
- Regional resources go in `us-east-2`. **Ask Jordan before anything that creates, changes or calls AWS.**
- No `unknown` or `any` (see `.claude/rules/workflow.md`), no real family names, no real domain in the repo.
- Migrations only add.
- Add a changeset to each PR that changes code. Update the `CLAUDE.md` of each workspace in the task that changes it.

**Setup, once per worktree:** `npm ci`, `cp .env.example .env`, `npm run db:up`, `npm run db:migrate`. Workspaces import each other's `dist`, so after changing a package run `npm run build -w <package>` before testing what uses it. `*.int.test.ts` files skip silently without `DATABASE_URL`: check that they ran.

## Releases and stack

| Release | Stack layer (branch) | Tasks |
| --- | --- | --- |
| 1 | `docs/connected-apps-design` | spec and plan |
| 1 | `feat/connected-apps-schema` | 2 |
| 1 | `feat/connected-apps-database` | 3 |
| 1 | `feat/connected-apps-identity` | 4, 5, 6 |
| 1 | `feat/connected-apps-api` | 7, 8, 9, 10 |
| 1 | `feat/connected-apps-infra` | 11 |
| 2 | `feat/connected-apps-gateway` | 12 |
| 2 | `feat/connected-apps-web` | 13, 14, 15 |

**Release 1** makes the Lambdas check tokens while API Gateway still checks them too. **Release 2** removes the gateway's check and shows the screens. Release 2's stack must not merge until release 1 is deployed and Jordan has signed in on the live site. CloudFormation doesn't promise to update functions before routes, so one release could leave the API unchecked for a moment.

## Review Focus

1. **An app's `state` that looks like a number, `true` or JSON.** TanStack Router parses search values, which would change it. The app must get back exactly what it sent. (Task 14)
2. **A `redirect_uri` that already has a query string.** Cancel must add to it, not replace it. (Task 14)
3. **Cognito's keys can't be fetched, and a second request comes seconds later.** `aws-jwt-verify` then throws a "wait" error instead of a fetch error. Both must be a 500, or the web app signs everyone out. (Task 6)
4. **Two apps with the same name.** The Allow page names the app, so a person couldn't tell them apart. Registering a name in use is a 409. (Task 9)
5. **Pressing Allow twice, or allowing an app again.** It succeeds both times and leaves one grant. (Task 3)

---

### Task 1: Check Cognito's behavior on a throwaway pool

**Done on 2026-12-18. Don't run it again:** the answers are in the spec under "Check first", and everything it created was deleted.

Nothing is merged from this task except the answers. **Stop and get Jordan's OK before step 1**, naming what will be created: one user pool with a domain, two app clients, one Lambda and its role, all in `us-east-2` under the project's profile, deleted in step 4.

**Files:**
- Modify: `docs/superpowers/specs/2026-12-18-connected-apps-design.md` ("Check first")
- Scripts: the session's scratchpad only

- [ ] **Step 1: Create the pool.** Name everything `maple-connected-apps-check`. Essentials plan, resource server `maple` with scope `api`, a web client set up like `identity-stack.ts`, an app client set up as in Task 4, and a V2_0 trigger that logs `version`, `triggerSource`, `callerContext.clientId` and `request.scopes`, adds `maple:memberId` to the access token, and throws when its `REFUSE` variable is `on`. Create one test user.
- [ ] **Step 2: Answer the six checks in the spec.** For each, record what was done and what came back. For check 3, set `REFUSE=on` and record the HTTP status and `error` of both a sign-in and a refresh. For check 4, compare the web client's decoded ID token before and after moving the trigger from V1_0 to V2_0.
- [ ] **Step 3: Check that PKCE works for a client with a secret,** by sending `code_challenge` and then `code_verifier`.
- [ ] **Step 4: Delete everything created,** then list pools, functions and roles by that name. Expected: none.
- [ ] **Step 5: Write the answers under "Check first" and commit:** `docs: what Cognito does for connected apps`. If check 4 failed, stop and go to Jordan. If 1, 2 or 3 failed, apply the spec's fallback to Tasks 4 and 5 first.

---

### Task 2: Scopes, permissions and API shapes

**Files:**
- Modify: `packages/schema/src/identity/permissions.ts`, `packages/schema/src/identity/index.ts`, `packages/schema/src/api/index.ts`, `packages/schema/src/api/calendar.ts`
- Create: `packages/schema/src/identity/apps.ts`, `packages/schema/src/api/apps.ts`
- Test: `identity/apps.test.ts`, `api/apps.test.ts`, `identity/roles.test.ts`, `api/calendar.test.ts`

**Interfaces — produces:**

```ts
// identity/permissions.ts: READ_APP_HOUSEHOLD, CREATE_APP_HOUSEHOLD, REMOVE_APP_HOUSEHOLD
// identity/apps.ts
export const APP_SCOPES: readonly [typeof PERMISSIONS.READ_CALENDAR_HOUSEHOLD, typeof PERMISSIONS.UPDATE_CALENDAR_HOUSEHOLD];
export type AppScope = (typeof APP_SCOPES)[number];
/** What an app may do for a person: in its scopes, in APP_SCOPES, and held by the person now. */
export function appPermissions(scopes: readonly string[], held: readonly string[]): AppScope[];
// api/apps.ts: each with a matching z.infer type
RedirectUrlSchema        // string, at most 1024 characters
RegisterAppRequestSchema // { name: trimmed, 1 to 80; redirectUrls: 1 to 10, no repeats; scopes: AppScope[], 1 or more, no repeats }
RegisteredAppSchema      // { id, name, clientId, redirectUrls: string[], scopes: string[], registeredBy: string | null, registeredAt: ISO string, people: int }
AppListResponseSchema    // { apps: RegisteredApp[] }
RegisterAppResponseSchema // { app: RegisteredApp, clientSecret: string }
ConnectedAppSchema       // { id, name, scopes: string[], allowedAt: ISO string, lastUsedAt: ISO string | null }
ConnectedAppsResponseSchema // { apps: ConnectedApp[] }
AppRequestResponseSchema // { id, name, scopes: string[] } (only the scopes the caller holds)
AppIdResponseSchema      // { id } (remove and disconnect)
// api/calendar.ts
AppointmentSavedBySchema // { name: string | null, appName: string | null }
AppointmentResponseSchema // gains savedBy: AppointmentSavedBySchema
```

- [ ] **Step 1: Write the failing tests**

```ts
// identity/apps.test.ts
const both = ["read:calendar@household", "update:calendar@household"];
it("gives an app only what its scopes and the person both allow", () => {
  expect(appPermissions(both, ["read:calendar@household"])).toEqual(["read:calendar@household"]);
  expect(appPermissions(["read:calendar@household"], both)).toEqual(["read:calendar@household"]);
  expect(appPermissions(both, [])).toEqual([]);
});
it("ignores a stored scope that apps may not have", () => {
  expect(appPermissions(["remove:member@household"], ["remove:member@household"])).toEqual([]);
});
it("never lets apps manage people, roles, apps or the household", () => {
  for (const scope of APP_SCOPES) expect(scope).not.toMatch(/:(member|role|app|household)@/);
});

// api/apps.test.ts
it.each(["https://a.example/cb", "http://localhost:8976/cb", "http://127.0.0.1:1/cb", "http://[::1]:1/cb"])("accepts %s", …success true);
it.each(["http://a.example/cb", "http://localhost.evil.example/cb", "https://a.example/cb#x", "https://u:p@a.example/cb", "myapp://cb", "javascript:alert(1)", "/cb", ""])("refuses %s", …success false);
it("keeps a redirect URL exactly as typed", () => expect(RedirectUrlSchema.parse("https://A.example")).toBe("https://A.example"));
it("refuses no scopes, repeated scopes, and a scope apps may not have", …three safeParse calls, success false);
```

Extend `roles.test.ts`'s "has the initial catalog" with the three permissions, and assert that `kid` is unchanged.

- [ ] **Step 2: Run** `npm test -w @maple/schema`. Expected: FAIL, missing exports.
- [ ] **Step 3: Implement.** `appPermissions` filters `APP_SCOPES`, checking `held` with `hasPermission`. `RedirectUrlSchema` uses `URL.canParse`, then checks protocol, hostname, `hash`, `username` and `password`, and returns the input string.
- [ ] **Step 4: Run** `npm test -w @maple/schema && npm run typecheck -w @maple/schema && npm run lint -w @maple/schema`. Expected: PASS.
- [ ] **Step 5: Update** `identity/CLAUDE.md` (an app's scopes are permissions from `APP_SCOPES`; adding one means checking every route that permission opens) and the package's `CLAUDE.md`. **Commit:** `feat(schema): scopes and API shapes for connected apps`

`savedBy` is required, so `apps/functions` won't typecheck until Task 10. To keep this layer green by itself, also have `withMembers` in `apps/functions/src/calendar/calendar.ts` return `savedBy: { name: null, appName: null }`, and add the field to fixtures in `@maple/calendar` and `apps/web`.

---

### Task 3: Apps and grants in the database

**Files:**
- Modify: `packages/prisma/prisma/schema.prisma`, `packages/prisma/src/appointments.ts`, `packages/prisma/src/index.ts`
- Create: `packages/prisma/prisma/migrations/<timestamp>_connected_apps/migration.sql`, `packages/prisma/src/apps.ts`
- Test: `packages/prisma/src/apps.int.test.ts`, `packages/prisma/src/connected-apps-migration.int.test.ts`, `packages/prisma/src/appointments.int.test.ts`

**Interfaces — produces** (`Db` is `PrismaClient | Prisma.TransactionClient`):

```ts
export type AppRow = { id: string; householdId: string; name: string; clientId: string; redirectUrls: string[]; scopes: string[]; createdAt: Date; removedAt: Date | null };
export function createApp(db: Db, data: { householdId: string; name: string; clientId: string; redirectUrls: string[]; scopes: string[]; createdById: string }): Promise<AppRow>;
/** Removed apps included, so the trigger can tell a removed app from the web client. */
export function findAppByClientId(db: Db, clientId: string): Promise<AppRow | null>;
/** Removed apps included. Null for a malformed id or another household's app. */
export function findApp(db: Db, householdId: string, id: string): Promise<AppRow | null>;
/** Case-insensitive, among apps not removed. */
export function appNameTaken(db: Db, householdId: string, name: string): Promise<boolean>;
export function listApps(db: Db, householdId: string): Promise<(AppRow & { registeredBy: string | null; people: number })[]>; // not removed, by name
export function removeApp(tx: Prisma.TransactionClient, id: string): Promise<void>; // keeps the first removedAt; deletes every grant
export function allowApp(db: Db, data: { appId: string; memberId: string; scopes: string[] }): Promise<void>; // upsert
export function disconnectApp(db: Db, appId: string, memberId: string): Promise<void>; // fine when there is none
export function disconnectAllApps(db: Db, memberId: string): Promise<void>;
export type ConnectedAppRow = { id: string; name: string; scopes: string[]; grantedAt: Date; lastUsedAt: Date | null };
export function listConnectedApps(db: Db, memberId: string): Promise<ConnectedAppRow[]>;
export type Grant = { app: { id: string; name: string; clientId: string }; memberId: string; scopes: string[]; lastUsedAt: Date | null };
/** The one answer to "may this app act for this person?". Null unless the app isn't removed, the member isn't removed, both share a household and a grant exists. */
export function findGrant(db: Db, clientId: string, memberId: string): Promise<Grant | null>;
/** Writes only when lastUsedAt is null or 15 minutes old or more. */
export function touchGrant(db: Db, grant: Grant, now: Date): Promise<void>;
// appointments.ts
// SaveAppointment gains: appId?: string
export function appointmentSavedBy(db: Db, appointmentId: string, version: number): Promise<{ name: string | null; appName: string | null }>;
```

- [ ] **Step 1: Write the failing tests.** In `apps.int.test.ts`, with two households from fixtures of its own:

```ts
it("finds a grant only while everything holds", …
  // null before allowApp; found after; null after each of, separately:
  // disconnectApp, removeApp, member.removedAt set, disconnectAllApps
it("never finds a grant across households", … // allowApp forced for another household's member: findGrant is null
it("allows twice and keeps one grant", … // appGrant.count is 1
it("keeps a removed app's row and first removal date, and drops its grants", …)
it("sees a name as taken whatever its case, until the app is removed", …)
it("records use at most every 15 minutes", … // now, now+14min (unchanged), now+15min (changed)
```

In `appointments.int.test.ts`: an appointment saved with `appId` gives `{ name: "parent", appName: "Hearth" }`; one saved without gives `appName: null`; and changing it without the app gives `appName: null` for the new version and still "Hearth" for the old one.

The migration test follows `calendar-screen-migration.int.test.ts`: `parent` roles gain the three permissions once each, `kid` and other roles don't change, and existing appointment versions have a null `appId`.

- [ ] **Step 2: Run** `npm test -w @maple/prisma`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the spec's two models with relations to `Household`, `Principal` (`createdBy`) and `Member`, an index on `App.householdId` and on `AppGrant.memberId`, and a nullable `AppointmentVersion.appId` with `onDelete: Restrict`. Create the migration with `npx prisma migrate dev --name connected_apps --create-only` in `packages/prisma`, then append the role update, copying the `UPDATE "Role"` form of `20261216161652_calendar_screen`. `appointmentSavedBy` reads the creator's name from its member, agent or automation.
- [ ] **Step 4: Run** `npm run db:migrate && npm test -w @maple/prisma && npm run typecheck -w @maple/prisma && npm run lint -w @maple/prisma`. Expected: PASS, with the int tests run.
- [ ] **Step 5: Update** `packages/prisma/CLAUDE.md`. **Commit:** `feat(prisma): store connected apps and who allowed them`

---

### Task 4: Create and delete Cognito app clients

**Files:**
- Create: `packages/identity/src/aws/app-clients.ts`
- Modify: `packages/identity/src/aws/index.ts`, `packages/identity/package.json` (dev: `aws-sdk-client-mock`)
- Test: `packages/identity/src/aws/app-clients.test.ts`

**Interfaces — produces:**

```ts
export const APP_OAUTH_SCOPE = "maple/api";
export interface AppClientStore {
  create(input: { name: string; redirectUrls: string[] }): Promise<{ clientId: string; clientSecret: string }>;
  /** Fine when it is already gone. */
  delete(clientId: string): Promise<void>;
}
export function cognitoAppClientStore(options: { userPoolId: string; region?: string }): AppClientStore;
export function memoryAppClientStore(): AppClientStore & { clientIds(): string[] };
```

- [ ] **Step 1: Write the failing tests.** With `aws-sdk-client-mock`, assert the whole `CreateUserPoolClientCommand` input:

```ts
expect(input).toEqual({
  UserPoolId: "us-east-2_test", ClientName: "Hearth", GenerateSecret: true,
  AllowedOAuthFlowsUserPoolClient: true, AllowedOAuthFlows: ["code"], AllowedOAuthScopes: ["maple/api"],
  CallbackURLs: ["http://localhost:8976/cb"], SupportedIdentityProviders: ["COGNITO"],
  ExplicitAuthFlows: ["ALLOW_REFRESH_TOKEN_AUTH"],
  AccessTokenValidity: 1, RefreshTokenValidity: 365, TokenValidityUnits: { AccessToken: "hours", RefreshToken: "days" },
  EnableTokenRevocation: true, PreventUserExistenceErrors: "ENABLED",
});
```

Also: `CreateManagedLoginBrandingCommand` is sent with `UseCognitoProvidedValues: true` for the new client; when branding fails, the client is deleted and the error is rethrown without the secret in its message; `delete` swallows `ResourceNotFoundException` and nothing else.

- [ ] **Step 2: Run** `npm test -w @maple/identity -- app-clients`. Expected: FAIL.
- [ ] **Step 3: Implement.** Cognito's `ClientName` allows only `[\w\s+=,.@-]`, so replace other characters with `-` there. The real name lives in our row. Add a test for `"Jo's app!"`.
- [ ] **Step 4: Run** the same command, plus typecheck and lint. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(identity): create Cognito clients for connected apps`

---

### Task 5: The token trigger refuses apps nobody allowed

**Files:**
- Modify: `packages/identity/src/aws/pre-token-generation.ts`, `packages/identity/CLAUDE.md`
- Test: `packages/identity/src/aws/pre-token-generation.test.ts`

**Interfaces:**
- Consumes: `findAppByClientId`, `findGrant` (Task 3)
- Produces: `TriggerDeps = { findMemberBySub(sub): …; isApp(clientId: string): Promise<boolean>; hasGrant(clientId: string, memberId: string): Promise<boolean> }`, and a handler typed for `PreTokenGenerationTriggerEvent | PreTokenGenerationV2TriggerEvent`

| Client | Event version 1 | Event version 2 |
| --- | --- | --- |
| Not an app | `claimsOverrideDetails`, as today | the same three claims in `idTokenGeneration`; nothing for the access token |
| An app with a grant | throws | only `maple:memberId`, in `accessTokenGeneration` |
| An app without a grant, or removed | throws | throws |

- [ ] **Step 1: Write the failing tests:** one per cell, asserting the whole response object, plus the existing unlinked and removed-member tests run under both versions. Add: the error for a missing grant contains neither the member's name nor any id.
- [ ] **Step 2: Run** `npm test -w @maple/identity -- pre-token`. Expected: FAIL.
- [ ] **Step 3: Implement.** Branch on `event.version`. The refusal text is `Sign-in refused: this person has not allowed this app`. Look up the member first, then `isApp`, then `hasGrant`.
- [ ] **Step 4: Run** the same command, plus typecheck and lint. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(identity): give tokens only to apps a person has allowed`

---

### Task 6: Check tokens in code

**Files:**
- Create: `packages/identity/src/aws/tokens.ts`
- Modify: `packages/identity/src/aws/index.ts`, `packages/identity/package.json` (add `aws-jwt-verify`)
- Test: `packages/identity/src/aws/tokens.test.ts`

**Interfaces — produces:**

```ts
/** Who a verified token speaks for. `clientId` is the app's, or null for the web app. */
export type TokenIdentity = { memberId: string; clientId: string | null };
/** Null for a missing or bad token. Throws when Cognito's keys can't be read: that says nothing about the token. */
export type TokenVerifier = (authorization: string | undefined) => Promise<TokenIdentity | null>;
export function cognitoTokenVerifier(options: {
  userPoolId: string; webClientId: string;
  /** For tests. Fetches the pool's JWKS document. */
  fetchKeys?: (uri: string) => Promise<ArrayBuffer>;
}): TokenVerifier;
```

- [ ] **Step 1: Write the failing tests,** signing real RS256 tokens with a key from `node:crypto` and serving its JWKS through `fetchKeys`:

```ts
it("reads the member from the web app's ID token", … // { memberId, clientId: null }
it("reads the member and the app from an app's access token", … // { memberId, clientId: "app-1" }
it.each([
  "no header", "not Bearer", "garbage", "signed by another key", "another issuer", "expired",
  "the web client's access token", "an app's ID token", "an access token with no maple:memberId",
])("answers null for %s", …);
it("accepts the scheme in any case", … // "bearer <token>"
it("throws when the keys can't be fetched, and again straight after", … // two calls, both reject
```

- [ ] **Step 2: Run** `npm test -w @maple/identity -- tokens`. Expected: FAIL.
- [ ] **Step 3: Implement** with `CognitoJwtVerifier`, `tokenUse: null` and `clientId: null`, then apply our own rules on `token_use`, `aud` and `client_id`. The web client's id on an access token is null, not an app. Rethrow the library's fetch errors and `WaitPeriodNotYetEndedJwkError`; its other errors are null. Create the verifier once per container, so keys stay cached.
- [ ] **Step 4: Run** the same command, plus typecheck and lint. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(identity): verify web and app tokens`

---

### Task 7: The caller may be an app

**Files:**
- Modify: `apps/functions/src/shared/{caller,api,lambda}.ts`, `apps/functions/src/team/{app,lambda,local,members}.ts`, `apps/functions/src/{chat/lambda,automations/runs-lambda}.ts`, `apps/functions/src/household/routes.ts`, `apps/functions/CLAUDE.md`, and every test that passes `memberIdOf`
- Test: `apps/functions/src/shared/api.test.ts`, new `apps/functions/src/shared/caller.int.test.ts`, the three `lambda.test.ts` files, `team/local.test.ts`

**Interfaces:**
- Consumes: `TokenIdentity`, `TokenVerifier`, `cognitoTokenVerifier`, `findGrant`, `touchGrant`, `appPermissions`
- Produces:

```ts
export type Caller = MemberWithRoles & { app: { id: string; name: string; clientId: string } | null };
export function loadCaller(db: PrismaClient | Prisma.TransactionClient, identity: TokenIdentity): Promise<Caller>;
/** The same caller again, app included, for a re-check inside a transaction. */
export const identityOfCaller: (caller: Caller) => TokenIdentity;
// deps of withCaller and createApi: `memberIdOf` becomes
identityOf: (c: Context) => Promise<TokenIdentity | null>;
// ApiRoute gains
/** Set on a "signed-in" route that connected apps may call too. Others refuse them. */
apps?: true;
// lambda.ts: replaces memberIdFromClaims and memberIdOf
export const identityFrom: (verify: TokenVerifier) => (c: Context) => Promise<TokenIdentity | null>;
```

- [ ] **Step 1: Write the failing tests**

```ts
// api.test.ts: no database. Walks every route table, CHAT_ROUTES included.
it("lets an app with every scope reach only the calendar, /v1/me and the household", …
  // reachable = routes where guard is "signed-in" ? route.apps : guard.every((p) => hasPermission([...APP_SCOPES], p))
  expect(reachable.sort()).toEqual([
    "GET /v1/calendar/appointments", "GET /v1/calendar/appointments/:id", "GET /v1/calendar/people",
    "GET /v1/household", "GET /v1/me", "POST /v1/calendar/appointments", "PUT /v1/calendar/appointments/:id",
  ]);

// caller.int.test.ts: through createApi, with an app holding both calendar scopes
it("acts for a kid with only what the kid holds", … // GET appointments 200, POST 403
it("loses a permission on the next request when the person does", …)
it("is a 401 once disconnected, once the app is removed, and once the person is", …)
it("is refused a signed-in route that isn't marked for apps", … // GET /v1/chat/sync, 403
it("gets its narrowed permissions from /v1/me", …)
it("keeps the app when a write loads the caller again", … // loadCaller(tx, identityOfCaller(caller)).permissions is still narrowed
it("records when it was last used, and still answers if that write fails", …)
```

In each `lambda.test.ts`: without an `authorization` header the answer is 401, **even when the event carries gateway claims naming a member**; and a missing `WEB_CLIENT_ID` is a logged 500.

In `local.test.ts`: `x-maple-dev-app` alone is a 401, and neither dev header appears in any Lambda's bundle.

- [ ] **Step 2: Run** `npm test -w @maple/functions`. Expected: FAIL.
- [ ] **Step 3: Implement.** With a `clientId`, `loadCaller` needs `findGrant`, or it answers 401, and sets `permissions` to `appPermissions(grant.scopes, member.permissions)`. `withCaller` calls `touchGrant` and logs a failure without failing the request. `createApi` refuses an app on an unmarked `"signed-in"` route with 403 "Connected apps can't do that." All three Lambda entries read `USER_POOL_ID` and `WEB_CLIENT_ID`. `local.ts` reads the two dev headers.
- [ ] **Step 4: Run** `npm test -w @maple/functions && npm run typecheck -w @maple/functions && npm run lint -w @maple/functions`. Expected: PASS.
- [ ] **Step 5: Update** `apps/functions/CLAUDE.md`: the member id comes only from a token `withCaller` verified; a new `"signed-in"` route refuses apps unless marked. **Commit:** `feat(functions): check tokens in the API and let apps act for people`

---

### Task 8: Resets and removals disconnect apps

**Files:**
- Modify: `apps/functions/src/team/members.ts`, `apps/functions/CLAUDE.md`
- Test: `apps/functions/src/team/members.int.test.ts`

**Interfaces — consumes:** `disconnectAllApps(tx, memberId)`, `allowApp`, `findGrant`

- [ ] **Step 1: Write the failing tests:** after `resetMemberPassword`, after `removeMember`, and after `removeMember` then `restoreMember`, `findGrant` is null. When the account store fails during a reset, the grant is gone all the same. Another member's grant for the same app is untouched.
- [ ] **Step 2: Run** `npm test -w @maple/functions -- members`. Expected: FAIL.
- [ ] **Step 3: Implement** inside each function's existing `serializable` block, after `checkTarget` and before any Cognito call.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(functions): disconnect a person's apps on a reset or removal`

---

### Task 9: The apps routes

**Files:**
- Create: `apps/functions/src/apps/routes.ts`, `apps/functions/src/apps/apps.ts`
- Modify: `apps/functions/src/team/{lambda,local}.ts`, `apps/functions/src/shared/api.test.ts`, `apps/functions/CLAUDE.md`
- Test: `apps/functions/src/apps/routes.int.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 4 and 7
- Produces: `APP_ROUTES: ApiRoute<AppsDeps>[]` with `AppsDeps = { prisma: PrismaClient; appClients: AppClientStore }`, serving the spec's seven routes and Task 2's shapes. `GET /v1/apps/request` reads `clientId` and `redirectUri` from the query.

| Case | Answer |
| --- | --- |
| Registering with a scope the caller doesn't hold | 403 "You can't give an app permissions you don't have." |
| Registering a name in use | 409 "An app with that name is already registered." |
| `request` or `grant` for an unknown, removed or other household's app | 404 "There is no such app." |
| `request` with a redirect URL that isn't registered | 400 "This app didn't give an address it's registered with." |
| Allowing with none of the app's scopes | 403 "You don't have any of the permissions this app asks for." |
| Removing when Cognito fails | 500 "The app can't be used any more, but removing it didn't finish. Try again." |

- [ ] **Step 1: Write the failing tests:** one per row above, plus:

```ts
it("registers an app and answers with its secret once", … // 201, cache-control "no-store"; the list doesn't contain the secret
it("deletes the Cognito client when the row can't be saved, and logs no secret", …)
it("cuts an app off even when Cognito fails, and removing it again finishes", … // 500, findGrant null, then 200
it("shows only the scopes the person holds", … // a kid: ["read:calendar@household"]
it("stores every registered scope in the grant", …)
it("lists a person's own connected apps and nobody else's", …)
it("refuses every one of these routes to an app", … // 403 for all seven
```

- [ ] **Step 2: Run** `npm test -w @maple/functions -- apps/routes`. Expected: FAIL.
- [ ] **Step 3: Implement.** Registering checks the caller and the name in a `serializable` transaction, creates the Cognito client outside any transaction, then repeats the checks and writes the row in a second one, deleting the client if that throws. Removing runs `removeApp` in a transaction, then `appClients.delete`. Add `APP_ROUTES` to both entries and to the route walk, whose expected list must not change.
- [ ] **Step 4: Run** `npm test -w @maple/functions`, plus typecheck and lint. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(functions): register, allow and remove apps`

---

### Task 10: Appointments say which app saved them

**Files:**
- Modify: `apps/functions/src/calendar/calendar.ts`
- Test: `apps/functions/src/calendar/routes.int.test.ts`

**Interfaces — consumes:** `saveAppointment`'s `appId`, `appointmentSavedBy`, `Caller.app`

- [ ] **Step 1: Write the failing tests:** an appointment added through an app answers `savedBy: { name: "parent", appName: "Hearth" }`; after the person changes it themselves, `GET` answers `appName: null`; an app's stale change is still a 409.
- [ ] **Step 2: Run** `npm test -w @maple/functions -- calendar`. Expected: FAIL.
- [ ] **Step 3: Implement,** replacing Task 2's placeholder `savedBy`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(functions): say which app saved an appointment`

---

### Task 11: Infrastructure for release 1

**Files:**
- Modify: `packages/infra/lib/identity-stack.ts`, `packages/infra/lib/api-stack.ts`, `packages/infra/CLAUDE.md`
- Test: `packages/infra/test/identity-stack.test.ts`, `packages/infra/test/api-stack.test.ts`, `packages/infra/test/web-stack.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// web-stack.test.ts (passes already: it pins what the Allow page relies on)
// The distribution's only cache behavior uses AWS's managed security headers policy, so no other site can frame the app.
// identity-stack.test.ts
// The pool's LambdaConfig has PreTokenGenerationConfig { LambdaVersion: "V2_0", LambdaArn: anyValue }.
// One AWS::Cognito::UserPoolResourceServer: Identifier "maple", Scopes [{ ScopeName: "api", ScopeDescription: anyValue }].
// The web client's properties are unchanged: the existing tests pass untouched.
// api-stack.test.ts
// Team, Runs and Chat each have USER_POOL_ID and WEB_CLIENT_ID, imported from this pool and its web client.
// Team's Cognito actions gain exactly CreateUserPoolClient, DeleteUserPoolClient and CreateManagedLoginBranding, on this pool only.
// The JWT authorizer tests pass untouched: release 1 keeps it.
```

- [ ] **Step 2: Run** `npm test -w @maple/infra`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `pool.addTrigger(cognito.UserPoolOperation.PRE_TOKEN_GENERATION_CONFIG, trigger, cognito.LambdaVersion.V2_0)` in place of `lambdaTriggers`, and `pool.addResourceServer`.
- [ ] **Step 4: Run** `npm test -w @maple/infra`. Expected: PASS. Then, with Jordan's OK to read the live stack, run `npm run diff -w @maple/infra -- MapleIdentity`. Expected: the user pool is **modified, not replaced**. Stop if it says otherwise.
- [ ] **Step 5: Commit:** `feat(infra): prepare Cognito and the API for connected apps`

**After release 1 deploys:** Jordan signs in on the live site, reloads after an hour (a token refresh), and uses the calendar, chat and an automation's run log. Only then does release 2 merge.

---

### Task 12: Open the gateway to apps (release 2)

**Files:**
- Modify: `packages/infra/lib/api-stack.ts`, `packages/infra/CLAUDE.md`
- Test: `packages/infra/test/api-stack.test.ts`

- [ ] **Step 1: Change the tests.** "puts the JWT authorizer on every route" becomes "leaves the token check to the functions": the same route list, each `AuthorizationType` is `NONE`, there is no `AWS::ApiGatewayV2::Authorizer`, and **the function behind every route has `USER_POOL_ID` and `WEB_CLIENT_ID`**. Delete "accepts only this pool's web client", which Task 6 now covers.
- [ ] **Step 2: Run** `npm test -w @maple/infra`. Expected: FAIL.
- [ ] **Step 3: Remove the authorizer.** Keep naming the five methods, because API Gateway still answers preflight itself.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(infra): let connected apps reach the API`. The PR description says it must wait for release 1 to be live.

---

### Task 13: Hooks for apps

**Files:**
- Create: `packages/connected-apps/` (`@maple/connected-apps`), with the same files and scripts as `packages/team`, and a `CLAUDE.md`
- Modify: `package-lock.json` (run `npm install`), `.claude/rules/start-here.md`'s repo layout
- Test: `packages/connected-apps/src/hooks.test.tsx`

**Interfaces — produces:**

```ts
export function ConnectedAppsProvider(props: { client: ApiClient; children: ReactNode }): JSX.Element;
export function useRegisteredApps(options: { enabled: boolean }): UseQueryResult<AppListResponse>;
export function useConnectedApps(): UseQueryResult<ConnectedAppsResponse>;
export function useAppRequest(input: { clientId: string; redirectUri: string }): UseQueryResult<AppRequestResponse>;
export function useRegisterApp(): UseMutationResult<RegisterAppResponse, Error, RegisterAppRequest>;
export function useRemoveApp(): UseMutationResult<AppIdResponse, Error, { id: string }>;
export function useAllowApp(): UseMutationResult<ConnectedApp, Error, { id: string }>;
export function useDisconnectApp(): UseMutationResult<AppIdResponse, Error, { id: string }>;
```

- [ ] **Step 1: Write the failing tests,** following `packages/team/src/hooks.test.tsx`: each hook's method and path; `clientId` and `redirectUri` are URL-encoded; every mutation refetches both lists, after a failure too; a registered secret leaves the cache after `reset()`; `enabled: false` sends nothing.
- [ ] **Step 2: Run** `npm test -w @maple/connected-apps`. Expected: FAIL.
- [ ] **Step 3: Implement,** with `@maple/team`'s query and mutation options (`networkMode`, retry policy, `gcTime: 0` for the secret).
- [ ] **Step 4: Run** the same command, plus typecheck and lint. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(connected-apps): hooks for the apps API`

---

### Task 14: The Allow page

**Files:**
- Modify: `packages/identity/src/cognito-provider.ts`
- Create: `apps/web/app/routes/connect.tsx`, `apps/web/app/domains/apps/{CLAUDE.md,index.ts}`, `apps/web/app/domains/apps/hooks/connectRequest.ts`, `apps/web/app/domains/apps/ui/ConnectPage.tsx`
- Test: `packages/identity/src/cognito-provider.test.ts`, `apps/web/app/domains/apps/hooks/connectRequest.test.ts`, `apps/web/app/domains/apps/ui/ConnectPage.test.tsx`

**Interfaces — produces:**

```ts
// connectRequest.ts: pure
export type ConnectRequest = { clientId: string; redirectUri: string; responseType: string; state: string | null; codeChallenge: string | null; codeChallengeMethod: string | null };
/** Reads the raw query string. Null when client_id or redirect_uri is missing or repeated. */
export function readConnectRequest(search: string): ConnectRequest | null;
/** Cognito's authorize URL for this request, with scope=maple/api. */
export function authorizeUrl(cognitoDomain: string, request: ConnectRequest): string;
/** Back to the app with an error. Keeps the redirect URL's own query. */
export function errorUrl(request: ConnectRequest, error: "access_denied" | "unsupported_response_type"): string;
```

- [ ] **Step 1: Write the failing tests**

```ts
// connectRequest.test.ts
it.each(["123", "true", '{"a":1}', "a+b/c==", "é &="])("gives back the state %s exactly", (state) => {
  const request = readConnectRequest(`?${new URLSearchParams({ client_id: "c", redirect_uri: "https://a.example/cb?x=1", response_type: "code", state })}`)!;
  expect(new URL(authorizeUrl("https://login.example", request)).searchParams.get("state")).toBe(state);
  const back = new URL(errorUrl(request, "access_denied"));
  expect([back.searchParams.get("x"), back.searchParams.get("error"), back.searchParams.get("state")]).toEqual(["1", "access_denied", state]);
});
it("passes on PKCE, leaves out what wasn't sent, and replaces the app's own scope", …)
it("is null when client_id or redirect_uri is missing or sent twice", …)
```

`ConnectPage.test.tsx`:
- It names the app, the person, each scope's catalog description, and the redirect URL's host.
- Allow calls the API **before** leaving, then goes to `authorizeUrl`. If that call fails, it stays and shows the error.
- Cancel goes to `errorUrl` and calls nothing.
- On a 404 or 400 it shows the API's message, with **no link or redirect to the app**.
- A `response_type` other than `code` goes back with `unsupported_response_type`, but only after the API has accepted the redirect URL.
- With no scopes held, it says so and has no Allow button.
- With the dev provider, Allow saves the grant, then says there is no sign-in server here.

`cognito-provider.test.ts`:
- Signing in from `/connect?…` passes that path and query as the OIDC `state`, and the return calls `location.replace` with it.
- Signing in from any other path returns to `/`, as today.
- A returned state that doesn't begin with `/connect?` is ignored.

- [ ] **Step 2: Run** `npm test -w @maple/identity -- cognito-provider` and `npm test -w @maple/web -- domains/apps`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `signinRedirect({ state: { returnTo } })`, which `oidc-client-ts` keeps per request and clears on return. Use a full `location.replace` rather than the router, because `/` may already be redirecting to another page. The route sits outside `_layout`, so there is no sidebar, and reads `window.location.search`, never the router's parsed search. It wraps the page in `ConnectedAppsProvider`.
- [ ] **Step 4: Run** both commands, plus typecheck and lint for both workspaces. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(web): ask before an app may act for someone`

---

### Task 15: The Apps screen and "Saved by"

**Files:**
- Create: `apps/web/app/routes/_layout.apps.tsx`, `apps/web/app/domains/apps/ui/{AppsPage,RegisterAppDialog,AppSecretDialog,RemoveAppDialog}.tsx`
- Move: `CopyableValue.tsx` and `copyText.ts` from `domains/team` to `~/lib`
- Modify: `apps/web/app/routes/_layout.tsx`, `apps/web/app/domains/menu/ui/Sidebar.tsx`, `apps/web/app/domains/calendar/ui/AppointmentDialog.tsx`, the Team screen's reset and remove dialogs, `apps/web/app/domains/CLAUDE.md`, `README.md`
- Test: `AppsPage.test.tsx`, `Sidebar.test.tsx`, `AppointmentDialog.test.tsx`, `TeamPage.test.tsx`

**Interfaces — consumes:** Task 13's hooks, `PERMISSION_DESCRIPTIONS`, `APP_SCOPES`, `savedBy`

- [ ] **Step 1: Write the failing tests**
  - A kid sees "Apps you've allowed" only, and no request goes to `GET /v1/apps`.
  - A parent sees both lists. Register and Remove each follow their own permission.
  - Registering offers only scopes the person holds, and shows the API's 409 beside the name.
  - The secret dialog shows the client ID, secret, authorize URL (`<origin>/connect`) and token URL (`<Cognito domain>/oauth2/token`). Escape and clicking outside don't close it. After Done the secret isn't in the page or the query cache.
  - A failed removal shows the API's message and Retry, and Retry sends `DELETE` again.
  - The sidebar shows Apps to everyone.
  - The appointment dialog shows "Saved by Parent A via Hearth" and "Saved by Parent A", and shows nothing when the name is null.
  - The reset and remove dialogs say "Their connected apps will be disconnected."
- [ ] **Step 2: Run** `npm test -w @maple/web`. Expected: FAIL.
- [ ] **Step 3: Implement,** following the Team screen's dialogs.
- [ ] **Step 4: Run** `npm test -w @maple/web`, plus typecheck and lint. Expected: PASS. Then run the app locally as a parent and a kid at phone width: register an app, open `/connect?client_id=…&redirect_uri=…&response_type=code&state=123`, allow it, call `GET /v1/me` with both dev headers, disconnect, and call it again. Expected: 200 with two permissions, then 401.
- [ ] **Step 5: Add "Connecting an app" to `README.md`** (register, the two URLs, the header to send, remembering appointment ids). **Commit:** `feat(web): an Apps screen to register, connect and remove apps`

**After release 2 deploys,** with Jordan's OK, since this is the live household: register a test app with a `localhost` redirect URL, connect it, add an appointment a year out, refresh the token, disconnect, confirm a 401 and a refused refresh, then cancel the appointment and remove the app.
