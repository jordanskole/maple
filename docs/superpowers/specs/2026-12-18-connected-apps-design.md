# Connected apps design

- **Date:** 2026-12-18
- **Status:** approved by Jordan (2026-12-18)
- **Builds on:** `2026-12-09-cognito-identity-design.md`, `2026-12-11-team-management-design.md`, ADR 0003
- **Follow-up, in its own repo:** hearth connects to maple and publishes its appointments

*My call* marks a choice made while writing this that Jordan has not made.

## Why

Jordan wants hearth to be able to create appointments in maple. Signing hearth in through the web app's own Cognito client would give it everything Jordan can do, with no record of it and no way to switch it off alone. Jordan asked for the usual pattern for connecting one program to another (HubSpot's apps were the example): register an app in maple's web app, let it ask a person for access, and have it act for that person.

## Goals

- A parent registers an app in the web app: a name, redirect URLs and scopes. They get a client ID and a secret, with no deploy.
- The app sends a person to maple. Maple shows what it wants, and the person allows or refuses it.
- The app then calls maple's API as that person, through standard OAuth (authorization code and refresh token), so an ordinary OAuth library works.
- An app can never do more than **both** its scopes and the person's current permissions allow.
- A person can disconnect an app, and a parent can remove one. Either takes effect on the next request.
- An appointment an app saved says so: "Parent A via Hearth".

## Non-goals

- Apps that act as themselves with nobody behind them (client credentials).
- Apps that register themselves (dynamic client registration), a public directory, or apps shared between households.
- Apps that run in a browser or on a phone and can't keep a secret. Every app is given a secret.
- Editing a registered app, or replacing its secret. Remove it and register it again.
- An MCP server, webhooks, or any new calendar route.
- hearth's own changes.

## Anti-goals

- An app reaching anything because a new route forgot to say no.
- Any way to get a working token for an app the person has not allowed.
- Breaking or slowing down the web app's own sign-in. Maple is live, and there is one user pool.

## Approaches

- **A. Cognito issues the tokens, maple manages the apps (chosen by Jordan).** Registering creates a Cognito app client and a row in maple. Maple shows the Allow page, then hands over to Cognito. Cognito keeps the secrets, codes, tokens and refreshes. The cost is a sign-in split between maple's page and Cognito, and Cognito's limits.
- **B. Maple becomes the OAuth server**, with Cognito only signing people in. This gives full control, including apps that register themselves, but maple would hold signing keys, where a mistake exposes the family's data.

Ruled out: an app as its own principal (not the pattern Jordan wants), and an outside identity service (maple is built on AWS).

## Design

### 1. What a person sees

**The Apps screen**, linked in the sidebar for everyone:

```
Apps                                           [Register an app]

Apps you've allowed
  Hearth    See and change the calendar    Used 12 min ago   [Disconnect]

Registered in this household
  Hearth    Registered by Parent A         2 people          [Remove]
```

"Registered in this household" needs `read:app@household`, and the buttons need their own permissions (section 2).

