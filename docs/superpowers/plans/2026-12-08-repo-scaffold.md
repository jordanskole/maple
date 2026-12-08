# Repo Scaffold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn this repo into a bankql-style monorepo whose web app runs locally with an empty chat (nobody replies) and an empty automations list plus a new-automation canvas.

**Architecture:** npm workspaces + Turborepo. `@maple/schema` is the source of truth: identity and permissions, automation definitions and their XState factory, chat message shape. `@maple/identity` defines the provider seam and a dev stand-in. `@maple/prisma` holds config tables on a local Docker Postgres. `@maple/web` is TanStack Start in SPA mode with domain-driven folders.

**Tech Stack:** Node ≥24, npm workspaces, Turborepo 2, TypeScript 6.0.3, Zod 4, XState 5, Vitest, ESLint (flat config, typescript-eslint), Prisma 7.10 + `@prisma/adapter-pg`, Postgres 17 (Docker), TanStack Start/Router (SPA), Chakra UI v3, `@xyflow/react`, react-icons.

**Spec:** `docs/superpowers/specs/2026-12-08-repo-scaffold-design.md`

## Global Constraints

- Package scope `@maple/*`. Packages: `@maple/schema`, `@maple/identity`, `@maple/prisma`, `@maple/web`.
- TypeScript `6.0.3` everywhere (replace the root's `^7.0.2`). Prisma `7.10.x` (not the 8.0 RC).
- `.nvmrc` = `24`; `engines.node` = `>=24`.
- Never copy files from Prior Art or bankql; reimplement. No former-employer company or product names in any file (Task 10 Step 4 holds the check), and no customer, tenant or host names. Refer to that codebase only as "Prior Art".
- No real family names or birthdates. Placeholder members only: "Parent A", "Parent B" (`parent`); "Kid 1", "Kid 2", "Kid 3" (`kid`).
- No AWS, Neon, Bedrock, Strands or durable-functions code or calls. No network calls from `@maple/identity`.
- Do not edit `docs/strategy/`, `docs/architecture/`, the root `CLAUDE.md`, `api-versioning.md`, `.agents/`, `.claude/agents/`, `skills-lock.json`.
- Secrets only in `.env` (gitignored); commit `.env.example`.
- Scopes: `SCOPE_HIERARCHY = ["self", "kids", "household"]` (low → high). Permission grammar `verb:resource@scope`. Event types `Product.Subject.Verb`.
- Web UI rules: Chakra v3 compound APIs; `Stack direction="row"|"column"` not `HStack`/`VStack`; one component per file; `export default function Name()`; minimal style props. Use the `chakra-ui-builder` skill when building components.
- Domain rule: a domain under `apps/web/app/domains/` imports only from `~/lib`, `@maple/*`, and other domains' `index.ts` public exports. Routes hold no domain logic.
- Work on branch `scaffold` off `main`; commit after each task.

## Review Focus

1. **Malformed permission strings** (`""`, `"read"`, `"read:room@nowhere"`, `"@household"`) — `hasPermission` returns `false` and never throws. Test in Task 2.
2. **Stale dev sign-in** — `localStorage` holds a member id that is not in the fixture (or garbage) — `getSession()` resolves `null` and the UI shows the sign-in picker, not a crash. Test in Task 5.
3. **Blank chat messages** (`""`, `"   \n"`) — nothing is sent; leading and trailing whitespace is trimmed on real messages. Test in Task 4 (`createMessage`).
4. **Bad automation configs** — duplicate `order` values, zero actions, unknown trigger or action type, an action with invalid params, an event type not matching `Product.Subject.Verb` — validation returns `ok: false` with an issue per problem, never throws. Tests in Task 3.
5. **Duplicate registry entries** — registering two events or two actions with the same `type` throws at registry creation. Test in Task 3.

---

## File map

```
package.json                     # workspaces, turbo scripts, db:* scripts (modify)
turbo.json  tsconfig.base.json  eslint.config.js  .nvmrc  .gitignore (modify)  .env.example  docker-compose.yml  README.md
.claude/rules/start-here.md
packages/schema/
  package.json tsconfig.json vitest.config.ts CLAUDE.md
  src/index.ts
  src/identity/{CLAUDE.md, scopes.ts, permissions.ts, roles.ts, member.ts, fixtures.ts, index.ts} + scopes.test.ts roles.test.ts fixtures.test.ts
  src/automations/{CLAUDE.md, events.ts, actions.ts, definition.ts, machine.ts, index.ts} + events.test.ts actions.test.ts definition.test.ts machine.test.ts
  src/chat/{CLAUDE.md, message.ts, index.ts} + message.test.ts
packages/identity/
  package.json tsconfig.json vitest.config.ts CLAUDE.md
  src/{index.ts, provider.ts, dev-provider.ts} + dev-provider.test.ts
packages/prisma/
  package.json tsconfig.json prisma.config.ts CLAUDE.md
  prisma/schema.prisma  prisma/migrations/**  src/{index.ts, seed.ts}
apps/web/
  package.json tsconfig.json vite.config.ts CLAUDE.md
  app/{router.tsx, routeTree.gen.ts}
  app/routes/{__root.tsx, _layout.tsx, _layout.index.tsx, _layout.chat.tsx, _layout.automations.index.tsx, _layout.automations.new.tsx}
  app/lib/colorMode.tsx
  app/domains/CLAUDE.md
  app/domains/layout/{CLAUDE.md, index.ts, ui/Layout.tsx}
  app/domains/menu/{CLAUDE.md, index.ts, ui/Sidebar.tsx}
  app/domains/identity/{CLAUDE.md, index.ts, hooks/SessionProvider.tsx, hooks/useSession.ts, ui/SignInPicker.tsx, ui/SignedInAs.tsx, ui/RequirePermission.tsx}
  app/domains/chat/{CLAUDE.md, index.ts, hooks/useConversation.ts, ui/ChatPage.tsx, ui/MessageList.tsx, ui/Composer.tsx}
  app/domains/automations/{CLAUDE.md, index.ts, api/listAutomations.ts, api/createAutomation.ts, hooks/useAutomations.ts, hooks/useAutomationDraft.ts, ui/AutomationsPage.tsx, ui/AutomationBuilder.tsx, ui/TriggerNode.tsx, ui/ActionNode.tsx, ui/PickerPanel.tsx}
```

---

### Task 1: Workspace root and tooling

**Files:**
- Modify: `package.json`, `.gitignore`
- Create: `turbo.json`, `tsconfig.base.json`, `eslint.config.js`, `.nvmrc`

**Interfaces:**
- Produces: root scripts `build`, `dev`, `lint`, `test`, `typecheck` (each `turbo run <task>`); `tsconfig.base.json` that every workspace `extends`; one root `eslint.config.js` that every workspace's `lint` script (`eslint .`) picks up.

- [ ] **Step 1: Create branch** — `git checkout -b scaffold`.
- [ ] **Step 2: Rewrite root `package.json`**: `"name": "jarvis-maple-edition"`, `"private": true`, `"type": "module"`, `"workspaces": ["apps/*", "packages/*"]`, `"engines": {"node": ">=24"}`, `"packageManager"` set to the installed npm (`npm -v`). Scripts: the five turbo scripts plus `"db:up": "docker compose up -d postgres"`, `"db:down": "docker compose down"`, `"db:migrate": "npm run migrate --workspace=@maple/prisma"`, `"db:seed": "npm run seed --workspace=@maple/prisma"`. Dev deps: `turbo@^2`, `typescript@6.0.3`, `vitest`, `eslint@^10`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`, `@types/node`. Drop `main`, the placeholder `test` script and the empty `dependencies`.
- [ ] **Step 3: `turbo.json`** — bankql's tasks without Azurite: `build` (`dependsOn: ["^build"]`, outputs `dist/**`, `.output/**`), `dev` (no cache, persistent, `dependsOn: ["^build"]`), `lint` (`dependsOn: ["^build"]`), `test` (`dependsOn: ["^build"]`, outputs `coverage/**`), `typecheck` (`dependsOn: ["^build"]`).
- [ ] **Step 4: `tsconfig.base.json`** — `target ES2022`, `module ESNext`, `moduleResolution bundler`, `strict`, `skipLibCheck`, `esModuleInterop`, `resolveJsonModule`, `isolatedModules`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`.
- [ ] **Step 5: `eslint.config.js`** — flat config: global ignores `**/dist`, `**/.output`, `**/node_modules`, `**/routeTree.gen.ts`, `**/src/generated`, `**/prisma/migrations`; `js.configs.recommended`; `tseslint.configs.recommended`; for `apps/web/**/*.{ts,tsx}`: `react-hooks` recommended + `react-refresh/only-export-components` as `warn` with `allowConstantExport: true`, browser globals; node globals elsewhere.
- [ ] **Step 6: `.nvmrc`** = `24`. Append to `.gitignore`: `.tanstack`, `*.tsbuildinfo`, `packages/prisma/src/generated`.
- [ ] **Step 7: Install and verify** — `npm install`, then `npx eslint .` → exits 0 (no files to lint yet is fine), `npx tsc -v` → `Version 6.0.3`.
- [ ] **Step 8: Commit** — `git add -A && git commit -m "Set up npm workspaces, Turborepo, TypeScript 6 and ESLint"`.

---

### Task 2: `@maple/schema` — identity and permissions

**Files:**
- Create: `packages/schema/{package.json, tsconfig.json, vitest.config.ts, CLAUDE.md}`, `packages/schema/src/identity/{CLAUDE.md, scopes.ts, permissions.ts, roles.ts, member.ts, fixtures.ts, index.ts}`, `packages/schema/src/index.ts`
- Test: `packages/schema/src/identity/{scopes.test.ts, roles.test.ts, fixtures.test.ts}`

**Interfaces:**
- Produces (exported from `@maple/schema`):
  - `SCOPE_HIERARCHY: readonly ["self","kids","household"]`; `type Scope`
  - `parsePermission(p: string): { base: string; scope: Scope | null }`
  - `isScopeAllowed(granted: Scope, required: Scope): boolean`
  - `hasPermission(granted: readonly string[], required: string): boolean`
  - `PERMISSIONS` — `as const` object: `CREATE_MESSAGE_SELF: "create:message@self"`, `READ_AUTOMATION_HOUSEHOLD: "read:automation@household"`, `CREATE_AUTOMATION_HOUSEHOLD: "create:automation@household"`; `PERMISSION_DESCRIPTIONS: Record<Permission, string>`; `type Permission`
  - `ROLES = ["parent","kid"] as const`; `type Role`; `ROLE_PERMISSIONS: Record<Role, readonly Permission[]>`; `permissionsForRole(role: Role): Permission[]`
  - Zod: `HouseholdSchema {id: uuid, name}`, `MemberSchema {id: uuid, householdId: uuid, displayName: string(1..), role: Role}`, `SessionSchema {memberId, householdId, role, permissions: string[]}`; types `Household`, `Member`, `Session`
  - `PLACEHOLDER_HOUSEHOLD: Household`, `PLACEHOLDER_MEMBERS: readonly Member[]` (fixed UUID v7 literals)

- [ ] **Step 1: Package setup** — `package.json`: name `@maple/schema`, `type: module`, `main`/`types` → `dist/index.js`/`dist/index.d.ts`, `exports {".": {types, import}}`, scripts `build: tsc -p tsconfig.json`, `dev: tsc -w -p tsconfig.json --preserveWatchOutput`, `test: vitest run`, `typecheck: tsc --noEmit`, `lint: eslint .`; deps `zod@^4`, `xstate@^5`. `tsconfig.json` extends `../../tsconfig.base.json`, `outDir dist`, `rootDir src`, `declaration true`, excludes `**/*.test.ts`. `vitest.config.ts` with `include: ["src/**/*.test.ts"]`.
- [ ] **Step 2: Write failing tests** `scopes.test.ts`:

```ts
expect(parsePermission("read:automation@household")).toEqual({ base: "read:automation", scope: "household" });
expect(parsePermission("create:message")).toEqual({ base: "create:message", scope: null });
expect(parsePermission("read:room@nowhere")).toEqual({ base: "read:room@nowhere", scope: null });
expect(isScopeAllowed("household", "kids")).toBe(true);
expect(isScopeAllowed("kids", "self")).toBe(true);
expect(isScopeAllowed("self", "kids")).toBe(false);
// hasPermission
expect(hasPermission(["read:automation@household"], "read:automation@self")).toBe(true);
expect(hasPermission(["read:automation@kids"], "read:automation@household")).toBe(false);
expect(hasPermission(["read:automation@household"], "create:automation@self")).toBe(false);
expect(hasPermission(["create:dashboard"], "create:dashboard")).toBe(true);
expect(hasPermission(["create:dashboard@household"], "create:dashboard")).toBe(false);
// Review Focus 1: malformed input never throws, always false
for (const bad of ["", "read", "read:room@nowhere", "@household"]) {
  expect(hasPermission(["read:automation@household"], bad)).toBe(false);
  expect(() => hasPermission([bad], "read:automation@self")).not.toThrow();
}
```

  `roles.test.ts`: `permissionsForRole("parent")` contains all three `PERMISSIONS`; `permissionsForRole("kid")` equals `["create:message@self"]`; every role permission is a value of `PERMISSIONS`; every `PERMISSIONS` value has a non-empty description.
  `fixtures.test.ts`: `PLACEHOLDER_MEMBERS` parse with `MemberSchema`; display names are exactly `["Parent A","Parent B","Kid 1","Kid 2","Kid 3"]`; roles are 2 `parent`, 3 `kid`; ids are unique and each matches `/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`; all share `PLACEHOLDER_HOUSEHOLD.id`.
- [ ] **Step 3: Run** `npm test --workspace=@maple/schema` → FAIL (modules missing).
- [ ] **Step 4: Implement** the files listed in Interfaces. `parsePermission` splits on the last `@` and only treats the suffix as a scope if it is in `SCOPE_HIERARCHY`. `hasPermission`: a required string with no valid `verb:resource` base (must contain `:` with non-empty sides) → `false`; unscoped required → exact match; scoped required → some granted entry with the same base and a scope that `isScopeAllowed`. Generate the fixture UUID v7s once (e.g. with a short script) and paste them as literals. `identity/index.ts` re-exports all; `src/index.ts` re-exports `./identity/index.js`.
- [ ] **Step 5: Run** tests → PASS; `npm run typecheck --workspace=@maple/schema` and `npm run build --workspace=@maple/schema` → exit 0.
- [ ] **Step 6: CLAUDE.md files** — `packages/schema/CLAUDE.md`: this package is the source of truth; what each folder drives; no React/Prisma/AWS imports. `src/identity/CLAUDE.md`: grammar `verb:resource@scope`, scope order, "add permissions to `PERMISSIONS` with a description; never key anything on a provider user id — use member ids".
- [ ] **Step 7: Commit** — `git commit -m "Add @maple/schema identity: scopes, permissions, roles, members"`.

---

### Task 3: `@maple/schema` — automation registries, definition and machine

**Files:**
- Create: `packages/schema/src/automations/{CLAUDE.md, events.ts, actions.ts, definition.ts, machine.ts, index.ts}`; modify `packages/schema/src/index.ts`
- Test: `packages/schema/src/automations/{events.test.ts, actions.test.ts, definition.test.ts, machine.test.ts}`

**Interfaces:**
- Consumes: `Permission` from Task 2.
- Produces:
  - `EVENT_TYPE_PATTERN = /^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$/`
  - `type EventDef<P extends z.ZodType = z.ZodType> = { type: string; description: string; payload: P }`; `defineEvent<P>(def: EventDef<P>): EventDef<P>` (throws if `type` fails the pattern)
  - `type EventRegistry = ReadonlyMap<string, EventDef>`; `createEventRegistry(defs: readonly EventDef[]): EventRegistry` (throws on duplicate type); `eventRegistry: EventRegistry` = `createEventRegistry([])`
  - `type ActionDef<P extends z.ZodType = z.ZodType> = { type: string; description: string; params: P; permission: Permission }`; `defineAction`; `type ActionRegistry`; `createActionRegistry(defs)` (throws on duplicate, and on a `type` that is not lowerCamelCase `/^[a-z][A-Za-z0-9]*$/`); `actionRegistry` = empty
  - `AutomationConfigSchema` (Zod): `{ trigger: { eventType: string matching EVENT_TYPE_PATTERN }, actions: array min 1 of { order: int ≥ 0, action: looseObject { type: string } } }`, refined so `order` values are unique; `type AutomationConfig`
  - `type Registries = { events: EventRegistry; actions: ActionRegistry }`
  - `validateAutomationConfig(input: unknown, registries?: Registries): { ok: true; config: AutomationConfig } | { ok: false; issues: string[] }` — default registries are the shipped empty ones
  - `type AutomationMachineEvent = { type: "trigger.received"; event: { type: string; id: string; payload: unknown } } | { type: "action.completed" }`
  - `automationMachineTemplate` (XState `setup()` with context `{ trigger: { type: string; id: string; payload: unknown } | null }`, action `recordTrigger`)
  - `createMachineConfig(config: AutomationConfig)` → machine config, states `idle`, `action_0..action_{n-1}`, `done` (final); actions ordered by `order`
  - `createAutomationMachine(config: AutomationConfig)` = `automationMachineTemplate.createMachine(createMachineConfig(config))`
  - `getActionForState(stateName: string, config: AutomationConfig): AutomationConfig["actions"][number]["action"] | null`

- [ ] **Step 1: Write failing tests.** Tests build their own registries with a fake event `Test.Thing.Happened` (payload `z.object({ n: z.number() })`) and a fake action `noteIt` (params `z.object({ text: z.string() })`, permission `"create:automation@household"`). The shipped `eventRegistry`/`actionRegistry` are never mutated.
  - `events.test.ts`: `defineEvent` accepts `Mail.Dates.Extracted`; throws for `mail.dates.extracted`, `Mail.Dates`, `Mail.Dates.Extracted.Again`; `createEventRegistry` with two defs of the same type throws (Review Focus 5); `eventRegistry.size === 0`.
  - `actions.test.ts`: duplicate type throws (Review Focus 5); `SendEmail` throws; `actionRegistry.size === 0`.
  - `definition.test.ts` (Review Focus 4), with `valid = { trigger: { eventType: "Test.Thing.Happened" }, actions: [{ order: 0, action: { type: "noteIt", text: "hi" } }] }`:
    - `validateAutomationConfig(valid, fakeRegistries)` → `ok: true`
    - `validateAutomationConfig(valid)` (shipped empty registries) → `ok: false`, issues include `'Unknown trigger event type "Test.Thing.Happened"'` and `'Unknown action type "noteIt"'`
    - zero actions → `ok: false`; duplicate `order` → `ok: false` with an issue mentioning `order`; `{ type: "noteIt" }` with no `text` → `ok: false`; trigger `"bad"` → `ok: false`; `null` and `"x"` → `ok: false`; none of these throw.
  - `machine.test.ts`: with two actions given out of order (`order: 1` before `order: 0`), `createMachineConfig` has state keys `["idle","action_0","action_1","done"]`; `getActionForState("action_0", cfg)?.type` is the `order: 0` action; `getActionForState("done", cfg)` and `("action_9", cfg)` → `null`; a `createActor(createAutomationMachine(cfg))` started, sent `trigger.received` then `action.completed` twice ends with `snapshot.status === "done"` and `context.trigger.id` equal to the sent id; `action.completed` sent while `idle` leaves it in `idle`.
- [ ] **Step 2: Run** `npm test --workspace=@maple/schema` → new tests FAIL.
- [ ] **Step 3: Implement** per Interfaces. `validateAutomationConfig`: parse with `AutomationConfigSchema` (map Zod issues to strings); if structurally valid, check the trigger type is in `registries.events`, each action type is in `registries.actions`, and each action's fields (minus `type`) pass its `params` schema, collecting every issue. Unknown-type issue text exactly as in the test.
- [ ] **Step 4: Run** tests → PASS; typecheck and build → exit 0.
- [ ] **Step 5: `src/automations/CLAUDE.md`** — config shape and its three boundaries (API, DB, runtime); event naming `Product.Subject.Verb`; action types lowerCamelCase; registries are empty on purpose; await/condition/retry are a planned extension that adds step kinds without reshaping `{ trigger, actions[] }`; the template is static and topology comes from config; nothing runs machines yet.
- [ ] **Step 6: Commit** — `git commit -m "Add @maple/schema automations: registries, config validation, XState factory"`.

---

### Task 4: `@maple/schema` — chat message

**Files:**
- Create: `packages/schema/src/chat/{CLAUDE.md, message.ts, index.ts}`; modify `packages/schema/src/index.ts`
- Test: `packages/schema/src/chat/message.test.ts`

**Interfaces:**
- Produces: `MessageSchema { id: string(1..), authorMemberId: uuid, body: string(1..), sentAt: iso datetime string }`; `type Message`; `createMessage(input: { id: string; authorMemberId: string; body: string; sentAt: Date }): Message | null`

- [ ] **Step 1: Failing test** — `createMessage({ id: "m1", authorMemberId: PLACEHOLDER_MEMBERS[0].id, body: "  hi there \n", sentAt: new Date("2026-12-08T12:00:00Z") })` equals `{ id: "m1", authorMemberId: …, body: "hi there", sentAt: "2026-12-08T12:00:00.000Z" }`; bodies `""` and `"   \n"` → `null` (Review Focus 3); result passes `MessageSchema.parse`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; build → exit 0.
- [ ] **Step 5: `src/chat/CLAUDE.md`** — one conversation, no rooms yet; rooms later add a field; no message table (storage still open).
- [ ] **Step 6: Commit** — `git commit -m "Add @maple/schema chat message shape"`.

---

### Task 5: `@maple/identity` — provider seam and dev stand-in

**Files:**
- Create: `packages/identity/{package.json, tsconfig.json, vitest.config.ts, CLAUDE.md}`, `packages/identity/src/{index.ts, provider.ts, dev-provider.ts}`
- Test: `packages/identity/src/dev-provider.test.ts`

**Interfaces:**
- Consumes: `Session`, `Member`, `PLACEHOLDER_MEMBERS`, `permissionsForRole` from `@maple/schema`.
- Produces:
  - `interface SignInChoice { memberId: string; displayName: string; role: Role }`
  - `interface IdentityProvider { getSession(): Promise<Session | null>; signIn(options?: { memberId?: string }): Promise<Session>; signOut(): Promise<void>; listSignInChoices(): Promise<SignInChoice[]> }`
  - `type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">`
  - `class DevIdentityProvider implements IdentityProvider` with `constructor(options: { storage: KeyValueStorage; members?: readonly Member[] })` (default `PLACEHOLDER_MEMBERS`), storage key `DEV_SESSION_STORAGE_KEY = "maple.dev.memberId"`

- [ ] **Step 1: Package setup** like `@maple/schema` (deps `@maple/schema: "*"`); vitest uses a `Map`-backed fake storage, not jsdom.
- [ ] **Step 2: Failing tests:** fresh storage → `getSession()` is `null`; `listSignInChoices()` returns 5 choices in fixture order; `signIn({ memberId: kid1.id })` → session with `role: "kid"`, `permissions: ["create:message@self"]`, `householdId` of the fixture, and stores the id; a second provider on the same storage restores that session; `signOut()` → `getSession()` is `null`; `signIn({ memberId: "nope" })` rejects with `Error("Unknown member")`; `signIn()` with no id rejects; **Review Focus 2:** storage pre-set to `"not-a-member"` → `getSession()` resolves `null` and clears the key.
- [ ] **Step 3: Run** `npm test --workspace=@maple/identity` → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; typecheck, build, lint → exit 0.
- [ ] **Step 6: `CLAUDE.md`** — the seam; the dev stand-in is for local only; a real provider (Cognito or other, undecided) implements `IdentityProvider` and maps its user id to a member id through `IdentityLink`; never key on provider ids.
- [ ] **Step 7: Commit** — `git commit -m "Add @maple/identity provider seam and dev stand-in"`.

---

### Task 6: `@maple/prisma` and local Postgres

**Files:**
- Create: `docker-compose.yml`, `.env.example`, `packages/prisma/{package.json, tsconfig.json, prisma.config.ts, CLAUDE.md, prisma/schema.prisma, src/index.ts, src/seed.ts}`, `packages/prisma/prisma/migrations/**` (generated)

**Interfaces:**
- Consumes: `PLACEHOLDER_HOUSEHOLD`, `PLACEHOLDER_MEMBERS` from `@maple/schema`.
- Produces: `createPrismaClient(databaseUrl?: string): PrismaClient` (defaults to `process.env.DATABASE_URL`, throws `Error("DATABASE_URL is not set")` if absent); scripts `migrate` (`prisma migrate dev`), `seed` (`tsx src/seed.ts`), `generate`, `build` (`prisma generate && tsc`).

- [ ] **Step 1: `docker-compose.yml`** — service `postgres`, image `postgres:17`, port `"54329:5432"`, env `POSTGRES_USER=maple`, `POSTGRES_PASSWORD=maple`, `POSTGRES_DB=maple`, named volume `maple-pg`, healthcheck `pg_isready -U maple`. `.env.example`: `DATABASE_URL="postgresql://maple:maple@localhost:54329/maple"` (local-only dev credentials). Copy to `.env`.
- [ ] **Step 2: `schema.prisma`** — `generator client { provider = "prisma-client"; output = "../src/generated" }`, `datasource db { provider = "postgresql" }` (URL from `prisma.config.ts`). Models, all ids `String @id @default(uuid(7)) @db.Uuid`, timestamps `createdAt DateTime @default(now())`:
  - `enum Role { parent kid }`
  - `Household { id, name, members Member[], automations AutomationDefinition[] }`
  - `Member { id, householdId, displayName, role Role, identityLinks IdentityLink[]; @@unique([householdId, displayName]) }`
  - `IdentityLink { id, provider String, providerUserId String, memberId; @@unique([provider, providerUserId]) }`
  - `AutomationDefinition { id, householdId, name, enabled Boolean @default(false), createdByMemberId, versions AutomationVersion[] }`
  - `AutomationVersion { id, definitionId, version Int, config Json, createdAt; @@unique([definitionId, version]) }`
  - Header comment: no `Message` table on purpose (storage open, ADR 0004); `AutomationVersion` rows are immutable.
- [ ] **Step 3: `prisma.config.ts`, `src/index.ts`** — `createPrismaClient` uses `@prisma/adapter-pg` with the URL; re-export generated types. Deps: `prisma@~7.10`, `@prisma/client@~7.10`, `@prisma/adapter-pg@~7.10`, `pg`, `dotenv`, `tsx`, `@maple/schema`.
- [ ] **Step 4: Start Postgres and migrate** — `npm run db:up`, then `npm run db:migrate -- --name init`. Expected: migration created under `prisma/migrations/*_init/`, "Your database is now in sync with your schema."
- [ ] **Step 5: `src/seed.ts`** — upsert `PLACEHOLDER_HOUSEHOLD` and each of `PLACEHOLDER_MEMBERS` by fixture id (so dev sign-in ids match DB ids). Idempotent.
- [ ] **Step 6: Verify** — `npm run db:seed` twice → both exit 0; `docker compose exec postgres psql -U maple -c 'select "displayName", role from "Member" order by "displayName"'` → exactly the 5 placeholder rows. `npm run build --workspace=@maple/prisma` and `lint` → exit 0.
- [ ] **Step 7: `CLAUDE.md`** — config and operational state only; empirical data goes to Parquet later; host is a connection string (Neon later, never Neon-only features); migrations via `npm run db:migrate`.
- [ ] **Step 8: Commit** — `git add -A && git commit -m "Add @maple/prisma config schema, local Postgres and seed"` (confirm `.env` is not staged).

---

### Task 7: `@maple/web` shell — SPA, Chakra, identity, layout, menu

**Files:**
- Create: everything under `apps/web/` except the `chat/` and `automations/` domains; routes `_layout.chat.tsx` and `_layout.automations.*.tsx` render placeholders that Tasks 8–9 replace.

**Interfaces:**
- Consumes: `IdentityProvider`, `DevIdentityProvider` (`@maple/identity`); `Session`, `hasPermission` (`@maple/schema`).
- Produces (from `~/domains/identity` `index.ts`):
  - `SessionProvider({ provider, children })` — loads the session on mount; while loading shows a spinner; with no session renders `SignInPicker`
  - `useSession(): { session: Session; member: SignInChoice; members: SignInChoice[]; can(permission: string): boolean; signOut(): Promise<void>; switchTo(memberId: string): Promise<void> }` (only used under a signed-in `SessionProvider`)
  - `RequirePermission({ permission, children })` — renders children only when `can(permission)`, otherwise a short "You don't have access to this page" text
- Produces (from `~/domains/layout`): `Layout({ children })`; from `~/domains/menu`: `Sidebar()` with links "Chat" (`/chat`) and "Automations" (`/automations`, shown only when `can("read:automation@household")`).

- [ ] **Step 1: Generate with the TanStack CLI** — from `apps/`, run `npx @tanstack/cli@latest create web` choosing React, TanStack Start, npm, no add-ons, no git init (check `--help` for the non-interactive flags). Then reshape to bankql's layout: rename `src/` to `app/`, set `tanstackStart({ srcDirectory: "app", spa: { enabled: true }, prerender: { enabled: false } })`, add the `~` → `app` alias in `vite.config.ts` and `tsconfig.json` (`paths`), delete demo routes, assets and any server functions. `package.json`: name `@maple/web`, scripts `dev: vite dev --port 3000`, `build: vite build`, `start: vite preview`, `typecheck: tsc --noEmit`, `lint: eslint .`; deps add `@maple/schema`, `@maple/identity`, `@chakra-ui/react@^3`, `@emotion/react`, `next-themes`, `react-icons`, `@tanstack/react-query`, `@xyflow/react`. Remove any Tailwind the CLI added.
- [ ] **Step 2: `__root.tsx`** — providers outermost first: `ChakraProvider value={defaultSystem}` (with `ColorModeProvider` from `~/lib/colorMode.tsx`), `QueryClientProvider`, `SessionProvider provider={devProvider}` where `devProvider = new DevIdentityProvider({ storage: window.localStorage })` is created once in `app/lib/identity.ts`.
- [ ] **Step 3: Identity domain** — files per the file map. `SignInPicker`: heading "Who's using Maple?" and one button per `listSignInChoices()` entry showing display name and role. `SignedInAs`: toolbar menu showing the current member's name, listing others to switch to, and "Sign out".
- [ ] **Step 4: Layout and menu domains** — `Layout`: full-height column with a toolbar (menu toggle, app name "Maple", `ColorModeButton`, `SignedInAs`) and a row of `Sidebar` + scrollable content. `_layout.tsx` wraps `<Outlet />` in `Layout`. `_layout.index.tsx` redirects to `/chat`.
- [ ] **Step 5: Domain docs** — `app/domains/CLAUDE.md` (the domain rule, folder shape `CLAUDE.md`/`hooks/`/`ui/`/`api/`, public exports via `index.ts`); a `CLAUDE.md` per domain; `apps/web/CLAUDE.md` (dev commands, file layout, provider stack, SPA-only, UI guidelines from Global Constraints).
- [ ] **Step 6: Verify** — `npm run typecheck`, `npm run lint`, `npm run build` (each `--workspace=@maple/web`) → exit 0. `npm run dev` from root, open `http://localhost:3000`: the sign-in picker lists the 5 placeholder members; picking "Kid 1" lands on `/chat` with no "Automations" link; switching to "Parent A" shows it.
- [ ] **Step 7: Commit** — `git commit -m "Add @maple/web SPA shell with dev sign-in, layout and menu"`.

---

### Task 8: Chat domain

**Files:**
- Create: `apps/web/app/domains/chat/{CLAUDE.md, index.ts, hooks/useConversation.ts, ui/ChatPage.tsx, ui/MessageList.tsx, ui/Composer.tsx}`; modify `apps/web/app/routes/_layout.chat.tsx`

**Interfaces:**
- Consumes: `createMessage`, `Message` (`@maple/schema`); `useSession` (`~/domains/identity`).
- Produces: `useConversation(): { messages: Message[]; send(body: string): boolean }` — in-memory (`useState`), `send` returns `false` and appends nothing when `createMessage` returns `null` or the session lacks `create:message@self`; ids from `crypto.randomUUID()`. `ChatPage` is the default export from `index.ts`.

- [ ] **Step 1: Implement** the hook and UI. `MessageList`: an empty state "No messages yet. Say hello." and, per message, the author's display name (look up in `useSession().members`; unknown id → "Someone"), time, body. `Composer`: a textarea and a "Send" button; Enter sends, Shift+Enter adds a newline; the button is disabled while the trimmed text is empty; the field clears after a successful send.
- [ ] **Step 2: Wire the route** — `_layout.chat.tsx` renders `ChatPage`.
- [ ] **Step 3: Verify** — typecheck, lint, build → exit 0. In the browser as "Kid 1": the empty state shows; sending "  hello  " shows "hello" under "Kid 1"; whitespace-only input keeps Send disabled; switching to "Parent A" and sending shows that name. No reply appears.
- [ ] **Step 4: Commit** — `git commit -m "Add chat domain: one conversation, in-memory, no replies"`.

---

### Task 9: Automations domain — list and new-automation canvas

**Files:**
- Create: `apps/web/app/domains/automations/**` per the file map; modify `apps/web/app/routes/_layout.automations.index.tsx`, `_layout.automations.new.tsx`

**Interfaces:**
- Consumes: `eventRegistry`, `actionRegistry`, `validateAutomationConfig`, `AutomationConfig` (`@maple/schema`); `useSession`, `RequirePermission` (`~/domains/identity`).
- Produces:
  - `listAutomations(): Promise<AutomationSummary[]>` returning `[]`, with `type AutomationSummary = { id: string; name: string; enabled: boolean }`
  - `createAutomation(input: { name: string; config: AutomationConfig }): Promise<never>` — rejects with `Error("Saving automations is not available yet")`
  - `useAutomations()` — TanStack Query `useQuery({ queryKey: ["automations"], queryFn: listAutomations })`
  - `useAutomationDraft(): { name: string; setName(v: string): void; triggerEventType: string | null; setTrigger(type: string): void; actions: { order: number; action: { type: string } & Record<string, unknown> }[]; addAction(type: string): void; validation: ReturnType<typeof validateAutomationConfig>; canSave: boolean }` — `canSave` is `name.trim() !== "" && validation.ok`; validation runs on `{ trigger: { eventType: triggerEventType ?? "" }, actions }`
  - Pages `AutomationsPage`, `AutomationBuilder` as `index.ts` exports.

- [ ] **Step 1: List page** — inside `RequirePermission permission="read:automation@household"`: heading "Automations"; `useAutomations()`; with `[]` an empty state "No automations yet"; a "New automation" button linking to `/automations/new`, rendered only when `can("create:automation@household")`.
- [ ] **Step 2: Canvas** — inside `RequirePermission permission="create:automation@household"`: a name `Input`; a `ReactFlow` (with `@xyflow/react/dist/style.css`, `colorMode` following Chakra's) showing a `TriggerNode` labelled "Choose a trigger" (or the chosen type) and an `ActionNode` per draft action, laid out top to bottom, plus an "Add action" button node after the last one; clicking the trigger or "Add action" opens `PickerPanel` (a Chakra `Drawer` on the right) listing `eventRegistry` or `actionRegistry` entries (type + description) as selectable items. With an empty registry the panel shows exactly "No triggers defined yet" or "No actions defined yet". A "Save" button, disabled unless `canSave`; on click it calls `createAutomation` and shows the error with a toaster. A "Cancel" link back to `/automations`.
- [ ] **Step 3: Verify** — typecheck, lint, build → exit 0. Browser as "Parent A": `/automations` shows "No automations yet" and "New automation"; the canvas opens; clicking the trigger shows "No triggers defined yet"; "Add action" shows "No actions defined yet"; Save is disabled even with a name typed. As "Kid 1": `/automations` shows the no-access text.
- [ ] **Step 4: Commit** — `git commit -m "Add automations domain: empty list and new-automation canvas"`.

---

### Task 10: Rules, README and end-to-end check

**Files:**
- Create: `.claude/rules/start-here.md`, `README.md`

- [ ] **Step 1: `.claude/rules/start-here.md`** — written fresh in bankql's spirit: start every session by exploring `packages/schema`; what it drives (permissions → UI gating and future API checks; automation registries → builder pickers and validation; member fixture → dev sign-in and seed); the permission grammar and scope order; event naming; "never key on provider ids"; the domain rule for `apps/web`; refer to the earlier employer codebase only as "Prior Art".
- [ ] **Step 2: `README.md`** — one paragraph on what this is (household assistant platform; see `docs/strategy/vision.md`); requirements (Node 24, Docker); run: `npm ci`, `cp .env.example .env`, `npm run db:up`, `npm run db:migrate`, `npm run db:seed`, `npm run dev` → `http://localhost:3000`; workspace commands; layout table of the four workspaces; license line only if a LICENSE exists (none yet: say "License: TBD").
- [ ] **Step 3: Clean-install check** — `rm -rf node_modules */*/node_modules && npm ci`, then from root `npm run lint && npm run typecheck && npm run test && npm run build` → all exit 0.
- [ ] **Step 4: Content checks** — `git grep -niE "auto[b]ooks|\bh[u]b\b|fi-pr[o]duct" -- . ':!docs/strategy' ':!docs/architecture'` → no matches (the brackets keep this plan from matching itself); `git status` shows no `.env`.
- [ ] **Step 5: Browser walkthrough** — repeat the checks from Tasks 7–9 once more against `npm run dev`, with no console errors.
- [ ] **Step 6: Commit** — `git commit -m "Add start-here rule and README"`.
