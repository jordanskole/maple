# Maple

A household assistant platform: a family chat with agents in it, and automations that run when things happen in the house. It is meant to run on an always-on home device plus AWS, and to be clonable by another household. See `docs/strategy/vision.md` for the vision.

This is the project skeleton. The web app runs locally with a chat that lasts (rooms, threads, reactions, who has read what, and agents that answer), a Team screen for managing the household's people, an Apps screen for letting other programs act for someone (see "Connecting an app"), and an automations screen: build one (for now it starts on a schedule, and can get the weather forecast or the day's appointments, wait, and post a message or a card in chat), switch it on, run it, and read what each run did.

## Requirements

- Node 24 (see `.nvmrc`) and npm
- Docker, for the local Postgres

## Run it

The web app needs two servers, itself and the local API, and Postgres behind them.

First time, from the repo root:

```bash
npm ci
cp .env.example .env   # DATABASE_URL, the local Postgres
npm run db:up          # start Postgres in Docker (port 54329)
npm run db:migrate     # apply migrations
npm run db:seed        # add the placeholder household
npm run build          # build the shared packages both servers import
```

Then, each in its own terminal:

```bash
npm run dev -w @maple/functions   # the API, http://127.0.0.1:3200
npm run dev -w @maple/web         # the app, http://localhost:3000
```

Sign in as one of the placeholder members (Parent A, Parent B, Kid 1–3). Everyone sees Apps; parents also see Automations and Team.

**Chat.** Sign in and open Chat: the seeded Family room holds everyone, the house agent and each parent's own agent. Messages are saved in `.data/datasets/chat-events/` (gitignored), so they are still there after a restart; the API and the agent runner must both run from this checkout, because both read that folder. Sign in as another member in another window to see a message arrive, and "Seen by" follow, within a few seconds. To see an agent answer, start the agent runner (see "Agents in the chat"), then write `@maple` in Family, or write in a private room that holds only you and one agent.

Schedules don't fire locally: open an automation and press **Run now**. Its run records are Parquet files in `.data/` (gitignored), which DuckDB can query: `select * from read_parquet('.data/datasets/automation-run-events/**/*.parquet')`.

`npm run dev` starts both in one terminal, with the agent runner and a rebuild of the shared packages whenever they change.

**Coming back to it, or after pulling:** run `npm ci`, `npm run db:up`, `npm run db:migrate`, `npm run db:seed` and `npm run build` again. All are safe to repeat; the seed only puts the placeholder members' names back, and stops if someone else now has one of them.

### What goes in which `.env`

Both files are gitignored, so a new clone or git worktree has neither.

| File | Holds | Needed |
| --- | --- | --- |
| `.env` (from `.env.example`) | `DATABASE_URL` for the API, the agent runner, migrations and the seed | Always |
| `apps/web/.env` (from `apps/web/.env.example`) | `VITE_*`: who signs people in, and where the API is | Only for real sign-in |

`VITE_IDENTITY_PROVIDER` in `apps/web/.env` is one of:

| Value | Sign-in | Needs |
| --- | --- | --- |
| `dev`, or no file | Pick a placeholder member, no password | The local API and the seeded Postgres. Leave `VITE_API_URL` empty: the web server passes `/v1` to port 3200. |
| `cognito` | The real sign-in page | The three `VITE_COGNITO_*` values from the `MapleIdentity` stack, `VITE_API_URL` from the `MapleApi` stack's `ApiUrl`, and an account. It uses the deployed API and its database; the local API can't check these sign-ins. |

The comments in `apps/web/.env.example` say which stack output each value is.

### If it doesn't start

- **"Maple can't reach its server."** The API isn't running. Start it and press Retry.
- **"Something went wrong." instead of the app:** usually Postgres isn't running (`npm run db:up`) or is missing a migration (`npm run db:migrate`). The API's terminal has the error.
- **`Cannot find module … dist`, or `@maple/…` could not be resolved:** run `npm run build`.
- **Picking a member returns to the picker:** the database doesn't have them (run `npm run db:seed`), or they were removed (restore them on the Team screen as another parent).
- **`EADDRINUSE … 3200`:** another copy of the API is running. Stop it: the web app always uses port 3200, so it would talk to that one and its database.
- **The app opens on port 3001:** something else has port 3000. The dev picker still works there; Cognito only accepts `http://localhost:3000`.
- **Usernames you set in Team are gone:** the local API keeps sign-in accounts in memory, so restarting it forgets them. The people stay.

### Gmail

Optional. Maple is open source, so each household makes its own Google Cloud projects. Make **two**, one for the live app and one for local development: revoking access acts on a whole project, so with one project, pressing Disconnect locally could cut off the live mailbox. In each project:

