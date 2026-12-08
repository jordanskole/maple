# Repo scaffold: bankql-style monorepo with chat and automations shells

- **Date:** 2026-12-08
- **Status:** draft, awaiting Jordan's approval
- **Asked by:** Jordan, through chief-of-staff (`docs/strategy/delegations/2026-12-08-worker-scaffold-bankql-style.md`, plus the same-day scope change that removed the durable-functions app)

## Intent

Turn this repo into the real project skeleton. Every later box and automation lands on it, so **the layout and the schema shapes matter more than feature depth**. Jordan's words: "lets get the dir structure in place."

Done means: `npm run dev` starts a UI on localhost that shows
- no datasets,
- a chat screen (one conversation: a message list and a composer; nobody replies; no rooms),
- an automations screen with no automations, and a "New automation" canvas where you find that no triggers or actions are defined yet.

## Goals

1. A Turborepo + npm-workspaces monorepo shaped like bankql (`/Users/jordan/code/bankql`).
2. `packages/schema` as the single source of truth, holding a clean-slate reimplementation of Prior Art's identity/permissions schema and its XState automation schema.
3. `apps/web`: TanStack Start in SPA mode, Chakra UI v3, domain-driven folders as in bankql.
4. `packages/prisma`: a Prisma schema for the config tables, migrated against a local Postgres in Docker.
5. `packages/identity`: the identity-provider interface and a local dev stand-in.
6. ESLint with reasonable defaults across the workspace.
7. Claude rules (`.claude/rules/`) like bankql's, so later sessions start from `packages/schema`.

## Non-goals (this pass)

- `apps/durable-functions`, the runner, the run-substrate adapter, and the AWS durable-functions SDK and its ESLint plugin. They wait for the pass that adds the app.
- The await, condition and retry additions from ADR 0001. Jordan has early stubs for approval waits and wants a thin first pass. They come in a follow-up.
- Any agent replying in chat. No Strands, no Ergo, no Bedrock calls.
- An API app. The UI does not read the database yet (see Constraints).
- A real identity provider (Cognito or Auth0).
- Infrastructure (CDK), CI workflows, deploys.
- Datasets, DuckDB, Parquet.

## Anti-goals (failure even if it works)

