# Start here

`packages/schema` (`@maple/schema`) is the most important directory in this repo. Start every session by exploring it (an `Explore` sub-agent works well), then read the `CLAUDE.md` of whatever workspace you are changing.

## What the schema package drives

| Defined in `@maple/schema` | Drives |
| --- | --- |
| `identity/`: scopes, the permission catalog, the starter-role template, the rules for managing people | UI gating (`RequirePermission`, `useSession().can`), the API's checks (`apps/functions`), and the seed for new households |
| `identity/fixtures.ts`: the placeholder household | The dev sign-in (`@maple/identity`) and the database seed (`@maple/prisma`) |
| `automations/`: event and action registries, `AutomationConfigSchema`, the XState factory | The builder canvas's pickers and Save check; the runner (`apps/durable-functions`) |
| `chat/`: the message shape | The chat screen |
| `api/`: the team API's request, response and error shapes | The API (`apps/functions`), the hooks that call it (`@maple/team`) and the session (`@maple/identity`) |

## Rules that are hard to change later

- **Permissions** are `verb:resource@scope`. Scopes, lowest to highest: `self` < `owner` < `kids` < `household`. `owner` is an agent's reach into its direct owners' things. Add every permission to the catalog with a description; check only with `hasPermission`.
- **Event types** are `Product.Subject.Verb` in PascalCase (`Mail.Dates.Extracted`). **Action types** are lowerCamelCase.
- **An automation** is `{ trigger: { eventType }, actions: [{ order, action: { type, ...params } }] }`. Planned await, condition and retry steps extend it rather than replace it.
- **Access is checked by permission, never by role.** Permissions are defined in the code's catalog. Roles, and who holds them, are rows in Postgres; a person can hold several. `parent` and `kid` are only the starter roles (`STARTER_ROLES`) a new household is seeded with.
- **Member ids** are database-generated UUID v7s. Never key anything on an identity provider's user id; providers map to members through `IdentityLink`.

## Repo layout

```
apps/web            @maple/web       TanStack Start (SPA), Chakra UI v3, domain-driven folders
apps/durable-functions @maple/durable-functions  the automation runner (Lambda durable functions behind RunContext/RunControl)
apps/agents         @maple/agents    the generic agent runner (Strands)
apps/functions      @maple/functions the household app's HTTP API (Hono on one Lambda; the `MapleApi` stack)
packages/schema     @maple/schema    the source of truth (above)
packages/identity   @maple/identity  the identity-provider seam, the API client, the dev stand-in and the Cognito account logic
packages/team       @maple/team      React hooks for managing people, between the API and the Team screen in `apps/web`
packages/prisma     @maple/prisma    config tables on Postgres (local: Docker; deployed: Neon)
packages/infra      @maple/infra     AWS CDK in TypeScript
```

To run the app locally, see "Run it" in `README.md`: the web app needs the API (`apps/functions`) and Postgres running.

In `apps/web`, read `app/domains/CLAUDE.md` before adding code: a domain imports only from `~/lib`, `@maple/*`, and other domains' `index.ts`.

## Content rules

- The repo is open source. No secrets (use `.env`, which is gitignored), and no real family names or birthdates: use the placeholder members.
- The earlier employer codebase this design learned from is referred to only as "Prior Art". Reimplement; never copy from it.
