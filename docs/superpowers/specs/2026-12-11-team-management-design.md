# Team management: people, composable roles, and the first HTTP API

- **Date:** 2026-12-11
- **Status:** approved by Jordan, 2026-12-11
- **Touches:** `packages/schema`, `packages/prisma`, `packages/identity`, `packages/infra`, new `apps/functions`, new `packages/team`, `apps/web`
- **Related:** ADR 0003, `2026-12-09-cognito-identity-design.md`, `2026-12-11-agents-design.md`

## Intent

Agents and people are stored records now, but there is no way to manage them in the app. Jordan asked for a "manage team" package of React hooks (`@maple/team`) and the UI that uses it, then cut the scope to **managing people first**. Agents come later.

Two things have to exist first: an HTTP API (there is none; adding a person is a command-line script), and roles that can be composed (a role is a fixed enum today, and what it allows is hard-coded).

## Goals

- A parent can manage the household's people from the app: see, add, rename, change username, assign roles, reset a password, remove, restore.
- **Roles are data.** A role is a named set of permissions in Postgres. A person can hold several; their permissions are the union.
- The first HTTP API, on AWS Lambda, with a permission check on every route.
- `@maple/team`: React hooks over that API, with no UI in the package.

## Non-goals (this pass)

- Managing agents; anything in `apps/agents` (Jordan: it was a spike).
- Creating or editing roles in the UI. `parent` and `kid` are seeded; the screen only assigns them.
- A separate "this person is a kid" fact. No permission uses `@kids` yet. When one does it needs its own field, because a role only holds grants.
- Self-service for people who can't manage others (a kid changing their own name or password). Invitations by email.
- Stopping a removed person's automations (see Remove, below).
- Showing other members' names in chat under Cognito (today "Someone"). The new API makes it possible; it is a follow-up.
- Hosting the web app.

## Anti-goals

- **Granting access by role name, anywhere.** Code checks a permission with `hasPermission`, never a role (Jordan: "We should NEVER use a role to grant access, always the permission").
- Role contents in code that runs at request time. `parent` and `kid` come from the database.
- A dev sign-in bypass that could reach AWS.
- A password in a log, a cache or a URL.

## Constraints

- Repo rules: permissions are `verb:resource@scope`, in the catalog with a description; ids are UUID v7s from Postgres; nothing keys on a provider's user id outside `IdentityLink`; Prior Art is reimplemented, never copied; no real names.
- All Regional resources in `us-east-2`. Creating AWS resources needs Jordan's go-ahead. **Pushing a `v*` tag deploys**, so the release that carries this creates the new stack.
- The deploy workflow migrates the database before it deploys code, so the migration must work with the previous release.

## Approaches considered

| Approach | Trade-off |
| --- | --- |
| A. One Lambda per route, as in Prior Art | Tightest AWS access per function, but about a dozen functions, each with its own cold start. With five people, most clicks would hit a cold one. |
| **B. One Lambda for the team API, a small Hono app (chosen)** | Stays warm across the screen, and the same app runs locally as a normal server. All its routes share one set of AWS access. |
| C. Lambda Web Functions (a Node server, no API Gateway) | Simple to run, but we would verify tokens ourselves. |

**Jordan chose B, with Hono.** Express was the alternative; on Lambda it needs a third-party adapter. Later areas (automations) get their own Lambda, so Cognito admin access stays with this one.

## Design

### 1. Roles (`packages/prisma`, `packages/schema`)

- **`Role`**: `id`, `householdId`, `name`, `permissions String[]`, `createdAt`; unique on (`householdId`, `name`).
- **`MemberRole`**: (`memberId`, `roleId`) primary key, both foreign keys.
- **`Member`** gains `removedAt DateTime?`. `Member.role` becomes nullable and legacy: new code neither reads nor writes it, and the next release drops it.
- **Migration `composable_roles`:**
  - Postgres gives every table a type of the same name, so a `Role` table clashes with today's `Role` enum. Rename the enum to `LegacyRole` first. The deployed release only reads that column, so it keeps working.
  - For each household, insert `parent` and `kid` with the starter permissions below, and give each member the role matching their old value.
- **`STARTER_ROLES`** in `@maple/schema` replaces `ROLE_PERMISSIONS`. It is only a template for the seed and for `add-member --new-household`; nothing reads it at request time. `permissionsForRole` is deleted.
- The local seed creates roles only when missing. **Giving an existing role a new permission is a migration**, plus the same change to `STARTER_ROLES`.

New catalog entries, all held by `parent` and none by `kid`:

