# Automation Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An automation can post a card to a chat room, as itself, written with placeholders that use the trigger's data and earlier steps' results; the first two actions are "Post a message" and "Get the day's appointments".

**Architecture:** Placeholders, step names, the save check and the card format are pure code in `@maple/schema`. The runner fills each step's params just before it runs and gives actions a `household` interface (post a message, list appointments) that it implements with `@maple/chat` and `@maple/prisma`. An automation gets its own `Principal` (kind `automation`), which joins the room it posts to when it is saved. The web app renders cards in chat and gets step names, an "Insert a result" menu, a room picker and a card editor in the builder.

**Tech Stack:** TypeScript, Zod 4 (`z.toJSONSchema`, `.meta()`), Prisma 7 / Postgres 18, Lambda durable functions, React 19, Chakra UI v3, TanStack Query 5, Vitest, AWS CDK.

**Spec:** `docs/superpowers/specs/2026-12-18-automation-cards-design.md`. Where its "As built" section and this plan disagree, such as the reactor's S3 access in Task 7, "As built" is right.

**Stack, bottom to top:** this document and the spec; step results in the schema (Tasks 1 and 2); automations as chat authors, with cards (3 and 4); the runner and the two actions, not installed (5 to 7); the builder's package (9); cards in chat (8); the builder's screens, and installing the actions (9).

## Global Constraints

- No `unknown` or `any` in new code; never add to `eslint-suppressions.json` or disable the rule in a comment.
- `@maple/schema` stays pure TypeScript and Zod: no React, Prisma or AWS SDK. Rebuild it (`npm run build -w @maple/schema`) after changing exports.
- Placeholder syntax is only `{{path}}`, `{{#each path}}…{{/each}}`, and `this` / `this.<field>` inside `#each`. Paths are dot-separated names; no indexing, no expressions, no `#if`.
- Chat events are stored for good: `card` is only added to `Chat.Message.Posted`'s data; old events parse unchanged.
- Migrations only add (nullable columns, a new enum value, backfill), so the previous release keeps working.
- Placeholder members only in fixtures and examples. "Prior Art", never its real name.
- Worktrees have no root `.env`: run checks per package (`npm run test|typecheck|lint -w <pkg>`); build dependency packages first when a typecheck can't see new exports.
- Don't run prettier on the repo.
- Automations are create-only today (`POST /v1/automations`; no edit route). "Leave the room when a saved version no longer posts there" therefore has no code path yet: the join happens on create, and the leave rule is written into `apps/functions/src/automations/CLAUDE.md` for when editing arrives.

## Review Focus

- An automation saved before this change (no step names, no `createdById` on its version, no principal until the backfill runs) still validates and runs exactly as before. Tests: Task 2 "accepts a config with no step names", Task 5 "runs an old config unchanged".
- A retried "Post a message" step posts once: same `idempotencyKey` gives the same `clientId`, and the fold keeps one. Test: Task 5 "a retried post reuses its clientId".
- A placeholder in a non-string param (a number, an enum) is refused at save with the param's own message, never filled. Test: Task 2 "a placeholder in a number param is refused".
- Family text with Markdown characters or newlines shows as typed and never splits a list item. Tests: Task 1 "escapes values in a Markdown param", "a newline in a value inside a list template becomes a space".
- A household with no time zone: "Get the day's appointments" fails with a clear message rather than returning an empty day. Test: Task 6 "fails when the household has no time zone".

---

### Task 1: Placeholders: parse and fill

**Files:**
- Create: `packages/schema/src/automations/placeholders.ts`
- Test: `packages/schema/src/automations/placeholders.test.ts`
- Modify: `packages/schema/src/automations/index.ts` (export it)