- Any file copied from Prior Art (a former employer's codebase), or any customer, tenant, host or claim name from it. Shapes and patterns are reimplemented from scratch.
- Anything created or changed in AWS or Neon.
- Secrets in git, or the kids' real names or birthdates anywhere in the repo. Seed data uses placeholder people ("Parent A", "Kid 1").
- Code that keys anything on a provider's user id instead of the member id.

## Constraints

- Local only. Postgres runs in Docker (Docker Desktop is installed). The connection string lives in `.env` (gitignored), with `.env.example` committed.
- Do not edit `docs/strategy/` or `docs/architecture/`, and do not edit the root `CLAUDE.md`. New rules go in `.claude/rules/`.
- Leave existing files in place (`api-versioning.md`, `.agents/`, `.claude/agents/`, `skills-lock.json`). `src/agent.ts` does not exist in this repo, so there is nothing to preserve there.
- Node 24 per `.nvmrc`, like bankql (the machine runs 26, which satisfies `>=24`).
- **TypeScript 6.0.x, not 7.** The root `package.json` currently pins `typescript@^7.0.2`, but `typescript-eslint` supports only `<6.1`. The workspace moves to TypeScript 6.0.3.
- **Prisma 7.10.x.** npm's `latest` tag for Prisma is currently a release candidate (8.0.0-rc), so pin the last stable release.
- bankql has neither Prisma nor ESLint, so those two follow Prior Art's pattern (a `packages/prisma` workspace) and plain defaults respectively.

## Approaches

| Approach | Verdict |
| --- | --- |
| **bankql's shape: Turborepo, npm workspaces, `apps/*` + `packages/*`, schema package as source of truth** | **Chosen.** Jordan named bankql as the template. It already follows Prior Art's architecture. |
| Generate everything with the TanStack CLI and fit the packages around it | No. The CLI's default layout (`src/`, file-based routes, its own add-ons) differs from bankql's `app/` + `domains/`. The CLI is used to create `apps/web`, which is then reshaped to bankql's layout. |
| A single package, with folders instead of workspaces | No. The project is a set of boxes, and later boxes need to import `@maple/schema` as a package. |

Jordan agreed there is one sensible way here.

## Decisions Jordan made in conversation

1. **Scope hierarchy:** `self < kids < household`. A higher scope includes the lower ones.
2. **Permission grammar and schema rules follow Prior Art:** `verb:resource@scope`, a single permission catalog in the schema package, and scoped checks where a higher grant satisfies a lower requirement.
3. **Event naming follows Prior Art:** `Product.Subject.Verb` in PascalCase segments, for example `Mail.Dates.Extracted`.
4. **The automation format follows Prior Art, thin:** a trigger plus ordered actions. No await, condition or retry yet.
5. **Chat:** nobody answers. The screen and its structure only.
6. **`.agent/` is gitignored.** Strands writes session snapshots (local conversation history) there. Jordan deleted the spike's snapshots; the ignore stays for future runs.
7. **Domain-driven layout in `apps/web`**, as in bankql.

## The design

### Repo layout

```
.claude/rules/start-here.md        # packages/schema is the source of truth; read it first
.nvmrc  package.json  turbo.json  tsconfig.base.json  eslint.config.js
docker-compose.yml                 # postgres for local dev
.env.example
apps/
  web/                             # @maple/web — TanStack Start, SPA mode
packages/
  schema/                          # @maple/schema — identity, automations, chat shapes
  identity/                        # @maple/identity — provider interface + dev stand-in
  prisma/                          # @maple/prisma — schema.prisma, migrations, seed, client export
docs/superpowers/                  # this spec and its plan
```

The package scope is `@maple/*` (Jordan's call).

Root scripts mirror bankql: `dev`, `build`, `lint`, `test`, `typecheck` through Turbo. Add `db:up` (docker compose up), `db:migrate` and `db:seed`.

### `packages/schema` (`@maple/schema`)

Pure TypeScript and Zod (v4, as in bankql). No runtime dependency on React, Prisma or AWS. Built with `tsc` to `dist/`, tested with Vitest. Each folder has a short `CLAUDE.md`.

**`src/identity/`**
- `scopes.ts`: `SCOPE_HIERARCHY = ["self", "kids", "household"]`, `parsePermission`, `isScopeAllowed`, and `hasPermission(granted[], required)`. A scoped grant satisfies the same base permission at an equal or lower scope; an unscoped permission must match exactly.
- `permissions.ts`: the `PERMISSIONS` catalog, written by hand (Prior Art generated it from Auth0; here the schema is the source and a provider is synced from it later). Each entry has a constant name, the string, and a one-line description. The initial set is only what the two screens need:
  - `create:message@self`
  - `read:automation@household`, `create:automation@household`
- `roles.ts`: the roles `parent` and `kid`, mapped to permission sets. A parent gets the `@household` grants and the automation permissions. A kid gets `create:message@self`.
- `member.ts`: the shapes `Household`, `Member` (id, householdId, displayName, role) and `Session` (memberId, householdId, role, permissions).
- **Member ids** are UUID v7 strings, generated by the database. They are opaque, and nothing derives meaning from them. Provider user ids map to member ids and are never used as keys elsewhere. *(Builder's call on the UUID version; hard to change once records exist.)*

**`src/automations/`**
Prior Art's shape, reimplemented:
- `events.ts`: an event registry, **empty**. Provides `defineEvent({ type, description, payload: zodSchema })`, an `EVENT_TYPE_PATTERN` regex enforcing `Product.Subject.Verb`, and `eventRegistry` (empty).
- `actions.ts`: an action registry, **empty**. Provides `defineAction({ type, description, params: zodSchema, permission })`, where `permission` is the catalog permission a caller needs, and `actionRegistry` (empty).
- `definition.ts`: `AutomationConfigSchema = { trigger: { eventType }, actions: [{ order, action: { type, ...params } }] }`. Validation checks that the trigger is a registered event type and each action a registered action type with valid params. With empty registries, every config fails validation, which is correct for this pass.
- `machine.ts`: a static XState v5 `setup()` template, plus `createMachineConfig(config)` producing the topology `idle → action_0 → … → action_N → done`. Each action state advances on `{ type: "action.completed" }`. `getActionForState(stateName, config)` maps a state back to its action. The template and topology are pure, and nothing runs them in this pass.
- Tests register a fake event and a fake action **inside the test only**, to prove the factory builds, validates and steps through a machine. The shipped registries stay empty.

**`src/chat/`**
- `Message` (id, authorMemberId, body, sentAt) as a Zod schema. **No rooms:** the chat has no rooms concept yet (Jordan). Rooms or conversations come later and will add a field, not reshape this.

`src/index.ts` re-exports all three. A subpath export per area (`@maple/schema/identity` and so on) is the builder's call.

### `packages/identity` (`@maple/identity`)

- `IdentityProvider` interface: `getSession(): Promise<Session | null>`, `signIn(options?)`, `signOut()`, and `listSignInChoices()` (used only by dev).
- `DevIdentityProvider`: a stand-in that lets you pick one of the seeded placeholder members and stores the choice in `localStorage`. The session's permissions come from the member's role through `@maple/schema`. No passwords, tokens or network calls.
- The placeholder household is defined once, in a small fixture shared with the Prisma seed so both agree: Parent A and Parent B as `parent`; Kid 1, Kid 2 and Kid 3 as `kid`.
- No Cognito or Auth0 code. A real provider later implements the same interface.

### `packages/prisma` (`@maple/prisma`)

- `schema.prisma` on PostgreSQL with Prisma 7, holding the config tables only:
  - `Household`, `Member` (role enum `parent`/`kid`, unique `(householdId, displayName)`), `IdentityLink` (provider, providerUserId → memberId; empty for now)
  - `AutomationDefinition` (householdId, name, enabled, createdByMemberId), `AutomationVersion` (definitionId, version number, `config` as JSON, createdAt; immutable; unique `(definitionId, version)`)
- **No `Message` table.** Under the storage rule, chat messages are empirical data, and where they live is still open (ADR 0004). Messages stay in the browser this pass.
- An initial migration and a seed that inserts the placeholder household, and its members.
- The package exports a client factory that reads `DATABASE_URL`. Nothing imports it yet.
- `docker-compose.yml`: `postgres:18` (for the built-in `uuidv7()`; changed from 17 after review) on host port **54329** (to avoid clashing with any local 5432), with a named volume.

### `apps/web` (`@maple/web`)

Created with the TanStack CLI, then reshaped to bankql's layout: `app/` as the source directory, Vite with the `tanstackStart` plugin in SPA mode, and the `~` alias to `app/`.

```
app/
  routes/
    __root.tsx                 # ChakraProvider + QueryClientProvider + IdentityProvider context
    _layout.tsx                # app shell
    _layout.index.tsx          # redirects to /chat
    _layout.chat.tsx           # chat screen
    _layout.automations.index.tsx  # automations list
    _layout.automations.new.tsx    # new-automation canvas
  domains/
    CLAUDE.md                  # the domain rules (from bankql, adapted)
    layout/   ui/ hooks/       # shell: toolbar, sidebar slot, color mode
    menu/     ui/              # sidebar nav: Chat, Automations
    identity/ ui/ hooks/       # useSession(), "signed in as" switcher for the dev stand-in
    chat/     ui/ hooks/       # message list, composer; in-memory messages
    automations/ ui/ hooks/ api/   # list (empty), builder canvas, trigger/action pickers
  lib/                         # shared helpers only
```

- **Domain rules** (from bankql): a domain imports only from `~/lib`, `@maple/*` packages and other domains' explicit public exports. Routes compose domain components and hold no domain logic. One component per file. `export default function Name()`. Chakra v3 compound APIs, `Stack direction=...` instead of `HStack`/`VStack`. Each domain has a `CLAUDE.md`.
- **Chat screen:** one conversation, no rooms. A message list and a composer. Sending appends a message authored by the signed-in member to in-memory state, shown with their display name. Sending requires `create:message@self`. No replies, no persistence.
- **Automations list** (`/automations`): fed by `automations/api/listAutomations()`, which returns an empty array for now (the seam where an API call goes later). Shows an empty state, "No automations yet", and an enabled "New automation" button that opens the canvas. Visible only with `read:automation@household`; the button needs `create:automation@household`.
- **New-automation canvas** (`/automations/new`): built on `@xyflow/react` (React Flow, the library Prior Art's builder used; reimplemented, not copied). It shows:
  - a name field,
  - a canvas with a single trigger node ("Choose a trigger") and an add-action affordance after it,
  - a side panel that opens when you pick the trigger node or add an action. It lists the entries from `eventRegistry` or `actionRegistry`. With both empty, it says "No triggers defined yet" or "No actions defined yet",
  - a Save button, disabled while the config fails `AutomationConfigSchema` validation. With empty registries, it always fails.

  The canvas state is an `AutomationConfig` draft in a hook (`useAutomationDraft`), so the picker and save wiring work unchanged once the registries have entries. Saving goes through an `api/` stub (`createAutomation`) that throws "not available yet", since there is no API.
- **No datasets anywhere:** no DuckDB, no dataset routes.
- Use the Chakra UI skills (`chakra-ui-builder`) when building components.

### Tooling

- **ESLint** flat config at the root: `@eslint/js` recommended, `typescript-eslint` recommended, `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh` for `apps/web`. Ignores `dist`, `.output` and generated route trees. Each workspace has a `lint` script.
- **Vitest** in `packages/schema` and `packages/identity`.
- **Turbo** tasks as in bankql, minus Azurite.
- **Claude rules:** `.claude/rules/start-here.md`, adapted from bankql's: what `packages/schema` drives, the folder map, the permission grammar and event-naming rules, and "never key on provider ids". A rule for automation-schema changes is the builder's call.
- `README.md` at the root: what this is, how to run it (`npm ci`, `npm run db:up`, `npm run db:migrate`, `npm run db:seed`, `npm run dev`).

### How we know it's done

- `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` all pass from the root.
- `npm run db:up && npm run db:migrate && npm run db:seed` succeeds against the Docker Postgres.
- `npm run dev` serves the web app. In a browser:
  - you can switch between the placeholder members,
  - a sent chat message appears with the signed-in member's name,
  - the automations list shows the empty state, and "New automation" opens the canvas,
  - on the canvas, the trigger and action pickers say no triggers or actions are defined, and Save is disabled.

## Left to the builder

- Exact file splits inside each package, subpath exports, and tsconfig details.
- Chakra component choices (sidebar, composer, side panel), within the UI rules above, and the canvas's node and edge styling.
- Whether messages also go to `sessionStorage` so they survive a reload.
- Commit granularity. Work happens on a branch off `main`.

## Hard to change later (for Jordan and chief-of-staff to note)

- Scope names `self / kids / household` and the grammar `verb:resource@scope`.
- Event naming `Product.Subject.Verb`.
- The automation config shape `{ trigger, actions[] }`. The await, condition and retry additions will extend it, not replace it.
- Member ids as database-generated UUID v7, with provider ids only in `IdentityLink`.