**Registering** asks for a name, one or more redirect URLs and scopes, shown as their catalog descriptions. The result shows the client ID, the secret (once, with a warning that it can't be shown again), the authorize URL and the token URL, each with a copy button.

**The Allow page**, `/connect`:

```
Hearth wants to use maple as you, Parent A

  • See the household's calendar.
  • Add, change and cancel things on the household's calendar.

It will go to: localhost:8976
You can disconnect it at any time in Apps.

                               [Cancel]  [Allow]
```

It always asks, even if the person has allowed the app before. *My call.*

**The appointment dialog** shows "Saved by Parent A via Hearth", or "Saved by Parent A" when no app was involved.

### 2. Scopes and permissions

An app's scopes are permissions from the catalog, so there is one vocabulary. `@maple/schema` gets `APP_SCOPES`, the permissions an app may be given. It starts with `read:calendar@household` and `update:calendar@household`. *My call:* opening another area is one line here plus a look at its routes. Managing people, roles or apps should never be added.

New permissions, given to the `parent` starter role and, by migration, to existing roles named `parent`:

| Permission | Allows |
| --- | --- |
| `read:app@household` | See the apps registered in the household. |
| `create:app@household` | Register an app. |
| `remove:app@household` | Remove an app for everyone. |

- Whoever registers an app must hold every scope they give it (the existing rule that nobody grants what they don't hold).
- *My call:* any member may allow a registered app for themselves, kids included. A parent has already vetted it by registering it, and it only gets what that person holds. The Allow page lists only the scopes the person holds. If they hold none, it says so and offers no Allow button.

**What an app may do on a request** is worked out each time: the scopes in the person's grant that the person holds now, checked with `hasPermission`. A role change applies to their apps at once.

### 3. Data (`@maple/prisma`)

```prisma
// A program a household lets act for its people. Kept after removal: appointments point at it.
model App {
  id           String    @id @default(dbgenerated("uuidv7()")) @db.Uuid
  householdId  String    @db.Uuid
  name         String
  // The Cognito app client's id. The secret is never stored here.
  clientId     String    @unique
  redirectUrls String[]
  scopes       String[]
  createdById  String    @db.Uuid   // a Principal
  createdAt    DateTime  @default(now())
  removedAt    DateTime?
}

// One person has allowed one app. Disconnecting deletes the row.
model AppGrant {
  appId      String    @db.Uuid
  memberId   String    @db.Uuid
  scopes     String[]
  grantedAt  DateTime  @default(now())
  lastUsedAt DateTime?

  @@id([appId, memberId])
}
```

(Relations are left out.) `AppointmentVersion` gains a nullable `appId`. `createdById` stays the person. The migration only adds, so the previous release keeps working.

`lastUsedAt` is written at most once every 15 minutes per grant, so that reading the calendar is not a write each time. *My call.*

### 4. Registering and removing

`packages/identity/src/aws` gets an `AppClientStore` beside `AccountStore`: a Cognito one, and an in-memory one for tests and local use.

**Registering** creates the Cognito client, then the row. If the row fails, it deletes the client. A client left behind is harmless, because the API accepts only clients that have an `App` row. The secret is returned once, with `Cache-Control: no-store`, and never logged.

Each Cognito client has:

- a generated secret, and the authorization code grant only
- the app's exact redirect URLs. Cognito allows `https`, and `http` only for `localhost`, `127.0.0.1` and `[::1]`. Our form applies the same rule and refuses custom schemes.
- one scope, `maple/api`, from a new Cognito resource server in `MapleIdentity`. Without `openid` or `profile`, the app gets no ID token and can't read the person's Cognito profile, such as their email.
- no sign-in flow except refresh. `ExplicitAuthFlows` must be set, because Cognito's default also allows password sign-in.
- 1-hour access tokens, and refresh tokens that last a year and don't rotate. *My call:* rotation can lock out an hourly job that crashes before saving its new token, and these apps also need their secret to refresh. After a year the person connects the app again.
- a managed login branding style. Cognito's sign-in page doesn't work for a client without one.

**Removing** sets `removedAt` and deletes the grants in one transaction, which cuts the app off at once. It then deletes the Cognito client. If that fails, the app is still cut off and the failure is logged. The screen shows the error with a Retry, and `DELETE` accepts an app that is already removed. *My call:* nothing remembers the failure after a reload, because a leftover client can do nothing except count towards Cognito's limit.

**Disconnecting** deletes the person's grant. Cognito gives us no way to revoke one person's tokens for one app without the token itself, so a refresh token may still exist, but it can't be used without a grant. If the person allows the same app again, an old token the app still holds works again. That is acceptable because it is the same app and the same person. For a leaked secret, the answer is Remove.

**Resetting a person's password, or removing them, disconnects their apps.** *My call.* Both already sign the person out everywhere in Cognito, which we expect also ends their apps' refresh tokens (check 6 below). Without this, an app would quietly stop within the hour while the Apps screen still said it was connected, and restoring a removed person would bring their apps back unasked. `resetMemberPassword` and `removeMember` delete the person's grants, and the reset dialog says their apps will need connecting again.

### 5. Connecting

1. The app opens `https://<web>/connect` with the usual parameters: `response_type=code`, `client_id`, `redirect_uri`, `state`, and optionally `code_challenge` and `code_challenge_method`.
2. If nobody is signed in, the person signs in first and comes back to the same page. Sign-in returns only to `/` today, so the web app must keep the request in that tab's `sessionStorage` while they are away.
3. The page asks the API about the app. An unknown or removed app, one from another household, or a `redirect_uri` that doesn't exactly match a registered one gets an error **on the page**. It never redirects to an address that isn't registered.
4. **Cancel** returns to the app with `error=access_denied` and its `state`.
5. **Allow** saves the grant, then sends the browser to Cognito's `/oauth2/authorize` with the same parameters and `scope=maple/api`. Cognito may ask the person to sign in again if its own session has ended.
6. Cognito redirects to the app with a code. The app exchanges it at Cognito's token URL, using its secret.

A grant always covers every scope the app was registered with. *My call:* a `scope` parameter on the request is ignored, because the registration already says what the app needs.

**Another site can't frame the Allow page** and trick someone into pressing Allow. CloudFront's security headers policy sends `X-Frame-Options: SAMEORIGIN` with every page, and a test in `@maple/infra` keeps it there.

**The Allow page can't be skipped.** The pre token generation trigger runs each time Cognito issues tokens. For a client with an `App` row it refuses unless the app isn't removed, the member isn't removed, both are in the same household, and a grant exists. An app that goes straight to Cognito gets nothing. If the person signs in at Cognito as someone else, that person's grant is what counts.

The trigger changes from event version 1 to version 2, which can add claims to access tokens and needs the Essentials plan that the pool already has.

- **An app's access token** gets `maple:memberId`.
- **The web app's ID token** gets the same three claims as today. Its access token gets none.
- **During the deploy**, the function must answer both event versions, each in its own response shape.

### 6. The API

**Checking the token moves from API Gateway into the Lambdas.** The gateway's list of accepted clients is fixed at deploy, so it can't know about an app registered later. `withCaller`, which already runs before every `/v1` route, will check the token with `aws-jwt-verify` against the pool's public keys: signature, issuer and expiry. It then accepts exactly two kinds:

| Token | Caller |
| --- | --- |
| ID token whose audience is the web client | the person, as today |
| Access token whose client has an `App` row that isn't removed, with `maple:memberId` and a grant | the person, through that app |

Everything else is a 401. If the pool's keys can't be fetched, the answer is a 500 and not a 401, because a 401 signs the web app out.

*My call:* this is done in the Lambda rather than in a separate authorizer Lambda. There is one fewer function to start on a cold request, and our own 401s keep the one error shape. The cost is that unsigned requests now reach the Lambda. The stage throttle still limits them. `CLAUDE.md`'s rule that the member id comes only from claims the gateway verified changes to "only from a token `withCaller` verified".

All three API Lambdas use this: team, run log and chat.

**The caller carries the app.** `Caller` gains `app: { id, name, clientId } | null`, and its `permissions` are already narrowed as in section 2. Existing guards then work unchanged. `loadCaller` takes the app as well as the member id, so a reload inside a transaction can't widen an app's permissions.

**Apps are refused by default where no permission is checked.** Several routes are guarded only by `"signed-in"`, including four chat routes. `ApiRoute` gets an explicit mark that lets apps in. Without it, an app gets a 403 on a `"signed-in"` route. Only `GET /v1/me` and `GET /v1/household` (which an app needs for the time zone) are marked. `/v1/me` returns the narrowed permissions, and no role names: an app has no business knowing the person's roles.

**New routes**, none of them open to apps:

| Route | Guard | Does |
| --- | --- | --- |
| `GET /v1/apps` | `read:app@household` | The household's registered apps |
| `POST /v1/apps` | `create:app@household` | Registers one; answers with the secret |
| `DELETE /v1/apps/:id` | `remove:app@household` | Removes one |
| `GET /v1/apps/connected` | signed-in | The caller's own grants |
| `GET /v1/apps/request?clientId&redirectUri` | signed-in | What the Allow page shows |
| `PUT /v1/apps/:id/grant` | signed-in | Allows an app, for the caller |
| `DELETE /v1/apps/:id/grant` | signed-in | Disconnects it, for the caller |

Their request and response shapes live in `@maple/schema` `api/`.

**Calendar.** `addAppointment` and `changeAppointment` pass the caller's app to `saveAppointment`. `AppointmentResponse` gains `savedBy: { name, appName | null }` for the version it shows.

### 7. Where the code goes

- `packages/schema`: `APP_SCOPES`, the permissions, and the API shapes
- `packages/prisma`: the migration and an `apps.ts`
- `packages/identity`: `AppClientStore`, the trigger, the token check, and returning to a page after sign-in
- `apps/functions/src/apps/`: routes and logic, served by `team/lambda.ts`. `team/members.ts` changes for resets and removals.
- `apps/web/app/domains/apps/`: the Apps screen and the Allow page. The hooks go in a package, as `@maple/team`'s do.
- `packages/infra`: the resource server, the trigger's version, the authorizer's removal, and the API Lambda's new Cognito permissions (create and delete app clients, create branding), on this pool only

### 8. Local development

There is no Cognito locally. `local.ts` uses the in-memory `AppClientStore`, so the Apps screen and the Allow page work as far as pressing Allow, which then says there is no sign-in server here. To call the local API as an app, send `x-maple-dev-app: <client id>` with `x-maple-dev-member`. Only `local.ts` accepts it, and it needs a real grant, so narrowing and refusals can be tried locally.

### 9. Releasing it

It takes two releases, so that the gateway, the Lambdas or both are checking tokens at every moment.

**Release 1**

1. The migration runs first, and only adds.
2. `MapleIdentity` deploys next, with the trigger that answers both event versions.
3. `MapleApi` deploys last. Its Lambdas start checking tokens, and the gateway's authorizer stays, so both check.

**Release 2**, once release 1 is live and signing in, refreshing and all three Lambdas are known to work: `MapleApi` removes the gateway's authorizer, and the web app gains the screens. Never do both steps in one deploy: there could be a moment when neither checks.

## Check first

AWS's docs don't settle these. Try them on a throwaway user pool, never the live one, before building on them. Creating that pool needs Jordan's OK.

1. The trigger runs, and can add `maple:memberId`, when the only scope is `maple/api` and no ID token is issued.
2. The trigger runs again on each refresh. AWS's pages disagree about which trigger name a refresh uses, so don't depend on the name.
3. An error from the trigger stops a refresh as well as a sign-in, and what the app sees when it does.
4. Nothing in the web app's sign-in changes under event version 2.
5. Deleting an app client also deletes its branding.
6. Signing a person out everywhere ends their refresh tokens for every client.

**Answers** (2026-12-18, on a throwaway Essentials pool in `us-east-2`, since deleted). All six hold, so no fallback is needed:

1. **Yes.** With only `maple/api`, the app gets an access token and a refresh token and no ID token, and the access token carries `maple:memberId`. Cognito's user info endpoint answers that token with a 401.
2. **Yes.** A sign-in is `TokenGeneration_HostedAuth` and a refresh is `TokenGeneration_RefreshTokens`, under both event versions. The code still shouldn't depend on the names.
3. **Yes, at the token URL.** Both a refresh and a code exchange answer 400 with no tokens. Cognito still sends the app a code after a refused sign-in; the exchange is what fails. The `error` field holds **the trigger's own message**, so that message must never contain a name or an id. Once the person allows the app again, the old refresh token works again.
4. **Nothing changes.** The web client's ID and access tokens have the same claims before and after, for a new sign-in and for a session that was already open when the trigger changed version.
5. **Yes,** within a few seconds. Deleting a client that is already gone is a `ResourceNotFoundException`.
6. **Yes.** Afterwards both clients' refresh tokens answer 400 `invalid_grant`.

PKCE also works for a client with a secret: a wrong or missing `code_verifier` is a 400.

The fallbacks, had they been needed: if 1 fails, add `openid` and limit which profile fields the client can read. If 2 or 3 fails, the API's own check on every request still holds, so a disconnected app gets tokens that do nothing. If 4 fails, stop and go back to Jordan: the live sign-in comes first.

## Testing

- **Narrowing:** an app with both calendar scopes, acting for a kid, can read and can't write. Taking a permission from a person takes it from their app on the next request.
- **Default refusal:** a test walks every route in the tables and checks that an app holding every `APP_SCOPES` entry reaches only the calendar routes and the two marked ones. A new route fails this test until someone decides.
- **Tokens:** refused for a wrong issuer, an expired token, a web client access token, an app's ID token, an unknown client, a removed app, a missing grant and a removed member. An unreachable key server is a 500.
- **The trigger:** both event versions, and each refusal.
- **The Allow page:** a `redirect_uri` that doesn't match never redirects, and the request survives signing in.
- **Resets and removals:** both delete the person's grants, and restoring them brings none back.
- **Secrets:** a failed registration logs no secret.
- **Infra:** no API route is left without a token check in front of it or inside it.
- **After release:** register a test app, connect it, add an appointment, refresh, disconnect and see it refused. Ask Jordan before running this against the live household.

## Known limits

- Apps share the API's one throttle, 10 requests a second, with the family's own use. A busy app could slow the web app down.
- Cognito allows 1,000 app clients in a pool by default.
- Creating an appointment twice makes two. An app has to remember the ids maple returns.

## Left to the builder

- The layout and wording of the screens, within the sketches above.
- How `/connect` survives signing in, as long as it stays in the same tab and is cleared after use.
- The hook package's name, and file names inside each workspace.
- How to split this into a stack of PRs.