**Interfaces:**
- Produces:
  - `type PlaceholderNode = { kind: "text"; text: string } | { kind: "value"; path: string[] } | { kind: "each"; path: string[]; body: PlaceholderNode[] }`
  - `parseTemplate(text: string): PlaceholderNode[]`: throws `PlaceholderSyntaxError` (message names the problem, e.g. `Unclosed {{#each forecast.items}}`, `{{/each}} without {{#each}}`, `Empty placeholder {{}}`, `"forecast..x" is not a path`).
  - `templatePaths(text: string): { path: string[]; inEach: string[][] }[]`: every `{{…}}` with the `#each` paths around it, for the save check.
  - `type ResultValue = string | number | boolean | null | ResultValue[] | { [key: string]: ResultValue }`
  - `type PlaceholderScope = Record<string, ResultValue>` (keys: `trigger` and step names)
  - `fillTemplate(text: string, scope: PlaceholderScope, options: { markdown: boolean; listItems: boolean }): string`: throws `PlaceholderError` naming the placeholder (`{{forecast.summry}} has no value`, `{{appointments.items}} is a list: use {{#each}}`).
  - `fillParams<P extends Record<string, ResultValue>>(params: P, scope: PlaceholderScope, schema: z.ZodType): P`: fills every string, recursing into objects and arrays (the card's blocks), walking `z.toJSONSchema(schema, { io: "input" })` alongside the values. A string's `.meta({ format })` decides how it is filled: `"markdown"` escapes inserted values; `"markdownList"` escapes them and sets `listItems`; anything else is raw. In a union of objects, take the branch whose `type` const equals the value's `type` (a card's heading and text blocks both have `text`, but only one is Markdown).
- Consumes: `escapeMarkdown(text: string): string` from Task 3. **Order:** write `escapeMarkdown` in `packages/schema/src/chat/markdown.ts` as the first step of this task (Task 3 then just uses it). It backslash-escapes `\ * _ ` [ ] ( ) # + - . ! > | ~ <` per the chat Markdown subset in that file.

- [ ] **Step 1: Write the failing tests** (in `placeholders.test.ts`, plus `escapeMarkdown` cases in `markdown.test.ts`)

```ts
const scope = { trigger: { time: "2026-12-18T12:00:00Z" }, forecast: { summary: "Sunny", high: 41 }, appointments: { count: 2, items: [{ title: "*Dentist*", time: "9:00 AM" }, { title: "Swim\nlesson", time: "4:00 PM" }] }, tags: { list: ["a", "b"] } };
it("fills a value", () => expect(fillTemplate("Good morning! {{forecast.summary}}, high {{forecast.high}}", scope, plain)).toBe("Good morning! Sunny, high 41"));
it("repeats an each block", () => expect(fillTemplate("{{#each appointments.items}}{{this.time}} {{this.title}};{{/each}}", scope, plain)).toBe("9:00 AM *Dentist*;4:00 PM Swim\nlesson;"));
it("uses this for a list of strings", () => expect(fillTemplate("{{#each tags.list}}[{{this}}]{{/each}}", scope, plain)).toBe("[a][b]"));
it("renders nothing for an empty list", ...);           // items: [] → ""
it("nests each blocks", ...);
it("escapes values in a Markdown param", () => expect(fillTemplate("{{#each appointments.items}}{{this.title}}{{/each}}", scope, { markdown: true, listItems: false })).toContain("\\*Dentist\\*"));
it("does not escape the template's own text", ...);     // "**Today**" stays bold
it("a newline in a value inside a list template becomes a space", () => expect(fillTemplate("{{#each appointments.items}}{{this.title}}\n{{/each}}", scope, { markdown: false, listItems: true })).toBe("*Dentist*\nSwim lesson\n"));
it("throws on a missing value", () => expect(() => fillTemplate("{{forecast.summry}}", scope, plain)).toThrow("{{forecast.summry}} has no value"));
it("throws on null, an object, or a list outside each", ...);
it("throws a syntax error on an unclosed each", ...);
it("leaves text without placeholders untouched", ...);   // including a lone "{" and "}}"
it("fillParams fills nested blocks and keeps non-strings", ...);
it("fillParams picks the union branch by type: a heading's text is raw, a text block's is escaped", ...);
it("fillParams treats markdownList as escaped, with newlines in values as spaces", ...);
it("nests over a list inside an item: {{#each a.items}}{{#each this.people}}{{this}}{{/each}}{{/each}}", ...);
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -w @maple/schema -- placeholders markdown`
Expected: FAIL, `Failed to resolve import "./placeholders.js"` and `escapeMarkdown is not exported`.