| Permission | Allows |
| --- | --- |
| `read:member@household` | See the household's people, their usernames and roles |
| `create:member@household` | Add a person, or set up sign-in for one who has none |
| `update:member@household` | Change a name or username, or reset a password |
| `remove:member@household` | Remove or restore a person |
| `assign:role@household` | Change which roles a person holds |

### 2. Rules for managing people

Pure functions in `@maple/schema`, unit-tested, applied by the API inside the write's transaction.

1. **You can't hand out what you don't hold.** Every permission in a role you add to someone (or give a new person) must satisfy `canGrant`. This is the agents' granting rule, applied to people.
2. **You can't manage someone who holds more than you.** Every permission the target holds must be one you hold. Without this, anyone who can reset passwords could take over a more powerful account.
3. **You can't remove yourself, change your own roles or reset your own password.** You can change your own name and username. A self-reset would sign out the browser showing the new password; the other parent or the AWS command line does it. With rule 2, this means someone who can manage people always remains, with no separate "last parent" check.
4. **The target must be in your household**, otherwise 404, as if the person did not exist. Prior Art's endpoints skipped this check.

Writes to members and roles run in serializable transactions that re-read the caller, with the retry `upsertAgent` uses. Two parents removing each other at the same moment cannot both succeed.

### 3. The API: `apps/functions` (`@maple/functions`)

```
src/shared/    caller, requirePermission, error handling (for later areas too)
src/team/      app.ts (routes), members.ts (logic, no Hono), lambda.ts (AWS entry), local.ts (dev entry)
```

- Hono 5 with `@hono/aws-lambda`; locally `@hono/node-server`. Only routes and middleware import Hono.
- **Who is calling:** API Gateway verifies the token's signature, issuer, audience and expiry before the Lambda runs. The Lambda reads `maple:memberId` from the verified claims and loads the member and their roles from Postgres. No claim (an access token, for example), an unknown member or a removed one is a 401. Permissions are never read from the token, so a change applies on the next request.
- **`requirePermission(permission)`** on every route except `GET /v1/me`. A test lists the app's routes and fails if one has neither a permission nor an explicit "signed-in only" mark.
- **Errors:** one shape in `@maple/schema`, `{ error: { code, message, details? } }`, with codes `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `INTERNAL_ERROR` 500. Logic throws typed errors and one `onError` maps them. Unknown errors are logged and returned as a plain 500. A Prisma unique violation is a 409.
- Configuration is checked once at start-up, not per request.

| Route | Permission | Does |
| --- | --- | --- |
| `GET /v1/me` | signed in | Member id, household id, display name, role names (for display), permissions |
| `GET /v1/members` | `read:member` | Everyone, including removed people, with roles and username |
| `GET /v1/roles` | `read:member` | The household's roles and their permissions |
| `POST /v1/members` | `create:member` and `assign:role` | Create the person and their sign-in; returns the password once |
| `POST /v1/members/:id/account` | `create:member` | Set up sign-in for someone who has none; returns the password once |
| `PATCH /v1/members/:id` | `update:member` | Change the display name |
| `PUT /v1/members/:id/username` | `update:member` | Change the username |
| `PUT /v1/members/:id/roles` | `assign:role` | Replace the roles (at least one) |
| `POST /v1/members/:id/password` | `update:member` | New password, returned once; existing sessions can't renew (see below) |
| `DELETE /v1/members/:id` | `remove:member` | Remove |
| `POST /v1/members/:id/restore` | `remove:member` | Undo a removal |

All permissions are `@household`. Paths start with `/v1`, per `api-versioning.md`.

**Passwords** are generated by the server as `add-member` does today (no email needed, since the kids have none), returned once with `Cache-Control: no-store`, and never logged.

**Two stores can half-fail** (Postgres and Cognito), so each operation has a safe order:

- **Add:** check the username and email are free, create the member and roles, create the Cognito account, then the link. If Cognito fails, the person is listed as "No sign-in yet", the error says they were added, and `POST …/account` finishes the job. If an unlinked account already has that username **or email**, it is adopted with a new password, enabled, and its old sessions ended: the username is set last, so a failure in between leaves an account only the email finds. An account with neither is harmless, because an unlinked account can't sign in.
- **Remove:** set `removedAt` first, which blocks the API and new tokens at once, then disable the Cognito user and sign them out everywhere. Repeating the call finishes a half-done removal. The row stays, because automations and agents point at it. **Their automations keep running and they still count as an agent's owner**; the Remove dialog says so.
- **Restore:** enable the Cognito user, then clear `removedAt`.

**A password reset is not an instant cut-off.** API Gateway doesn't check for revoked tokens, so a session that is already open can use the API until its token expires, up to an hour. Removing the person does cut them off at once.

The account logic in `packages/identity/scripts/accounts.ts` and `aws-deps.ts` moves to `packages/identity/src/aws/` so the scripts and the API share it. `add-member --role` takes a role name.

### 4. Sign-in and the session

- The pre token generation trigger keeps adding the member id, household id and display name, stops adding the role, and **refuses a removed member**.
- `IdentityProvider` now answers only who is signed in and how to authenticate a request: an ID token as `Authorization: Bearer` for Cognito, the picked member's id in `x-maple-dev-member` for the dev picker.
- `SessionProvider` then loads `GET /v1/me` for permissions. `useSession().can()` is unchanged for callers. `Session` loses `role`.
- A 401 from the API signs the person out. If the API can't be reached, the app says so and offers a retry.
- **Cost:** the web app now needs the local API and Postgres running, even with the dev picker.

### 5. Running locally

`npm run dev -w @maple/functions` serves the same app on `127.0.0.1:3200`; Vite proxies `/v1` there. Only `local.ts` accepts `x-maple-dev-member`. It refuses a non-loopback host, and the Lambda bundle starts from `lambda.ts`, which never imports it (a test checks the bundle). Accounts are an in-memory fake, so nothing touches AWS and usernames reset on restart. To use real sign-in, set `VITE_API_URL` to the deployed API.

### 6. Infrastructure: a `MapleApi` stack

- An API Gateway **HTTP API** with a Cognito **JWT authorizer** (issuer: the user pool; audience: the web client) on `/v1/{proxy+}` for GET, POST, PUT, PATCH and DELETE. CORS allows the `webUrls` origins. A low stage throttle.
- One `NodejsFunction` with the shared defaults and a one-week log group. It may read the database URL parameter and call, on this user pool only: `ListUsers`, `AdminCreateUser`, `AdminSetUserPassword`, `AdminUpdateUserAttributes`, `AdminDisableUser`, `AdminEnableUser`, `AdminUserGlobalSignOut`.
- Output `ApiUrl`. `deploy.yml` adds `MapleApi` to the stacks it deploys.

### 7. `@maple/team` (`packages/team`)

- Hooks on TanStack Query: `useMembers`, `useRoles`, `useAddMember`, `useSetUpSignIn`, `useRenameMember`, `useSetUsername`, `useAssignRoles`, `useResetPassword`, `useRemoveMember`, `useRestoreMember`.
- The app passes in an API client through `TeamProvider`; the package never imports from `apps/web`. The client (base URL, auth header, typed errors) lives in `@maple/identity`, since the session uses it too.
- Responses are parsed with the `@maple/schema` shapes. Mutations refresh the member list. Passwords are only in the mutation's result, which is dropped when the dialog closes.
- React and TanStack Query are peer dependencies.

### 8. The screen (`apps/web`, new `team` domain, route `/team`)

```
Team                                              [ Add person ]