1. Enable the Gmail API.
2. Set up the consent screen with audience **External**, then publish it to **production**. It stays unverified: people click through an "unverified app" warning, and the project can have 100 users over its lifetime. In Testing, sign-ins expire after 7 days.
3. Add the one scope maple asks for, `https://www.googleapis.com/auth/gmail.readonly`.
4. Create an OAuth client of type **Web application** with the redirect address `https://<web domain>/connections/gmail` (live project) or `http://localhost:3000/connections/gmail` (development project).
   The live client needs `http://localhost:3000/connections/gmail` as a second redirect address: the live API also accepts the web app on `localhost:3000` (its `WEB_URLS`), so a local web app pointed at the live API connects through the live client.

Put the clients in the root `.env`: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the live project, `GOOGLE_DEV_CLIENT_ID` and `GOOGLE_DEV_CLIENT_SECRET` from the development one (the local API uses these; leave them unset to run without Gmail). `npm run deploy:secrets -w @maple/durable-functions` uploads only the live pair, to `/maple/google/oauth-client`, and skips it when either is unset.

### Agents in the chat

Optional; the rest of the app works without it, but nobody answers in the chat: a message that should get an answer says the agent couldn't. The agent runner (port 3100) calls a model on AWS, so start it in its own terminal with your profile: `AWS_PROFILE=<profile> AWS_REGION=<region> npm run dev -w @maple/agents`. Under the root `npm run dev` it starts, but Turborepo doesn't pass `AWS_PROFILE` on.

## Connecting an app

