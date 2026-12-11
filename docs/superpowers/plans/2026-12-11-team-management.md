# Team Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parents manage the household's people from a Team screen, backed by composable roles in Postgres and the first HTTP API on Lambda.

**Architecture:** Roles become rows (`Role`, `MemberRole`); a member's permissions are the union of their roles. One Hono app serves the team API: on Lambda behind an API Gateway HTTP API with a Cognito JWT authorizer, and locally as a Node server. The browser learns its permissions from `GET /v1/me`. `@maple/team` holds the React hooks; `apps/web` holds the screen.

**Tech Stack:** TypeScript, Zod 4, Prisma 7 / Postgres 18, Hono 5 (`hono`, `@hono/aws-lambda`, `@hono/node-server`), AWS CDK, React 19, TanStack Query 5, Chakra UI v3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-team-management-design.md`

## Global Constraints

- Access is checked with `hasPermission` on a permission, **never on a role name**.
- Permissions are `verb:resource@scope` and must be in `PERMISSIONS` with a description.
- Role contents are read from the database at request time, never from code.
- Never key on a provider's user id outside `IdentityLink` and `packages/identity/src/aws`.
- A password is never logged, cached or put in a URL. Responses carrying one send `Cache-Control: no-store`.
- `x-maple-dev-member` is accepted only by `apps/functions/src/team/local.ts`.
- Only route and middleware files import `hono`. `@maple/schema` imports no React, Prisma or AWS SDK.
- Regional resources go in `us-east-2`. **Do not deploy, push a tag, or call Cognito without Jordan's go-ahead.**
- No real family names, account ids or profile names in the repo. Prior Art is never copied or named otherwise.
- Web: Chakra v3 compound components, `Stack direction=…`, Tabler icons only, one component per file with `export default function`; domains import others only through `index.ts`.
- Commits: conventional messages. Pull requests end with the Claude Code attribution line.

## Review Focus

1. **Several requests at once with an expired token:** one refresh, shared. Cognito rotates refresh tokens, so parallel refreshes could sign the person out. (Task 6)
2. **Switching or signing out on a shared device:** the next person never sees the previous person's cached data. (Task 6)
3. **A malformed id, body or JSON:** 404 or 400 with our error shape, never a 500. (Tasks 4, 5)
4. **Usernames typed with capitals, spaces or an `@`:** trimmed and lowercased; an `@` is refused, because Cognito treats it as an email. (Task 1)
5. **Adding someone whose name matches a removed person:** a 409 that says to restore them, not a raw database error. (Task 5)

## Before starting

Local Postgres is shared with the other checkouts, and Task 2's migration would break their seed. Use a separate database:

```bash
cp .env.example .env    # gitignored
docker exec maple-postgres-1 createdb -U maple maple_team
# in .env set: DATABASE_URL="postgresql://maple:maple@localhost:54329/maple_team"
npm ci && npm run db:migrate && npm run db:seed && npm test
```

Expected: all tests pass before any change.

## File map

| Path | Responsibility |
| --- | --- |
| `packages/schema/src/identity/roles.ts` | `HouseholdRole`, `STARTER_ROLES`, `effectivePermissions` |
| `packages/schema/src/identity/managing.ts` | Who may manage whom |
| `packages/schema/src/api/{errors,team}.ts` | Error shape; request and response shapes |
| `packages/prisma/src/{members,transactions}.ts` | Members with roles; serializable retry |
| `packages/identity/src/aws/{accounts,cognito-accounts,database}.ts` | Account logic; Cognito wiring; database URL loading |
| `packages/identity/src/api-client.ts` | Browser API client |
| `apps/functions/src/shared/*` | Caller, `requirePermission`, error mapping |
| `apps/functions/src/team/{app,members,lambda,local}.ts` | Routes; logic; the two entries |
| `packages/infra/lib/api-stack.ts` | `MapleApi` |
| `packages/team/src/*` | Hooks |
| `apps/web/app/domains/team/*` | Screen |

---

# Pull request 1: roles, API, session, infrastructure

### Task 1: Schema: permissions, starter roles, rules and API shapes

Additive only. The old `Role`, `RoleSchema`, `ROLE_PERMISSIONS` and `Member.role` stay until Task 6.

**Files:**
- Modify: `packages/schema/src/identity/{permissions,roles,index}.ts`, `roles.test.ts`, `src/index.ts`
- Create: `packages/schema/src/identity/managing.ts`, `managing.test.ts`; `packages/schema/src/api/{index,errors,team}.ts`, `team.test.ts`

**Interfaces (produces):**

```ts
// permissions.ts: READ_MEMBER_HOUSEHOLD, CREATE_MEMBER_HOUSEHOLD, UPDATE_MEMBER_HOUSEHOLD,
// REMOVE_MEMBER_HOUSEHOLD, ASSIGN_ROLE_HOUSEHOLD
//   = "read|create|update|remove:member@household", "assign:role@household"

// roles.ts
export const HouseholdRoleSchema;            // { id: uuid, name: non-empty, permissions: string[] }
export type HouseholdRole;
export type StarterRoleName = "parent" | "kid";
export const STARTER_ROLES: Record<StarterRoleName, readonly Permission[]>;
export function effectivePermissions(roles: readonly { permissions: readonly string[] }[]): string[]; // union, no repeats

// managing.ts
export type ManageAction = "rename" | "set-username" | "assign-roles" | "reset-password" | "remove" | "restore" | "set-up-sign-in";
export type ManageResult = { ok: true } | { ok: false; reason: "self" | "target-holds-more" | "grant-not-held" };
export function canAssign(callerPermissions: readonly string[], added: readonly { permissions: readonly string[] }[]): boolean;
export function checkManage(input: {
  callerId: string; callerPermissions: readonly string[];
  targetId: string; targetPermissions: readonly string[];
  action: ManageAction;
  addedRoles?: readonly { permissions: readonly string[] }[];
}): ManageResult;

// api/errors.ts
export const API_ERROR_CODES = ["VALIDATION_ERROR","UNAUTHENTICATED","FORBIDDEN","NOT_FOUND","CONFLICT","INTERNAL_ERROR"] as const;
export type ApiErrorCode;
export const ApiErrorBodySchema;             // { error: { code, message, details?: unknown } }

// api/team.ts (each with its inferred type)
UsernameSchema             // trim, lowercase, /^[a-z0-9][a-z0-9._-]{1,31}$/
DisplayNameSchema          // trim, 1 to 60 characters
MeSchema                   // { memberId, householdId, displayName, roleNames: string[], permissions: string[] }
TeamMemberSchema           // { id, displayName, roles: HouseholdRole[], account: { username: string | null } | null, removedAt: ISO string | null }
CreateMemberRequestSchema  // { displayName, username, email?, roleIds: uuid[] (min 1, no repeats) }
SetUpSignInRequestSchema   // { username, email? }
RenameMemberRequestSchema  // { displayName }
SetUsernameRequestSchema   // { username }
AssignRolesRequestSchema   // { roleIds } (as above)
CredentialsResponseSchema  // { member: TeamMember, username, password }
```

- [ ] **Step 1: Write the failing tests**

```ts
// managing.test.ts: PARENT = STARTER_ROLES.parent, KID = STARTER_ROLES.kid
it("lets a parent manage a kid and the other parent", …)          // every action → { ok: true }
it("blocks remove, assign-roles and reset-password on yourself")  // → reason "self"
it("allows rename and set-username on yourself")                  // → { ok: true }
it("blocks managing someone who holds a permission you lack")     // caller ["update:member@household"], target PARENT → "target-holds-more"
it("blocks adding a role with a permission you lack")             // caller KID + "assign:role@household", target KID, addedRoles [{permissions: PARENT}] → "grant-not-held"
it("counts a higher scope as holding a lower one")                // canAssign(["read:x@household"], [{permissions: ["read:x@self"]}]) → true

// roles.test.ts
it("unions permissions across roles without repeats")
  // effectivePermissions([{permissions:["a:b","c:d"]},{permissions:["c:d"]}]) → ["a:b","c:d"]
it("gives the parent starter role the whole catalog and the kid only create:message@self")

// team.test.ts
it("trims and lowercases usernames")          // " Kid-1 " → "kid-1"
it("refuses a username with @ or inner spaces")  // "a@b.co", "kid 1" fail
it("refuses no roles and repeated roles")
```

Extend the existing exact-catalog test with the five new entries.

- [ ] **Step 2:** `npm test -w @maple/schema`. Expected: FAIL (missing exports).
- [ ] **Step 3: Implement** the interfaces above. `checkManage` checks in the order self, target-holds-more, grant-not-held. "Holds" always means `hasPermission`. Descriptions, in catalog order: "See the household's people, their usernames and roles.", "Add a person, or set up sign-in for one who has none.", "Change a person's name or username, or reset their password.", "Remove or restore a person.", "Change which roles a person holds."
- [ ] **Step 4:** `npm test -w @maple/schema && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(schema): member permissions, composable role shapes and managing rules`

### Task 2: Roles in the database

**Files:**
- Modify: `packages/prisma/prisma/schema.prisma`, `src/{principals,index,seed}.ts`, `src/principals.int.test.ts`; `packages/identity/scripts/{accounts,aws-deps,add-member}.ts` and `accounts.test.ts`; `packages/identity/src/aws/pre-token-generation.ts`
- Create: `packages/prisma/prisma/migrations/20261211130000_composable_roles/migration.sql`; `packages/prisma/src/{members,transactions}.ts`, `members.int.test.ts`, `composable-roles-migration.int.test.ts`

**Interfaces:**
- Consumes: `STARTER_ROLES`, `HouseholdRole`, `effectivePermissions`.
- Produces:

```ts
// transactions.ts (moved out of principals.ts)
export function serializable<T>(prisma: PrismaClient, run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
// members.ts
export type MemberWithRoles = { id: string; householdId: string; displayName: string; removedAt: Date | null; roles: HouseholdRole[]; permissions: string[] };
export function createMember(db: PrismaClient | Prisma.TransactionClient, data: { householdId: string; displayName: string; roleIds: string[] }): Promise<{ id: string }>;
export function findMember(db: PrismaClient | Prisma.TransactionClient, id: string): Promise<MemberWithRoles | null>;   // includes removed members
export function listMembers(prisma: PrismaClient, householdId: string): Promise<MemberWithRoles[]>;                    // by displayName
export function listRoles(prisma: PrismaClient, householdId: string): Promise<HouseholdRole[]>;                        // by name
export function ensureStarterRoles(prisma: PrismaClient, householdId: string): Promise<void>;                          // creates missing, changes none
```

- [ ] **Step 1: Write the failing tests** (pattern: `principals.int.test.ts`; each file makes its own household and cleans up)

```ts
// composable-roles-migration.int.test.ts: with `pg`, create a scratch schema, set search_path to it, run every earlier
// migration.sql in folder order, insert a household with one 'parent' and one 'kid' Member (Principals first), run the new file.
it("gives each existing member the role matching their old one")        // parent → role "parent"; kid → "kid"
it("gives the migrated roles exactly the starter permissions")          // sorted equality with STARTER_ROLES
it("leaves Member.role readable for the previous release")              // SELECT role::text still 'parent' / 'kid'
// members.int.test.ts
it("a member with two roles holds the union of their permissions")
it("createMember refuses a role from another household")                // rejects, writes no Principal
it("ensureStarterRoles keeps an edited role as it is")
```

- [ ] **Step 2:** `npm test -w @maple/prisma`. Expected: FAIL.
- [ ] **Step 3: Edit the Prisma schema.** Enum `Role` becomes `LegacyRole`. Add `model Role` and `model MemberRole` (`@@id([memberId, roleId])`), `Member.removedAt DateTime?`, and make `Member.role` `LegacyRole?` with a comment: legacy, unread and unwritten by new code, drop in the next release.
- [ ] **Step 4: Write the migration by hand**, in this order: `ALTER TYPE "Role" RENAME TO "LegacyRole"` (a table's row type would clash with the enum's name); create the tables and foreign keys; make `Member.role` nullable and add `removedAt`; insert both roles per household with literal permission arrays; insert `MemberRole` rows by joining on `"Member"."role"::text = "Role"."name"`. Use unqualified names. Head comment: why each step is compatible with the previous release.
- [ ] **Step 5: Implement** the interfaces. `createMember` opens its own transaction only when given a `PrismaClient`. `upsertMember` (fixtures) assigns the starter role named by the fixture's `role`, only if the member has no roles. The seed calls `ensureStarterRoles` first.
- [ ] **Step 6: Update callers.** `AccountDeps.findOrCreateMember` takes `roleName: string`; an unknown name throws `There is no role named <name> in this household`. `--new-household` calls `ensureStarterRoles`. `add-member --role` takes any role name. In `findMemberBySub`, bridge with `role: RoleSchema.parse(link.member.role)` until Task 6.
- [ ] **Step 7:** `npm run db:migrate && npm run db:seed && npm test && npm run typecheck`, then `cd packages/prisma && npx prisma migrate status`. Expected: PASS; schema up to date, no new migration generated.
- [ ] **Step 8: Commit** `feat(prisma): roles as rows, many per member`

### Task 3: Account operations shared by the scripts and the API

**Files:**
- Create: `packages/identity/src/aws/{accounts,cognito-accounts,database,memory-accounts}.ts`, `accounts.test.ts`
- Modify: `packages/identity/src/aws/{index,pre-token-generation}.ts`, `package.json` (move `@aws-sdk/client-cognito-identity-provider` to dependencies), `scripts/{aws-deps,add-member,set-username}.ts`
- Delete: `packages/identity/scripts/accounts.ts`, `accounts.test.ts` (logic and tests move)

**Interfaces (produces, from `@maple/identity/aws`):**

```ts
export type CognitoUser = { username: string; sub: string; preferredUsername: string | null };
export interface AccountStore {               // Cognito, or the in-memory fake
  findByPreferredUsername(u: string): Promise<CognitoUser | null>;
  findByEmail(e: string): Promise<CognitoUser | null>;
  findBySub(sub: string): Promise<CognitoUser | null>;
  list(): Promise<CognitoUser[]>;             // follows PaginationToken
  createUser(input: { email?: string }): Promise<CognitoUser>;
  setPermanentPassword(username: string, password: string): Promise<void>;
  setAttributes(username: string, attributes: Record<string, string>): Promise<void>;
  disable(username: string): Promise<void>;
  enable(username: string): Promise<void>;
  signOutEverywhere(username: string): Promise<void>;
}
export interface LinkStore {
  findLink(sub: string): Promise<{ memberId: string } | null>;
  findLinkByMember(memberId: string): Promise<{ providerUserId: string } | null>;
  createLink(sub: string, memberId: string): Promise<void>;
}
export type Accounts = { store: AccountStore; links: LinkStore; generatePassword(): string };
export class AccountError extends Error { code: "username-taken" | "email-taken" | "has-account" | "no-account" }

export function assertAccountAvailable(a: Accounts, input: { username: string; email?: string }): Promise<void>; // linked accounts only
export function setUpAccount(a: Accounts, input: { memberId: string; username: string; email?: string }): Promise<{ password: string }>;
export function changeUsername(a: Accounts, memberId: string, username: string): Promise<void>;
export function resetPassword(a: Accounts, memberId: string): Promise<{ username: string; password: string }>;
export function disableAccount(a: Accounts, memberId: string): Promise<void>;   // no account: does nothing
export function enableAccount(a: Accounts, memberId: string): Promise<void>;    // no account: does nothing

export function cognitoAccountStore(options: { userPoolId: string; region?: string }): AccountStore;
export function prismaLinkStore(prisma: PrismaClient): LinkStore;
export function memoryAccountStore(): AccountStore;
export const loadPrisma: () => Promise<PrismaClient>;   // moved out of pre-token-generation.ts
```

- [ ] **Step 1: Move the existing `addMember` and `setUsername` tests** to `src/aws/accounts.test.ts` on `memoryAccountStore()`, and add:

```ts
it("setUpAccount sets the username last")                            // calls: createUser, setPermanentPassword, setAttributes, createLink
it.each(["setPermanentPassword", "setAttributes", "createLink"])(
  "setUpAccount succeeds on retry after %s fails once, with one account")   // input has an email; list() has length 1
it("adopts an unlinked account with the same username and sets a new password")
it("refuses a username or email that belongs to a linked account")   // "username-taken", "email-taken"
it("refuses when username and email match two different accounts")   // "email-taken"
it("changeUsername to your own current username does nothing")
it("resetPassword sets the password, then signs out everywhere")
it("disableAccount disables, then signs out everywhere; twice is fine")
```

- [ ] **Step 2:** `npm test -w @maple/identity`. Expected: FAIL.
- [ ] **Step 3: Implement.** A retry without an email after `setAttributes` fails leaves one orphan account; that is accepted (it can't sign in). Map Cognito's `AliasExistsException` to `username-taken`. `addMember` and `setUsername` stay for the scripts, with `addMember` using `setUpAccount` when it creates an account.
- [ ] **Step 4:** `npm test -w @maple/identity && npm run typecheck && npm run build -w @maple/web`. Expected: PASS, and `grep -rl "client-cognito" apps/web/.output apps/web/dist 2>/dev/null` finds nothing.
- [ ] **Step 5: Commit** `refactor(identity): share account operations between the scripts and the API`

### Task 4: The API app: caller, permissions, errors and read routes

**Files:**
- Create: `apps/functions/{package.json,tsconfig.json,vitest.config.ts,CLAUDE.md}` (pattern: `apps/agents`; name `@maple/functions`; `dev`: `tsx watch src/team/local.ts`)
- Create: `apps/functions/src/shared/{caller,errors}.ts`, `errors.test.ts`; `src/team/{app,members,local}.ts`, `app.int.test.ts`, `local.test.ts`
- Modify: `apps/web/vite.config.ts` (proxy `"/v1": "http://127.0.0.1:3200"`)

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces:

```ts
// shared/errors.ts
export class ApiError extends Error { constructor(code: ApiErrorCode, message: string, details?: unknown) }
export function toErrorResponse(error: unknown): { status: 400|401|403|404|409|500; body: ApiErrorBody };
// shared/caller.ts
export type Caller = MemberWithRoles;
export type AppEnv = { Variables: { caller: Caller } };
export function withCaller(deps: { prisma: PrismaClient; memberIdOf: (c: Context) => string | null }): MiddlewareHandler<AppEnv>;
export function requirePermission(...permissions: Permission[]): MiddlewareHandler<AppEnv>;  // needs all of them
export function signedInOnly(): MiddlewareHandler<AppEnv>;                                    // explicit mark, checks nothing more
// team/members.ts (no Hono)
export type TeamDeps = { prisma: PrismaClient; accounts: Accounts };
export function listTeam(deps: TeamDeps, caller: Caller): Promise<TeamMember[]>;
// team/app.ts
export function createTeamApp(deps: TeamDeps & { memberIdOf: (c: Context) => string | null }): Hono<AppEnv>;
```

- [ ] **Step 1: Write the failing tests** (requests through `app.request(path, init)`; `memberIdOf` reads a test header)

```ts
// errors.test.ts
it("maps ZodError to 400 VALIDATION_ERROR with path and message per issue")
it("maps invalid JSON to 400 VALIDATION_ERROR")
it("maps AccountError to 409 CONFLICT, and no-account to 404")
it("maps Prisma P2002 to 409 CONFLICT")
it("hides unknown errors")        // new Error("secret detail") → 500; body lacks "secret detail"; console.error was called
// app.int.test.ts
it("401 with no member id, an unknown one, a malformed one, and a removed member")
it("GET /v1/me returns the union of permissions from the database")
it("a role change applies on the next request")
it("GET /v1/members: 403 for a kid, 200 for a parent")
it("lists only the caller's household, with account null when there is no sign-in")
it("GET /v1/roles returns parent and kid")
it("an unknown path is 404 in our error shape")
it("every route declares a permission or signedInOnly")
// local.test.ts
it("refuses to listen on a host that is not loopback")   // assertLoopback("0.0.0.0") throws
```

- [ ] **Step 2:** `npm install && npm test -w @maple/functions`. Expected: FAIL.
- [ ] **Step 3: Implement.** For the route test, keep the routes as an exported `TEAM_ROUTES: { method; path; guard: Permission[] | "signed-in"; handler }[]` that `createTeamApp` registers, so the guard comes from the table and cannot be forgotten; the test checks `app.routes` has no others. `withCaller` returns 401 when the id is not a UUID, before querying. `listTeam` joins `store.list()` to members through `IdentityLink`.
- [ ] **Step 4: Write `local.ts`:** loads the root `.env`, `assertLoopback(host)`, port 3200 (`PORT`), `memoryAccountStore()`, `memberIdOf` from `x-maple-dev-member`.
- [ ] **Step 5:** `npm test -w @maple/functions && npm run typecheck && npm run lint`. Expected: PASS. Then run `npm run dev -w @maple/functions` and `curl -s -H 'x-maple-dev-member: 01a252f3-3401-7a88-be25-3af006cb5f4e' localhost:3200/v1/me`. Expected: Parent A with 8 permissions.
- [ ] **Step 6: Commit** `feat(functions): team API with caller, permission guard and read routes`

### Task 5: The API's write routes

**Files:** Modify `apps/functions/src/team/{app,members}.ts`; create `src/team/members.int.test.ts`

**Interfaces:**
- Consumes: `serializable`, `createMember`, `findMember`, `checkManage`, `canAssign`, Task 3's account functions.
- Produces (all take `(deps: TeamDeps, caller: Caller, …)`): `addMember(input: CreateMemberRequest): Promise<CredentialsResponse>`, `setUpSignIn(id, input): Promise<CredentialsResponse>`, `renameMember(id, displayName): Promise<TeamMember>`, `setMemberUsername(id, username): Promise<TeamMember>`, `assignRoles(id, roleIds): Promise<TeamMember>`, `resetMemberPassword(id): Promise<CredentialsResponse>`, `removeMember(id): Promise<TeamMember>`, `restoreMember(id): Promise<TeamMember>`. Routes, methods and permissions: the spec's table, exactly.

- [ ] **Step 1: Write the failing tests**

```ts
it("adds a person with roles and returns the password once, with Cache-Control: no-store")  // a later GET /v1/members has no password
it("keeps the person without a sign-in when Cognito fails, and POST /account finishes it")  // first call 500; account null; then 201
it("refuses a taken username before creating the person")                                  // 409; no new Member row
it("409 naming Restore when the name belongs to a removed person")                          // message contains "Restore"
it("refuses to add or assign a role the caller doesn't fully hold")                         // 403
it.each(["DELETE", "PUT roles", "POST password"])("refuses %s on yourself")                 // 403
it("refuses every action on someone who holds more")                                        // custom role with update:member only, target a parent → 403
it("404 for a person in another household, for an unknown id and for a malformed id")       // every :id route
it("a removed person gets 401 on their next request, even if disabling Cognito fails")      // removedAt set; DELETE again → 200 and disabled
it("restore enables the account and lets them back in")
it("409 for rename, username, roles, password or account on a removed person")
it("two parents removing each other at once: exactly one succeeds")                         // Promise.all; one 200, one 401 or 403; one parent left
it("never logs a password")                                                                 // spy on console methods across add and reset
```

- [ ] **Step 2:** `npm test -w @maple/functions`. Expected: FAIL.
- [ ] **Step 3: Implement.** Database writes run in `serializable`, re-reading caller and target with `findMember(tx, …)` and re-checking both the route's permission and `checkManage` inside it. Cognito calls never run inside the transaction. Account-only operations re-read and check first, then call Cognito. Order for add, remove and restore: the spec's "Two stores can half-fail". Messages: self → "You can't do this to yourself."; target-holds-more → "This person has permissions you don't have."; grant-not-held → "You can't give a role with permissions you don't have." Creates return 201, the rest 200.
- [ ] **Step 4:** `npm test -w @maple/functions && npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(functions): add, change, remove and restore people`

### Task 6: The session comes from the API

**Files:**
- Modify: `packages/identity/src/{provider,dev-provider,cognito-provider,index}.ts` and tests; `src/aws/{claims,pre-token-generation}.ts` and tests; `packages/schema/src/identity/{member,roles,fixtures}.ts` and tests; `packages/prisma/src/principals.ts`
- Create: `packages/identity/src/api-client.ts`, `api-client.test.ts`; `apps/web/app/lib/api.ts`; `apps/web/app/domains/identity/ui/ApiUnavailable.tsx`
- Modify: `apps/web/app/domains/identity/{hooks/SessionProvider.tsx,hooks/sessionContext.ts,ui/SignInPicker.tsx,CLAUDE.md}`, `apps/web/app/routes/__root.tsx`, `apps/web/.env.example` (`VITE_API_URL`, empty by default)

**Interfaces (produces):**

```ts
// @maple/identity
export type SignedInIdentity = { memberId: string; householdId: string; displayName: string };
export interface SignInChoice { memberId: string; displayName: string; detail?: string }
export interface IdentityProvider {
  getIdentity(): Promise<SignedInIdentity | null>;
  signIn(options?: { memberId?: string }): Promise<SignedInIdentity>;
  signOut(): Promise<void>;
  listSignInChoices(): Promise<SignInChoice[]>;
  authHeaders(): Promise<Record<string, string>>;   // {} when signed out
}
export class ApiRequestError extends Error { status: number; code: ApiErrorCode; details?: unknown }
export class ApiUnreachableError extends Error {}    // network failure, or a response without our error shape
export type ApiClient = { request<T>(method: string, path: string, options: { schema: { parse(data: unknown): T }; body?: unknown }): Promise<T> };
export function createApiClient(options: { baseUrl: string; authHeaders(): Promise<Record<string, string>>; onUnauthenticated?: () => void; fetch?: typeof fetch }): ApiClient;
// @maple/schema: Session = Me without roleNames: { memberId, householdId, displayName, permissions }
// PLACEHOLDER_MEMBERS: readonly (Member & { starterRole: StarterRoleName })[]
// apps/web ~/lib/api: getApiClient(): ApiClient
```

- [ ] **Step 1: Write the failing tests**

```ts
// api-client.test.ts
it("sends the auth headers and parses the response with the schema")
it("throws ApiRequestError with the server's code and message")
it("calls onUnauthenticated once on a 401")
it("throws ApiUnreachableError on a network failure and on a 500 that isn't our shape")
// cognito-provider.test.ts
it("authHeaders returns the ID token as a bearer token")
it("ten authHeaders calls with an expired token refresh once")
it("authHeaders refreshes a token that expired after page load")
it("reads the identity without a role claim")
// dev-provider.test.ts
it("authHeaders carries x-maple-dev-member for the picked member")
// pre-token-generation.test.ts
it("refuses a removed member")                  // rejects /removed/
it("adds exactly memberId, householdId and displayName")
```

- [ ] **Step 2:** `npm test -w @maple/identity`. Expected: FAIL.
- [ ] **Step 3: Implement the packages.** Delete `ROLES`, `Role`, `RoleSchema`, `ROLE_PERMISSIONS`, `permissionsForRole`, `Member.role`, `CLAIMS.role` and Task 2's bridge. `TriggerDeps.findMemberBySub` returns `(Member & { removedAt: Date | null }) | null`. The dev picker's `detail` is the starter role name. Keep a refresh in flight in one shared promise, cleared when it settles.
- [ ] **Step 4: Implement the web side.** `SessionProvider`: identity, then `GET /v1/me`, then children. Call `queryClient.clear()` on sign-in, switch and sign-out, before the new session renders. A 401 signs out. `ApiUnreachableError` shows `ApiUnavailable`: "Maple can't reach its server." with a Retry button, plus, in development only, "Is `npm run dev -w @maple/functions` running, and `npm run db:up`?".
- [ ] **Step 5:** `npm test && npm run typecheck && npm run lint && npm run build`; `git grep -nE "permissionsForRole|ROLE_PERMISSIONS|maple:role"` finds only docs. Expected: PASS.
- [ ] **Step 6: Browser check** (`npm run dev -w @maple/functions`, `npm run dev -w @maple/web`): Parent A sees Automations; switching to Kid 1 hides it; with the API stopped, a reload shows the message and Retry recovers once it is back.
- [ ] **Step 7: Commit** `feat(identity): permissions come from the API, not the token`

### Task 7: The `MapleApi` stack

**Files:**
- Create: `apps/functions/src/team/lambda.ts`, `lambda.test.ts`; `packages/infra/lib/api-stack.ts`, `test/api-stack.test.ts`
- Modify: `packages/infra/lib/{app,identity-stack}.ts`, `packages/infra/package.json` (devDependency `@maple/functions`), `.github/workflows/deploy.yml` (add `MapleApi` to the deploy command and the header comment)

**Interfaces:** `lambda.ts` exports `handler` and `memberIdFromClaims(event: unknown): string | null`. `IdentityStack` exposes `readonly userPool: cognito.UserPool` and `readonly webClient: cognito.UserPoolClient`. `ApiStackProps = StackProps & { userPool; webClient; webUrls: string[] }`.

- [ ] **Step 1: Write the failing tests**

```ts
// lambda.test.ts
it("reads maple:memberId from requestContext.authorizer.jwt.claims")
it("returns null for an access token's claims, or no authorizer")
it("the Lambda bundle has no dev sign-in")     // esbuild-bundle lambda.ts; output lacks "x-maple-dev-member"
// api-stack.test.ts
it("puts the JWT authorizer on every route")   // each AWS::ApiGatewayV2::Route: AuthorizationType "JWT"; five methods on /v1/{proxy+}
it("accepts only this pool's web client")      // authorizer Issuer and Audience
it("allows Cognito access on this pool only")  // exactly the spec's seven actions; resource is the pool ARN, not "*"
it("allows CORS only from the web origins")    // "http://localhost:3000", no trailing slash
it("throttles the stage")                      // rate 10, burst 20
it("outputs ApiUrl")
```

- [ ] **Step 2:** `npm test -w @maple/infra -w @maple/functions`. Expected: FAIL.
- [ ] **Step 3: Implement.** `HttpApi` with the default stage; 512 MB, 15 s timeout, one-week logs, `USER_POOL_ID` and `DATABASE_URL_PARAMETER` in the environment, `readDatabaseUrlStatements`. Build the app once per container with `loadPrisma`, and let a failed load retry on the next request.
- [ ] **Step 4:** `npm test -w @maple/infra -w @maple/functions && npm run synth -w @maple/infra -- --quiet`. Expected: PASS; synth creates nothing in AWS.
- [ ] **Step 5: Commit** `feat(infra): MapleApi, the team API behind a Cognito authorizer`

### Task 8: Docs and pull request 1

**Files:** the docs in the spec's section 9 except `packages/team`; `.changeset/composable-roles-and-team-api.md` (minor for every workspace changed)

- [ ] **Step 1: Update** `docs/strategy/decisions.md` (append), ADR 0003 (dated pointer only), `.claude/rules/start-here.md` (table, roles rule, layout), and the `CLAUDE.md` files of schema `identity/`, prisma, identity, infra, web and functions. State in prisma's: giving an existing role a permission takes a migration plus `STARTER_ROLES`; drop `Member.role` and `LegacyRole` next release.
- [ ] **Step 2:** `npm run lint && npm run typecheck && npm test && npm run build`. Expected: PASS.
- [ ] **Step 3: Commit, then ask Jordan before pushing and opening the PR.** The PR's deploy note must say: the release tag creates the `MapleApi` stack, and existing sign-ins keep working.

---

# Pull request 2: hooks and the Team screen

### Task 9: `@maple/team`

**Files:** Create `packages/team/{package.json,tsconfig.json,tsconfig.build.json,vitest.config.ts,CLAUDE.md}`, `src/{index.ts,TeamProvider.tsx,queries.ts,mutations.ts}`, `src/hooks.test.tsx`; modify `eslint.config.js` (apply the React hooks rules to `packages/team`)

**Interfaces:**
- Consumes: `ApiClient` from `@maple/identity`; the API shapes from `@maple/schema`.
- Produces: `TeamProvider({ client, children })`; `useMembers()`, `useRoles()` (`UseQueryResult`); mutations with these variables: `useAddMember` `CreateMemberRequest`, `useSetUpSignIn` `{ id, username, email? }`, `useRenameMember` `{ id, displayName }`, `useSetUsername` `{ id, username }`, `useAssignRoles` `{ id, roleIds }`, `useResetPassword` `{ id }`, `useRemoveMember` `{ id }`, `useRestoreMember` `{ id }`. Peer dependencies: `react`, `@tanstack/react-query`. Dev: `@testing-library/react`, `jsdom`.

- [ ] **Step 1: Write the failing tests** (fake `ApiClient`)

```ts
it("useMembers requests GET /v1/members")
it.each(MUTATIONS)("%s sends the right method, path and body, then refetches members")
it("refetches members even when adding fails")        // a half-finished add still lists the person
it("keeps no password in the query or mutation cache after reset()")   // gcTime 0
it("throws a clear error outside TeamProvider")
```

- [ ] **Step 2:** `npm install && npm test -w @maple/team`. Expected: FAIL.
- [ ] **Step 3: Implement.** Query keys `["team","members"]` and `["team","roles"]`. Invalidate in `onSettled`.
- [ ] **Step 4:** `npm test -w @maple/team && npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(team): React hooks for managing people`

### Task 10: The Team screen

**Files:**
- Create: `apps/web/app/domains/team/{index.ts,CLAUDE.md}`, `hooks/memberActions.ts`, `hooks/memberActions.test.ts`, `ui/{TeamPage,MemberRow,MemberMenu,RemovedMembers,AddPersonDialog,SignInDialog,RenameDialog,UsernameDialog,RolesDialog,RemoveDialog,CredentialsDialog,RoleCheckboxes}.tsx`; `apps/web/app/routes/_layout.team.tsx`
- Modify: `apps/web/app/domains/menu/ui/Sidebar.tsx`, `apps/web/app/routes/_layout.tsx` (`TeamProvider` with `getApiClient()`), `apps/web/app/domains/CLAUDE.md`, `apps/web/package.json`

**Interfaces:** `memberActions(session: Session, member: TeamMember): ManageAction[]` combines `can`-style permission checks with `checkManage`, and returns the actions in menu order.

- [ ] **Step 1: Write the failing tests**

```ts
it("offers a parent every action on a kid with a sign-in")   // rename, set-username, assign-roles, reset-password, remove
it("offers only rename and set-username on yourself")
it("offers only set-up-sign-in, rename, assign-roles and remove when there is no sign-in")
it("offers only restore for a removed person")
it("offers nothing on someone who holds more than you")
```

- [ ] **Step 2:** `npm test -w @maple/web`. Expected: FAIL.
- [ ] **Step 3: Implement `memberActions`.** Run the test. Expected: PASS.
- [ ] **Step 4: Build the screen** to the spec's section 8 sketch, gated with `RequirePermission` on `read:member@household`. Invoke the `chakra-ui-builder` skill first. `RoleCheckboxes` disables roles `canAssign` refuses. Submit buttons are disabled while pending. Server messages show inline in the dialog, and field errors from `details` beside their field. Fixed copy:
  - Credentials: "Write this down or copy it now. It won't be shown again."
  - Remove: "{name} won't be able to sign in. Their history is kept, and automations they made keep running. You can restore them later."
  - Reset password, before confirming: "{name} will need the new password next time they sign in. A device that's already signed in can keep working for up to an hour."
- [ ] **Step 5:** `npm test && npm run typecheck && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): the Team screen`

### Task 11: Check it in the browser, docs and pull request 2

- [ ] **Step 1: With the dev picker, as Parent A:** add a person, copy the password, reload (no password anywhere), rename, change username, give a second role, reset, remove, restore. Set up sign-in for Kid 1. Try a taken username and a removed person's name. Check the "(you)" row's menu and a phone-width window.
- [ ] **Step 2: As Kid 1:** no Team link; `/team` shows "You don't have access to this page."; `curl` to `/v1/members` with Kid 1's id gives 403.
- [ ] **Step 3: Give Kid 1 the parent role as Parent A,** switch to Kid 1, and see Team appear. Undo it.
- [ ] **Step 4:** Update `.claude/rules/start-here.md` and the web `CLAUDE.md`; add `.changeset/team-screen.md`; run the full check suite again. Commit.
- [ ] **Step 5: Ask Jordan before pushing and opening the PR.**
- [ ] **Step 6: After the release deploys, and only with Jordan's go-ahead,** run the spec's Cognito checks with a throwaway account: CORS preflight from `http://localhost:3000`, first request after Neon has slept, sign-in with a generated password, and a removed person refused while their token is still valid. Then ask Jordan whether to keep the account.