Parent A  (you)    parent-a      [parent]                    ...
Parent B           parent-b      [parent]                    ...
Kid 1              kid-1         [kid]                       ...
Kid 2              No sign-in yet  [kid]        [ Set up sign-in ]

> Removed (1)
```

- The row menu: Rename, Change username, Change roles, Reset password, Remove. Items you lack the permission for, or that the rules forbid, are not shown.
- **Add person:** name, username, optional email, roles.
- After adding or resetting, a dialog shows the username and password with Copy, and says it won't be shown again.
- Remove asks for confirmation and says their history is kept and their automations keep running. Removed people sit in a collapsed section with Restore.
- The sidebar shows Team to anyone with `read:member@household`.

### 9. Docs

A decision entry (composable roles in the database, access by permission only, Hono on one Lambda per area); a pointer note in ADR 0003; `CLAUDE.md` for the two new workspaces and the changed ones; the start-here rule's table and repo layout.

## Delivery

Two pull requests, each leaving `main` working:

1. Roles, rules, API, session change, infrastructure.
2. `@maple/team` and the Team screen.

## Verification

- Unit tests: the rules, the starter roles against the catalog, error mapping, permission on every route, the trigger refusing removed members.
- Integration tests on local Postgres: household isolation, each rule, the two-parents race, the migration on existing rows.
- Account logic with the existing fakes, including a failure after each Cognito call.
- CDK template tests: the authorizer is on every route; Cognito access covers only this pool.
- In the browser with the dev picker: add, rename, change roles, reset, remove and restore as Parent A; Kid 1 sees no Team link, and gets a 403 from the API directly.
- With Jordan's go-ahead, after deploying: the same against Cognito with a throwaway account, including that a removed person is locked out while their token is still valid.

## Left to the builder

- File names inside the stated folders, test structure, Chakra components and wording.
- Exact timeouts, memory and throttle numbers.
- How the local fake stores accounts.
