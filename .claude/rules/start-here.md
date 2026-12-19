# Start here

`packages/schema` (`@maple/schema`) is the most important directory in this repo. Start every session by exploring it (an `Explore` sub-agent works well), then read the `CLAUDE.md` of whatever workspace you are changing.

How agents work here (worktrees, superpowers, stacked PRs, AI reviews) is in [`workflow.md`](workflow.md).

## What the schema package drives

| Defined in `@maple/schema` | Drives |
| --- | --- |
| `identity/`: scopes, the permission catalog, the starter-role template, the rules for managing people | UI gating (`RequirePermission`, `useSession().can`), the API's checks (`apps/functions`), and the seed for new households |
| `identity/fixtures.ts`: the placeholder household | The dev sign-in (`@maple/identity`) and the database seed (`@maple/prisma`) |
| `automations/`: the library format, `AutomationConfigSchema`, the XState factory | `@maple/library`; `@maple/automations` (labels, settings forms and the draft); the builder canvas's pickers, forms and Save check; the API's check; the runner (`apps/durable-functions`) |
| `events/`: the CloudEvents envelope and the run log's records | Every event we store: the runner, the starter, `@maple/datasets` |
| `calendar/`: appointments, their timing in wall-clock time plus a zone, and turning them into instants | Schedules' time and zone checks; the household's zone; saving and listing appointments (`@maple/prisma`); the automation runner's day of appointments, the calendar API (`apps/functions`), the hooks (`@maple/calendar`) and the calendar screen |
| `chat/`: rooms and who may read them, the chat events and their fold into messages, the card on a message, the Markdown, the run stream | `@maple/chat`, the chat API (`apps/functions`), the chat screen, the agent runner, the automation runner (posting) |
| `api/`: the team, automations and chat APIs' request, response and error shapes | The API (`apps/functions`), the hooks that call it (`@maple/team`, `@maple/calendar`, `@maple/automations`, `@maple/connected-apps`) and the session (`@maple/identity`) |

## Rules that are hard to change later

- **Permissions** are `verb:resource@scope`. Scopes, lowest to highest: `self` < `owner` < `kids` < `household`. `owner` is an agent's reach into its direct owners' things. Add every permission to the catalog with a description; check only with `hasPermission`.
- **Event types** are `Product.Subject.Verb` in PascalCase (`Mail.Dates.Extracted`). **Action types** are lowerCamelCase.
- **Every event is a CloudEvent 1.0**, whether it triggers an automation or records a run. Make one with `createEvent`.
- **Triggers and actions come in libraries** (`{ name, events, actions }`). Add one by adding it to `libraries` in `packages/library/src/index.ts`; the builder, the API and the runner pick it up.
- **What happened is a dataset, not a table**: Parquet files read with DuckDB (`@maple/datasets`). Columns and fields are only ever added. The run log and the chat are datasets: a chat message is a `Chat.Message.Posted` event, and there is no message table. Rooms, who is in them and who has read how far are config, so they are rows in Postgres.
- **An automation** is `{ trigger: { eventType, ...settings }, actions: [{ order, action: { type, ...params } }] }`. Planned await, condition and retry steps extend it rather than replace it.
- **Access is checked by permission, never by role.** Permissions are defined in the code's catalog. Roles, and who holds them, are rows in Postgres; a person can hold several. `parent` and `kid` are only the starter roles (`STARTER_ROLES`) a new household is seeded with.
- **Member ids** are database-generated UUID v7s. Never key anything on an identity provider's user id; providers map to members through `IdentityLink`.

## Repo layout

```
apps/web            @maple/web       TanStack Start (SPA), Chakra UI v3, domain-driven folders
apps/durable-functions @maple/durable-functions  the automation runner (Lambda durable functions behind RunContext/RunControl)
apps/agents         @maple/agents    the generic agent runner (Strands): answers a stored chat message and saves the answer
apps/functions      @maple/functions the household app's HTTP API (Hono on two Lambdas; the `MapleApi` stack)
packages/schema     @maple/schema    the source of truth (above)
packages/library    @maple/library   the triggers and actions automations are built from
packages/datasets   @maple/datasets  what happened, as Parquet on S3 read with DuckDB (the run log and the chat's events)
packages/chat       @maple/chat      the server side of chat: who may read a room, saving and reading messages (private; the API and the runner share it)
packages/identity   @maple/identity  the identity-provider seam, the API client, the dev stand-in and the Cognito account logic
packages/automations @maple/automations React hooks and logic for listing, running and building automations, for any screen
packages/calendar   @maple/calendar  React hooks for the calendar and the household's zone, for any screen (web now; mobile or a kiosk later)
packages/connected-apps @maple/connected-apps React hooks for registering apps and allowing them, between the API and the Apps screens in `apps/web`
packages/team       @maple/team      React hooks for managing people, between the API and the Team screen in `apps/web`
packages/reviewer   @maple/reviewer  a second opinion on pull requests, from a model on Bedrock (run by CI only)
packages/prisma     @maple/prisma    config tables on Postgres (local: Docker; deployed: Neon)
packages/infra      @maple/infra     AWS CDK in TypeScript
```

To run the app locally, see "Run it" in `README.md`: the web app needs the API (`apps/functions`) and Postgres running.

In `apps/web`, read `app/domains/CLAUDE.md` before adding code: a domain imports only from `~/lib`, `@maple/*`, and other domains' `index.ts`.

## Content rules

- The repo is open source. No secrets (use `.env`, which is gitignored), and no real family names or birthdates: use the placeholder members.
- The earlier employer codebase this design learned from is referred to only as "Prior Art". Reimplement; never copy from it.