- [ ] **Step 3: Implement `escapeMarkdown`, then `placeholders.ts`**

A small hand-written scanner over `{{` / `}}` (no regex-based nesting, no dependencies). Numbers print with `String(n)`.

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -w @maple/schema -- placeholders markdown`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/schema/src/automations/placeholders* packages/schema/src/automations/index.ts packages/schema/src/chat/markdown*
git commit -m "feat(schema): placeholders for step results"
```

---

### Task 2: Step names and the save check

**Files:**
- Create: `packages/schema/src/automations/results.ts` (which results a step can use, from schemas)
- Modify: `packages/schema/src/automations/definition.ts`
- Test: `packages/schema/src/automations/results.test.ts`, `packages/schema/src/automations/definition.test.ts`
- Modify: `packages/schema/src/automations/test-fixtures.ts` (a fixture action with an `output` that has a string, a number and a list of objects; one with a Markdown param)
- Modify: `packages/schema/src/automations/CLAUDE.md` (config shape gains `name`; placeholders section)

**Interfaces:**
- Consumes: `parseTemplate`, `templatePaths`, `PlaceholderSyntaxError` (Task 1).
- Produces:
  - Config entry `{ order: number; name?: string; action }`. `STEP_NAME_PATTERN = /^[a-z][A-Za-z0-9]*$/`; `"trigger"` is reserved.
  - `type ResultField = { path: string[]; label: string; kind: "value" | "list"; items?: ResultField[] }` (`items` for a list of objects; a list of strings has `items: []`). Labels come from each property's `.meta({ title })`, else the key.
  - `resultFields(schema: z.ZodType): ResultField[]`: walked from `z.toJSONSchema(schema, { io: "output" })`. Nested objects flatten to dotted paths.
  - `type AvailableResults = { name: string; label: string; fields: ResultField[] }[]`: `availableResults(config: AutomationConfig, registries: Registries, order: number): AvailableResults`: the trigger (`name: "trigger"`, its event's `data` plus `time`) and every earlier step that has a name and an action with an `output`, in order. Used by the save check and the builder.
  - `validateAutomationConfig` additionally reports, per step:
    - `Step names must be unique` / `Step name "x" must be lowerCamelCase` / `"trigger" is not a step name`;
    - for every string param, a syntax error from `parseTemplate`, and for each path: `Action at order 2 (postMessage): text: {{forecast.sumary}} isn't a result of an earlier step`, `… {{x}} is a list: use {{#each}}`, `… {{#each x}} needs a list`.
  - Placeholders are only checked in params whose schema is a string (or, for the card, strings inside it). A number or enum param holding `{{…}}` fails on its own schema, unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
// results.test.ts
it("lists a schema's fields with titles and lists", () => expect(resultFields(fixtureOutput)).toEqual([{ path: ["summary"], label: "Summary", kind: "value" }, { path: ["high"], label: "high", kind: "value" }, { path: ["items"], label: "Items", kind: "list", items: [{ path: ["title"], label: "Title", kind: "value" }] }]));
it("availableResults has the trigger and only earlier named steps", ...);
// definition.test.ts
it("accepts a config with no step names", ...);           // an existing fixture config, unchanged, validates ok
it("keeps step names in the parsed config", ...);
it("refuses duplicate, badly cased and reserved step names", ...);
it("accepts a placeholder for an earlier step's result", ...);
it("refuses a placeholder for a later step, the same step, or an unnamed one", ...);
it("refuses a misspelled field with the step and param in the message", () => expect(issues).toContain("Action at order 1 (fixtureMarkdown): text: {{forecast.sumary}} isn't a result of an earlier step"));
it("refuses a list used as a value, and each over a value", ...);
it("checks paths inside each against the list's items", ...);  // {{#each fx.items}}{{this.title}}{{/each}} ok; {{this.nope}} refused
it("a placeholder in a number param is refused", ...);   // its own schema's message
it("reports a template syntax error", ...);
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -w @maple/schema -- results definition`
Expected: FAIL (missing module; new cases fail).

- [ ] **Step 3: Implement `results.ts`, then extend `definition.ts`**

`ActionEntrySchema` and `AutomationConfigSchema` gain `name: z.string().regex(STEP_NAME_PATTERN).refine(n => n !== "trigger").optional()`. The placeholder check runs after params parse, on the parsed params, walking string leaves.

- [ ] **Step 4: Run the package's whole suite**

Run: `npm test -w @maple/schema && npm run typecheck -w @maple/schema && npm run lint -w @maple/schema`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(schema): step names and checking placeholders at save"
```

---

### Task 3: Cards in chat

**Files:**
- Create: `packages/schema/src/chat/card.ts`, `packages/schema/src/chat/card.test.ts`
- Modify: `packages/schema/src/chat/events.ts` (`MessagePostedDataSchema.card`), `messages.ts` (`ChatMessage.card`, fold carries it), `index.ts`, `messages.test.ts`, `packages/schema/src/chat/CLAUDE.md`
- Modify: every place that builds a `ChatMessage` literal and no longer typechecks (check `@maple/web`, `@maple/agents`, `@maple/functions`)
- Modify: `packages/chat/src/save.ts` (an agent's or automation's `card` is kept; a person's is dropped, like `agentVersionId`)

**Interfaces:**
- Produces:
  - `CardBlockSchema` (discriminated on `type`): `heading { text: 1..200 }`, `text { text: 1..4000, Markdown }`, `facts { facts: { label: 1..100, value: 1..500 }[] 1..20 }`, `list { items: string(1..1000)[] 0..50 }`, `divider {}`.
  - `CardSchema = z.object({ v: z.literal(1), blocks: z.array(CardBlockSchema).min(1).max(50) })`, refined so `JSON.stringify(card).length <= 16000`. `type Card`.
  - `MessagePostedDataSchema` gains `card: CardSchema.optional()`; `ChatMessage` gains `card: Card | null`.
- Consumes: `escapeMarkdown` (written in Task 1).

- [ ] **Step 1: Write the failing tests**

```ts
it("parses each block type", ...);
it("refuses an empty card, an unknown block and one over 16,000 characters", ...);
it("an old message with no card parses and folds with card null", ...);
it("the fold carries a card", ...);
it("a person's post drops a card; an automation's keeps it", ...);   // packages/chat, save
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -w @maple/schema -- card messages`
Expected: FAIL (missing module).

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run them to see them pass**

Run: `npm test -w @maple/schema && npm run build -w @maple/schema && npm test -w @maple/chat`, then typecheck `@maple/chat`, `@maple/agents`, `@maple/functions` and `@maple/web`
Expected: PASS (the `@maple/chat` save test needs Task 4's `automation` kind; write it in this task with `kind: "agent"` and add the automation case in Task 4).

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(schema): cards on chat messages"
```

---

### Task 4: The automation as a chat author

**Files:**
- Modify: `packages/prisma/prisma/schema.prisma`: `enum PrincipalKind { member agent automation }`; `AutomationDefinition.principalId String? @unique @db.Uuid` with relation `principal Principal? @relation("AutomationPrincipal", …)`; `AutomationVersion.createdById String? @db.Uuid` with relation to `Principal`.
- Create: **two** migrations, because Postgres can't use a new enum value in the transaction that adds it: first `<timestamp>_automation_principal_kind` (only `ALTER TYPE "PrincipalKind" ADD VALUE 'automation'`), then `<timestamp>_automation_principals` (the columns and the backfill; via `npx prisma migrate dev --name automation_principals` in `packages/prisma`, then add the backfill by hand). Backfill: for each definition without one, insert a `Principal` (kind `automation`, its household) and set `principalId`. Nullable on purpose: the previous release doesn't write it.
- Create: `packages/prisma/src/automations.ts`: `createAutomation(tx, { householdId, name, createdById, config, roomIds }): Promise<AutomationDefinition & { versions }>`: principal, definition (with `principalId`), version 1 (with `createdById`), and a `RoomMember` row per room id, in one transaction. Export it.
- Modify: `packages/schema/src/identity/` `PrincipalKindSchema` gains `"automation"`.
- Modify: `packages/chat/src/rooms.ts` `toRoom`: an automation member's `displayName` is its definition's `name` (select `principal.automation.name`).
- Modify: `apps/functions/src/automations/automations.ts` `saveAutomation`: use `createAutomation` with `roomIds: []` (Task 6 fills it in, once the post action exists).
- Modify: `packages/chat/src/save.ts`: an automation's `card` is kept, like an agent's; test it.
- Modify: `packages/prisma/CLAUDE.md` (principals now include automations; the removed-person rule: "Their automations keep running, but a step that posts fails").
- Test: `packages/prisma/src/automations.int.test.ts`, `packages/schema/src/chat/rooms.test.ts`, `apps/functions/src/automations/routes.int.test.ts`

**Interfaces:**
- Produces: `AutomationDefinition.principalId`, `AutomationVersion.createdById`; `createAutomation`; `PrincipalKind` includes `"automation"`.

- [ ] **Step 1: Write the failing tests**

```ts
// rooms.test.ts (schema)
it("an automation never answers and is never asked", ...);           // agentsToAnswer ignores kind automation
it("an automation reads a public room only with a row", ...);        // canReadRoom like an agent
it("an automation's read marker never counts as seen", ...);
// automations.int.test.ts (prisma)
it("createAutomation makes a principal, the definition, version 1 with its author, and joins the rooms", ...);
// routes.int.test.ts (functions)
it("a saved automation has its own principal, and its version names who saved it", ...);
// packages/chat chat.int.test.ts
it("the room's member list names a joined automation, by its current name", ...);
it("the backfill gives an existing definition a principal", ...);   // run the migration's backfill SQL against a definition without one
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm run db:up && npm test -w @maple/schema -- rooms && npm run test -w @maple/prisma && npm run test -w @maple/functions -- automations`
Expected: FAIL (no `automation` kind, no `createAutomation`). If the int tests need `DATABASE_URL`, set it inline from `docker-compose.yml`'s defaults; never print `.env`.

- [ ] **Step 3: Implement the schema change, migration with backfill, `createAutomation`, and the API change**

- [ ] **Step 4: Run them to see them pass**, plus typecheck and lint for `@maple/prisma`, `@maple/chat`, `@maple/functions`, `@maple/schema`.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat: automations post in chat as themselves"
```

---

### Task 5: The runner fills placeholders and gives actions the household

**Files:**
- Modify: `packages/schema/src/automations/actions.ts`: `ActionContext` gains `household: HouseholdAccess`.
- Create: `packages/schema/src/automations/household.ts`:

```ts
export type AppointmentSummary = { title: string; time: string; location: string; people: string[] };
export type HouseholdAccess = {
  householdId: string;
  /** The household's IANA zone; null when it has not said. */
  timeZone(): Promise<string | null>;
  /** Posts as the automation; a retry with the same key posts once. Throws when the version's author may no longer post. */
  postMessage(roomId: string, message: { body: string; card?: Card }, idempotencyKey: string): Promise<{ messageId: string }>;
  /** Confirmed and tentative, on the household's clock, sorted by start; all-day first. */
  listAppointments(day: string /* YYYY-MM-DD */): Promise<AppointmentSummary[]>;
};
```

- Move: `agendaWindow` from `apps/functions/src/calendar/calendar.ts` to `packages/schema/src/calendar/agenda.ts` (pure), with its tests; the API imports it from there.
- Create: `apps/durable-functions/src/household/access.ts`: `createHouseholdAccess(deps: { prisma: PrismaClient; files: FileStore }, input: ReactorInput): HouseholdAccess`.
  - `postMessage`: load the definition's `principalId` and the version's author (`version.createdById ?? definition.createdById`) with `findMember`; refuse with `Error("<name> can no longer post messages, so this automation can't either")` if removed or lacking `create:message@self` (`hasPermission`). Then `@maple/chat`'s `postMessage(deps, { id: principalId, kind: "automation", householdId }, roomId, { body, card, parentId: null, clientId })`, where `clientId` is a UUID v5 of `idempotencyKey` (namespace: a fixed UUID constant in this file; `node:crypto` sha1). A definition with no `principalId` (backfill not run) throws `This automation has no chat identity yet`.
  - `listAppointments`: `listAppointments` from `@maple/prisma` for day±2, `agendaWindow`, `calendarMembers` for names; `location` is `""` when there is none (a null would fail the message that uses it); `time` is `All day` or `h:mm AM` in the household zone via `Intl.DateTimeFormat("en-US")`.
- Create: `apps/durable-functions/src/household/memory.ts`: `createMemoryHouseholdAccess()` for tests, recording posts and returning set appointments.
- Modify: `apps/durable-functions/src/reactor.ts`:
  - `ReactorDeps` gains `household(input: ReactorInput): HouseholdAccess`.
  - Keep `outputs: Record<string, ResultValue>` by step name, and `scope = { trigger: { ...event.data, time: event.time }, ...outputs }`.
  - Inside the existing `ctx.step(stepName, …)` callback: `fillParams(params, scope, def.params)`, then `def.params.parse(filled)`, then `def.run(parsed, { event, idempotencyKey, household })`. A fill or parse error fails the action with its message. `wait` is unchanged.
  - Rebuilding `outputs` on replay: outputs come from each step's saved result, so a resumed run sees the same scope.
- Modify: `apps/durable-functions/src/adapters/aws-durable/reactor-deps.ts` (wire `createHouseholdAccess` with the Prisma client from `config.ts` and the datasets `files`), `src/local.ts` (memory version), `test-entries.ts` if its stubs need the new context.
- Test: `apps/durable-functions/src/reactor.test.ts`, `apps/durable-functions/src/household/access.int.test.ts`, `packages/schema/src/calendar/agenda.test.ts` (moved)

**Interfaces:**
- Consumes: `fillParams`, `ResultValue` (Task 1); step `name` (Task 2); `Card` (Task 3); `principalId`, `createdById` (Task 4).
- Produces: `HouseholdAccess`, `AppointmentSummary` (for Task 6); `ReactorDeps.household`.

- [ ] **Step 1: Write the failing tests**

```ts
// reactor.test.ts
it("fills a step's params from an earlier step's result", ...);   // fixture output → recorded post body "Sunny today"
it("fills from the trigger's data", ...);
it("fails the action, naming the placeholder, when a value is missing", ...);   // run status failed, ACTION_FINISHED error has "{{x.y}} has no value"
it("fails the action when a filled value breaks the params schema", ...);       // over a max length
it("runs an old config unchanged", ...);                         // no names, no placeholders
// access.int.test.ts
it("posts as the automation with the card", ...);
it("a retried post reuses its clientId", ...);                   // two calls, one key → fold shows one message
it("refuses when the version's author was removed", ...);
it("refuses when the author lost create:message@self", ...);
it("still posts after the author left the room", ...);           // announcement rule
it("falls back to the definition's creator for an old version", ...);
it("lists the day's appointments with times in the household zone", ...);
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -w @maple/durable-functions -- reactor && npm run test:int -w @maple/durable-functions -- access` (check `package.json` for the int script name)
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run the runner's suites, typecheck and lint; rerun `@maple/functions` calendar tests after the move.**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(runner): fill step results and give actions the household"
```

---

### Task 6: The two actions

**Files:**
- Create: `packages/library/src/chat/post-message.ts`, `packages/library/src/chat/index.ts` (`chat: Library`), tests beside them
- Create: `packages/library/src/calendar/get-appointments.ts`, test
- Modify: `packages/library/src/calendar/index.ts` (the library holds `getAppointments`; `appointmentConfirmed` stays exported but out of the library's `events` until change 2), `packages/library/src/index.ts` (`libraries = [core, weather, calendar, chat]`), `packages/library/CLAUDE.md`
- Modify: `apps/functions/src/automations/automations.ts` `saveAutomation`: `roomIds` are the distinct `room` params of every `postMessage` step. Before saving, load each room and refuse with `VALIDATION_ERROR` (`path: "config"`, message `Action at order N (postMessage): you can't post in that room`) unless `canReadRoom(room, caller)`; a room that doesn't exist, or is another household's, gets the same message. `assertMayUse` already covers `create:message@self`.
- Modify: `apps/functions/src/automations/CLAUDE.md` (joins on create; the leave-on-edit rule for when editing exists)
- Test: `apps/functions/src/automations/routes.int.test.ts`

**Interfaces:**
- Consumes: `HouseholdAccess`, `AppointmentSummary` (Task 5); `CardSchema` (Task 3).
- Produces:
  - `postMessage`: label "Post a message"; permission `create:message@self`; params:
    - `room: z.uuid().meta({ title: "Room", format: "room" })`
    - `text: z.string().trim().min(1).max(16000).meta({ title: "Message", format: "markdown", description: "Shown in notifications, and as the message when there's no card." })`
    - `card: CardParamsSchema.optional().meta({ title: "Card", format: "card" })`, where `CardParamsSchema` is `CardSchema` with the list block as `{ type: "list", items: z.string().meta({ format: "markdownList" }) }` (one template). The `text` block's text has `format: "markdown"`; `heading` and `facts` strings are plain, so they have no format.
    - run: split each filled list template on newlines (dropping blank lines) into `items`, parse with `CardSchema`, `ctx.household.postMessage(room, { body: text, card }, ctx.idempotencyKey)`.
    - output `{ messageId: z.uuid() }`.
  - `getAppointments`: label "Get the day's appointments"; permission `read:calendar@household`; params `day: z.enum(["today", "tomorrow"]).default("today").meta({ title: "Day" })`; output `{ date: string (YYYY-MM-DD, title "Date"), count: number (title "How many"), items: AppointmentSummary[] }` with titles on each field. `day` is counted from `ctx.event.time` on the household's clock, so a retried or late run still means the same day. Fails with `Set the household's time zone first` when `timeZone()` gives null.

- [ ] **Step 1: Write the failing tests**

```ts
it("posts the filled text and card, splitting the list template into items", ...);   // memory household
it("drops blank lines from a list", ...);
it("refuses a card that is too big after filling", ...);
it("returns today's appointments on the household clock", ...);
it("tomorrow is the next local day across a DST change", ...);
it("fails when the household has no time zone", ...);
it("counts the day from the event's time, not the clock", ...);
// routes.int.test.ts (functions)
it("saving a post step joins the automation to the room", ...);
it("refuses a private room the saver can't read, and another household's room", ...);
it("refuses without create:message@self", ...);
// index.test.ts (library)
it("the shipped registries include both actions and no calendar trigger", ...);      // index.test.ts
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -w @maple/library && npm test -w @maple/functions -- automations`
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run `@maple/library`'s suite, typecheck, lint; rerun `@maple/schema` and `@maple/durable-functions` tests (registries changed).**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(library): post a message and get the day's appointments"
```

---

### Task 7: The runner's permissions in infra

**Files:**
- Modify: `packages/infra/lib/runner-stack.ts`: the reactor gets `s3:GetObject` and `s3:PutObject` on `datasets.arnForObjects(\`${CHAT_EVENTS_PREFIX}*\`)` and `s3:ListBucket` on the bucket limited to that prefix (match how `api-stack.ts` does it for the chat Lambda), and it already has `DATASETS_BUCKET` and the database URL (check; add `DATABASE_URL_PARAMETER` if the reactor doesn't have it).
- Test: `packages/infra/test/runner-stack.test.ts`

- [ ] **Step 1: Write the failing test**: the reactor's policy allows Get and Put on the chat prefix and nothing wider.
- [ ] **Step 2: Run it**: `npm test -w @maple/infra -- runner`; Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it**: Expected: PASS; also `npx cdk synth` from `packages/infra` if it runs without AWS credentials (it doesn't deploy; never `cdk deploy`).
- [ ] **Step 5: Commit** `feat(infra): the reactor may post chat messages`

---

### Task 8: Cards and automation authors in the chat screen

**Files:**
- Create: `apps/web/app/domains/chat/ui/MessageCard.tsx` (+ test): Chakra `Card.Root`; heading → `Heading size="sm"`; text → the existing `MessageText` Markdown renderer; facts → `DataList`; list → `List.Root` with each item through `MessageText`; divider → `Separator`.
- Modify: `MessageItem.tsx`: when `message.card`, render `MessageCard` instead of the body text (the body stays for notifications and the room list).
- Modify: `MessageByline.tsx`: an author of kind `automation` shows the lightning-bolt icon the Automations nav uses, the name, and a `Badge` "Automation".
- Modify: `apps/web/app/domains/chat/index.ts`: export `useRooms(): { rooms: Room[]; isPending: boolean }` (rooms the person can read, from the chat store) for the builder's room picker.
- Test: `MessageCard.test.tsx`, `RoomPage.test.tsx` (a message with a card renders its blocks; the byline says "Automation").

- [ ] **Step 1: Write the failing tests.**
- [ ] **Step 2: Run** `npm test -w @maple/web -- MessageCard RoomPage`; Expected: FAIL.
- [ ] **Step 3: Implement** with Chakra v3 semantic tokens; no raw colors.
- [ ] **Step 4: Run** the web suite, typecheck, lint.
- [ ] **Step 5: Commit** `feat(web): show cards and automation authors in chat`

---

### Task 9: The builder: step names, results, room and card

**Files:**
- Modify: `packages/automations/src/settingsFields.ts`: new `input` kinds from `.meta().format`: `"room"`, `"markdown"` and `"markdownList"` (a textarea), `"card"`. Test in `settingsFields.test.ts`.
- Modify: `packages/automations/src/useAutomationDraft.ts`: each action gets a `name` when added: the action type with a trailing `Get`/`Post` stripped and lower-camel (`getForecast` → `forecast`, `getAppointments` → `appointments`, `postMessage` → `message`), with `2`, `3`… when taken. Renaming a step rewrites `{{old.` to `{{new.` (and `{{#each old.` to `{{#each new.`) in later steps' strings. Export `availableResults` through from `@maple/schema` for the UI. Tests.
- Create: `apps/web/app/domains/automations/ui/InsertResultMenu.tsx`: Chakra `Menu` listing `availableResults(...)` grouped by step label; a value inserts `{{name.path}}` at the cursor; a list offers "Repeat for each…" which inserts `{{#each name.path}}{{/each}}` with the cursor inside, and inside an each the list's item fields insert `{{this.field}}`.
- Create: `apps/web/app/domains/automations/ui/RoomInput.tsx` (select from `useRooms()` of the chat domain), `CardEditor.tsx` (add, remove, move up/down; one small form per block type; every text input has the insert menu).
- Modify: `SettingInput.tsx` (route the new kinds), `StepCard.tsx` or `SettingsPanel.tsx` (an editable step name with the rule as help text and the save check's message as error).
- Test: `AutomationBuilder.test.tsx`: build "Morning brief" (schedule → get the forecast → get the day's appointments → post a message with a heading, a text block using `{{forecast.summary}}` and a list over `{{#each appointments.items}}`), save, and assert the request's config; a misspelled placeholder shows the save check's message on that step.

- [ ] **Step 1: Write the failing tests.**
- [ ] **Step 2: Run** `npm test -w @maple/automations && npm test -w @maple/web -- AutomationBuilder settingsFields`; Expected: FAIL.
- [ ] **Step 3: Implement.** Plain logic (names, renaming, which results a step sees) stays in `@maple/automations` / `@maple/schema`, never the web domain.
- [ ] **Step 4: Run** both suites, typecheck, lint.
- [ ] **Step 5: Commit** `feat(web): step names, results, rooms and cards in the builder`

---

### Task 10: Changeset and docs

**Files:**
- Create: `.changeset/feat-automation-cards.md`: `minor` for every `@maple/*` workspace touched (schema, prisma, chat, library, automations, functions, durable-functions, infra, web), summary "Automations can post cards in chat, using earlier steps' results".
- Modify: `packages/library/CLAUDE.md`, `apps/durable-functions/CLAUDE.md` (the household access, filling, the post check), `.claude/rules/start-here.md` only if a row's "Drives" changes (chat now also drives the runner).

- [ ] **Step 1: Write them.**
- [ ] **Step 2: Run** every touched workspace's `test`, `typecheck` and `lint` once more; Expected: all green.
- [ ] **Step 3: Commit** `docs: automation cards`