Another program can read and change the household's calendar for a person who allows it. It uses standard OAuth (authorization code, then refresh tokens), so an ordinary OAuth library works. It needs a server that can keep a secret: an app that runs only in a browser or on a phone can't connect. In the examples, `maple.example` is the web app, `login.example` the Cognito domain and `api.example` the API (the `MapleApi` stack's `ApiUrl`).

1. **Register it.** A parent opens Apps, presses **Register an app**, and gives a name, its redirect addresses and what it may do. A redirect address is `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`. Maple shows the client ID, the client secret and the two URLs below. **The secret is shown once:** if it's lost, remove the app and register it again.
2. **Send the person to the authorize URL**, `https://maple.example/connect`, with no slash at the end:

   ```
   https://maple.example/connect?response_type=code&client_id=<client id>&redirect_uri=<redirect address>&state=<random value>
   ```

   **`redirect_uri` must match a registered address exactly**, character for character (URL-encode it in the query). PKCE (`code_challenge` and `code_challenge_method=S256`) works too. A `scope` is ignored: the registration already says what the app may do. The person signs in if they need to, and allows or refuses it. They come back to the redirect address with `code` and your `state`, or with `error=access_denied`.
3. **Exchange the code at the token URL**, `https://login.example/oauth2/token`, with the client ID and secret, `grant_type=authorization_code`, `code` and the same `redirect_uri`. The answer has an access token and a refresh token, and no ID token.
4. **Call the API** with the access token in a header:

   ```bash
   curl https://api.example/v1/me -H "Authorization: Bearer <access token>"
   ```

   `GET /v1/me` says whom the app acts for and what it may do now. `GET /v1/household` has the household's time zone. The rest is the calendar, below.

### Adding and changing appointments

Every field is required when adding (shapes in `packages/schema/src/api/calendar.ts`):

```bash
curl https://api.example/v1/calendar/appointments -H "Authorization: Bearer <access token>" -H "Content-Type: application/json" -d '{
  "title": "Dentist", "description": null, "location": null, "url": null,
  "timing": { "kind": "timed", "start": "2027-01-15T15:00", "end": null, "timeZone": "America/Detroit" },
  "status": "confirmed", "memberIds": [], "extensions": {}
}'
```

- **`memberIds` are the people it's about,** or `[]`. `GET /v1/calendar/people` lists the household's people with their ids. It needs the permission to change the calendar.
- Times are local to `timeZone` and **have no seconds**: `15:00:00` is a 400.
- The answer's `appointment` has its `id` and `version`. **Remember the id:** adding one twice makes two.
- **To list them,** `GET /v1/calendar/appointments?from=2027-01-01&to=2027-01-31`. Both days are included, on the household's clock, and one request may cover at most 62 days. Cancelled appointments are left out.
- **To change one,** `PUT /v1/calendar/appointments/<id>` with `{ "fromVersion": <the version you last read>, "content": { … } }`. `content` is the whole appointment as above without `extensions`, not only what changed.
- **To cancel one,** send the same `PUT` with `"status": "cancelled"`. There is no `DELETE`.
- **A 409 to a `PUT`** usually means someone changed it since that version: read it again (`GET` the same address), then retry from the new version. Reading needs the permission to see the calendar, which changing doesn't include, so register an app that changes appointments for both.
- **A 409 can also mean the household has no time zone yet,** to a `POST` or a `PUT`. Don't retry that one: a parent has to choose the zone on the Calendar screen. Both have the error code `CONFLICT` and only the message differs, so don't go by the code: ask `GET /v1/household`, whose `timeZone` is null in this case.

### What to plan for

- **An access token lasts an hour and a refresh token a year.** Refresh at the token URL with `grant_type=refresh_token`. The refresh token stays the same. After a year, the person connects the app again.
- **Disconnecting cuts an app off at its next request.** The person disconnects it, or a parent removes it, in Apps. Resetting the person's password or removing them disconnects it too. The API then answers 401 and the token URL refuses to refresh. After a disconnect or a password reset, the person connects the app again. A removed app must be registered again and given its new client ID and secret before anyone can connect it.
- **A refused refresh isn't always a disconnect:** a fault in maple can refuse one too. Keep the refresh token and retry later before asking the person to connect again.
- **The API's rate limit is shared with the family's own use** (10 requests a second, with short bursts of up to 20). On a 429, wait and retry.
- **An app never does more than the person can.** Each request is limited to what the app was registered for and what the person may do at that moment, and anything else is a 403.

There is no Cognito locally, so Allow saves the person's answer and stops there. To call the local API as an app they allowed, send both `x-maple-dev-member: <member id>` and `x-maple-dev-app: <client id>`.

## Workspace commands

Each fans out through Turborepo:

```bash
npm run build
npm run typecheck
npm run lint
npm run test
```

## Layout

| Workspace | Package | What it is |
| --- | --- | --- |
| `apps/web` | `@maple/web` | TanStack Start in SPA mode, Chakra UI v3, domain-driven folders |
| `apps/durable-functions` | `@maple/durable-functions` | The automation runner on AWS Lambda durable functions, behind our own run interfaces |
| `apps/functions` | `@maple/functions` | The household app's HTTP API: Hono on Lambda behind API Gateway, and a local Node server |
| `apps/agents` | `@maple/agents` | The agent runner: runs stored agents with Strands, locally for now |
| `packages/schema` | `@maple/schema` | The source of truth: permissions, automations, chat and API shapes |
| `packages/library` | `@maple/library` | The triggers and actions automations are built from, in libraries |
| `packages/datasets` | `@maple/datasets` | What happened, as Parquet files read with DuckDB: the automation run log and the chat's events |
| `packages/chat` | `@maple/chat` | The server side of chat, shared by the API and the agent runner: who may read a room, saving and reading messages |
| `packages/team` | `@maple/team` | React hooks for managing the household's people through the API |
| `packages/automations` | `@maple/automations` | React hooks and logic for listing, running and building automations, for any screen |
| `packages/calendar` | `@maple/calendar` | React hooks for the calendar and the household's time zone, for any screen |
| `packages/connected-apps` | `@maple/connected-apps` | React hooks for the apps a parent registers and a person allows, for any screen |
| `packages/identity` | `@maple/identity` | The identity-provider interface, Cognito and a local dev stand-in, the API client and the account logic |
| `packages/prisma` | `@maple/prisma` | Prisma schema, migrations and seed for config tables |
| `packages/infra` | `@maple/infra` | AWS CDK (TypeScript) for the AWS side |

Start with `.claude/rules/start-here.md`.

## Releasing and deploying

Every workspace shares one version, released as a `vX.Y.Z` tag. A tag deploys; nothing else does.

1. Each PR that changes code adds a changeset: `npx changeset`.
2. On `main`, the Release workflow keeps a "chore: release" PR open with the next version and changelog.
3. Merging that PR is the release. pr-shepherd tags the merge commit `vX.Y.Z`; without it, tag by hand: `git tag -a vX.Y.Z <merge sha> -m vX.Y.Z && git push origin vX.Y.Z`.
4. The tag runs the Deploy workflow: it refuses a commit that is not on `main`, builds, runs Neon migrations, then deploys `MapleRunner`, `MapleIdentity` and `MapleApi` with their defaults (timer and test entries off).

Migrations run before the stacks deploy and are not rolled back, so a failed deploy leaves the previous release running on the new schema. Keep every migration compatible with the previous release (add first; drop or rename in a later release).

The deploy role reaches CDK's bootstrap roles, which can change anything in the account, so anyone who can push a `v*` tag can deploy. Keep tag creation restricted to the owner (below).

One-time setup for a new AWS project (each creates resources; all free at rest):

```bash
# githubSubject is the repo's OIDC subject prefix, e.g. repo:owner@123/name@456 with GitHub's immutable subjects:
#   gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix
npm run deploy --workspace=@maple/infra -- MapleGitHubDeploy -c githubSubject=<sub_claim_prefix>
npm run deploy:secrets --workspace=@maple/durable-functions   # needs NEON_DATABASE_URL and NEON_DATABASE_URL_POOLED in .env
gh variable set AWS_DEPLOY_ROLE_ARN --body <DeployRoleArn output>
gh variable set WEB_URLS --body https://your.app/   # deployed sign-in origins; unset means localhost only
# Let the Release workflow open its pull request (off by default):
gh api -X PUT repos/<owner>/<repo>/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
# Only the owner may create, move or delete v* tags: a ruleset on refs/tags/v* (Settings > Rules > Rulesets).
```

## License

TBD.
