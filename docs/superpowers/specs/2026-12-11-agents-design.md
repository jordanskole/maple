# Agents: stored definitions, run with Strands, talking in the family chat

- **Date:** 2026-12-11
- **Status:** draft, for Jordan's approval (Jordan agreed the approach and the ownership and granting rules in conversation)
- **Touches:** `packages/schema`, `packages/prisma`, new `apps/agents`, `apps/web` (chat domain), `docs/strategy`

## Intent

Jordan used `@tanstack/ai` for chat in bankql and Prior Art. Reading the Strands docs showed that Strands covers the same ground, and Strands + Ergo is already the logged reasoning stack. maple does not use `@tanstack/ai` yet, so nothing needs replacing. This work settles the question and finds the right abstraction for **agents** before it hardens.

The why: maple's chat is a multi-person family chat with agents as participants, and agents are going to multiply (the house agent, an agent per kid, maybe mail or calendar agents). An agent should be created and configured like any other object, not written as code. It is a lot like inviting a member and giving them permissions, except an agent has no sign-in, is always signed in, and cannot log out.

The first visible result: in the family chat, a member writes `@maple ...` and the house agent's reply streams in, from a Strands agent on Ergo whose definition was loaded from Postgres.

## Goals

- An **agent is a stored record** (Postgres through Prisma) with personality fields (system prompt, owner, display name, handle), config fields (model, reasoning) and its own permissions.
- Agent behaviour is **versioned** like automations: editing an agent's prompt or model makes a new immutable version, and each reply records which version wrote it.
- **People and agents are interchangeable wherever the system records "who"**: message authors, who created an automation, and (later) who has access to a specific calendar or list.
- A new **`owner` scope**, so an agent can reach its owner's things.
- A generic runner, **`apps/agents`**, that loads any agent from the database, builds a Strands agent from it for each run, and streams the run to the browser.
- The chat shows agent replies as they stream and then keeps them as ordinary messages.
- The decision "Strands, not `@tanstack/ai`" is written down.

## Non-goals (this pass)

- Agents as an automation action. Maybe later; automations stay deterministic.
- Agent tools, including the tool that lets an agent create automations. The permission model is built so that tool can be added later (it would require `create:automation@...` on the agent).
- A screen for creating or editing agents. The house agent comes from the seed.
- Per-resource grants (Calendar A). The design leaves room for them (see Later); nothing is built.
- Storing chat messages. They stay in browser memory (ADR 0004 is still open).
- Auth between web and `apps/agents`, and deploying `apps/agents`. Local only.

## Anti-goals

- Any `@tanstack/ai*` package, server or client (`useChat`). `useChat` assumes one person and one assistant, with the browser owning the history, and maple's chat is neither.
- Agent behaviour hard-coded in `apps/agents`. If adding a second agent needs a code change beyond a seed row, the abstraction is wrong.
- Sending the browser raw Strands events (reasoning, tool input). Only allowlisted public events reach it.
- Keying anything on an identity provider's user id (existing rule).

## Constraints

- Repo rules: permissions are `verb:resource@scope`, checked only with `hasPermission`; ids are database-generated UUID v7s; `@maple/schema` is the source of truth; domains import only through `index.ts`; no real family names; Prior Art is reimplemented, never copied.
- Models run on Bedrock in the AWS profile from `CLAUDE.local.md`, Region `us-east-2`, model `us.amazon.ergo-1.0`. No AWS resources are created; the only cost is model calls.
- Prisma holds config and operational state, not empirical data. Agents are config, so they belong there; messages still do not.

## Approaches considered

How an agent sits beside members in the database. Every "who" column (message author, automation creator, future grants) must accept a person or an agent, because Jordan named all three as places agents act.

| Approach | Trade-off |
| --- | --- |
| A. An agent is a kind of `Member` (`kind` column, optional `role`) | Existing "who" columns work unchanged, but people-only rules weaken: `role` becomes optional, permissions come from two places, and the sign-in picker and every member list must filter agents out. |
| B. A separate `Agent` table | People stay untouched, but every "who" becomes two optional columns (`memberId` or `agentId`) plus a check, repeated in each table. |
| **C. A shared `Principal` table under both (chosen)** | One real foreign key everywhere, and people and agents keep their own tables. Costs a migration now and one extra join when showing names. |

**Jordan chose C** ("I think it's polymorphic"): polymorphism through a shared parent table (class-table inheritance), not a type-and-id pair with no foreign key.

## The design

### Scopes (`packages/schema/src/identity/scopes.ts`)

The order becomes **`self` < `owner` < `kids` < `household`** (agreed with Jordan).

- The household is a tree, with each agent under the member who owns it. A scope says how far up the tree your reach starts. For an agent, `self` is the agent's own things and `owner` is its owner's things: the agent's version of Prior Art's `branch`.
- For a member, `owner` means the same as `self`. Nothing in the catalog uses `@owner` yet. It goes in now because scopes are hard to change later.
- Update the scope doc comment, `identity/CLAUDE.md`, the start-here rule's scope line, and the scope tests.

### Principals, members and agents (`packages/prisma`)

- **`Principal`**: `id` (UUID v7, generated by Postgres), `kind` (enum `member | agent`), `householdId`, `createdAt`.
- **`Member`**: `id` is also a foreign key to `Principal.id`. The value is the principal's id, not a separate one. Everything else is unchanged. The seed creates each fixture member's principal with the fixture id first.
- **`Agent`**: `id` (foreign key to `Principal.id`), `householdId`, `handle` (lowercase, unique per household, used for `@` mentions), `displayName`, `permissions` (`String[]`, each checked against the catalog before it is stored), `createdAt`.
- **`AgentOwner`**: `agentId` (foreign key to `Agent`), `ownerId` (foreign key to `Principal`: a member or another agent), `createdAt`; primary key on the pair. See Owners below.
- **`AgentVersion`**: immutable, a new row per change, like `AutomationVersion`: `id`, `agentId`, `version` (Int, unique per agent), `config` (Json, validated with `AgentConfigSchema` before it is stored), `createdAt`. The agent's current version is its highest version.
- **Repoint automations:** `AutomationDefinition` gains `createdById`, a foreign key to `Principal`, backfilled from `createdByMemberId`. To keep the migration compatible with the previous release, `createdByMemberId` stays for one release (nullable, still referencing `Member`, also written when the creator is a member) and is dropped in the next. Update its users: the seed script in `apps/durable-functions/scripts/seed-test-automations.ts` and the two integration tests.
- One migration, named `principals_and_agents`. Existing rows: insert a `Principal` for each existing `Member` with the same id before adding the foreign keys.
- Update `packages/prisma/CLAUDE.md`'s "what lives here".

Permissions sit on `Agent`, not on the version: they are a grant a parent controls and can revoke, not part of the agent's behaviour.

### Owners (agreed with Jordan)

- **Every agent has at least one owner.** An owner is a principal: a member **or another agent**.
- **An agent can have several owners.** The house agent is owned by Parent A and Parent B.
- **No cycles.** A cannot own B if B already owns A, directly or through other agents.
- **Every chain of owners ends at a person.** Following owners upward from any agent always reaches at least one member. "An agent cannot exist without an owner" means: without a human somewhere above it.
- **`@owner` reaches the agent's direct owners' things**, not the whole chain.
- **Shared agents and private things.** With several owners, `@owner` would let one agent reach each owner's `@self` things, making it a bridge between them (one parent's mail reaching the other, or posted in a chat the kids read). Private kinds, mail first, are therefore never given to an agent through `@owner`; they come only through a specific grant (see Later). Nothing in this pass reads private things, so this is a rule for when they arrive.

These rules are checked in one place: `packages/schema/src/agents/ownership.ts` exports `validateOwnership(agentId, ownerIds, ownersOf)`, where `ownersOf` looks up a principal's owners. It returns a reason for "no owners", "cycle" or "no person at the top". It is pure and unit-tested. The seed and any future create or edit path call it. The database enforces the shape (at least one row per agent is checked by the code path, not a constraint).

### Granting permissions (agreed with Jordan; replaces ADR 0003's "never more than its owner")

- **An agent can hold more than its owners.** That is part of the value: an agent can do things for a kid that the kid can't do themselves (for example `create:automation@household` on Kid 1's agent).
- **Nobody can grant a permission they don't hold.** A parent can give Kid 1's agent `create:automation@household` because the parent holds it. Kid 1 cannot, and **an agent cannot grant anything beyond what it holds**, so an agent that creates another agent can never make it more powerful than itself.
- `canGrant(granterPermissions, permission)` in `packages/schema/src/agents/permissions.ts`: true when `hasPermission(granterPermissions, permission)`. It gates **edits that add** a permission to an existing agent: each added one is checked against the person or agent doing the edit. Unit-tested.
- **Copy on create:** `permissionsForNewAgent(creatorPermissions)` applies the copy rule to the permissions of **whoever creates the agent** (with several owners, not the union of all of them). *My call:* copying the union would give a co-owned agent permissions the creator doesn't hold, which breaks the granting rule. **Creating is gated by the copy rule, not by `canGrant`:** `canCreateWith(creatorPermissions, requested)` is true when every requested permission is within `permissionsForNewAgent(creatorPermissions)`. `canGrant` would reject every copied agent, because `X@owner` ranks above the creator's `X@self`.
- ADR 0003's agent section needs a note that this supersedes its "a subset of what its owner holds" line; the decision record below carries it.

### Schema shapes (`packages/schema`)

- `identity/principal.ts`: `PrincipalIdSchema` (UUID) and `PrincipalKindSchema`. `MemberIdSchema` stays and is a principal id.
- `agents/`: `AgentSchema` (`id`, `householdId`, `ownerIds` (at least one), `handle`, `displayName`, `permissions`) and `AgentConfigSchema`:
  - `systemPrompt`: non-empty string
  - `model`: `{ provider: "bedrock", modelId: string, region?: string }`. Only Bedrock for now; the field is a discriminated union so other providers can be added.
  - `reasoning`: optional, `{ effort: "low" | "medium" | "high" }`. How it maps to a Bedrock request for Ergo is left to the builder (see below).
  - `HOUSE_AGENT` fixture: a fixed UUID v7, handle `maple`, display name "Maple", owners Parent A and Parent B, permissions `["create:message@self"]`, and a version-1 config (Ergo, `us-east-2`, a short system prompt: Maple, the household's assistant, in a family chat with parents and kids aged 5 to 10, keep it brief and kind). Shared by the seed and tests, the same way the member fixtures are.
  - `permissionsForNewAgent(creatorPermissions)`: the **copy rule**. Each `…@self` becomes `…@owner`, except `create:message@self`, which stays `@self` (the agent posts as itself). Every other permission is copied unchanged. The seed doesn't use it (the house agent's permissions are explicit), but it is the rule any future "create agent" path must call. Unit tests cover it.
  - `canCreateWith`, `canGrant` and `validateOwnership`, as above.
- **Catalog stays exact strings** (*my call*). Each permission an agent stores must be in `PERMISSIONS` with a description. When a `…@self` permission is added (other than `create:message@self`), its `…@owner` twin is added beside it. A schema test fails if any is missing, so the copy rule can never produce a permission outside the catalog. Today the test passes vacuously; the copy-rule tests use a test-only catalog.
- `chat/message.ts`: `authorMemberId` becomes **`authorId`** (a principal id). Add an optional **`agentVersionId`** for messages written by an agent. `createMessage` takes `authorId` (and optionally `agentVersionId`). Update the test, `chat/CLAUDE.md`, and the web's two uses.
- `chat/runEvents.ts`: the public run stream, every event carrying `v: 1`:
  - `text` `{ text }`: a delta to append
  - `tool` `{ callId, name, status: started | succeeded | failed }` (no tools yet; in the schema so the stream doesn't change when tools arrive)
  - `redact` `{ text }`: replaces everything shown so far
  - `final` `{ status: complete | incomplete | blocked | cancelled | error, text, agentVersionId }`: the authoritative reply
  - `StartRunRequestSchema` `{ agentId, messages: Message[] }` (at most 50 messages) and `StartRunResponseSchema` `{ runId }`
  - `AgentSummarySchema` `{ id, handle, displayName }` for the web's agent list
- `chat/mentions.ts`: `findMentions(body, handles)` returns the handles mentioned as `@handle` (case-insensitive, word-bounded).

### The runner: `apps/agents` (`@maple/agents`)

A Node app based on the Strands "Stream to the browser" guide (TypeScript), run locally with `AWS_PROFILE=<profile> AWS_REGION=us-east-2`.

- `src/load.ts`: load an agent and its latest version from Prisma (through `@maple/prisma`), parse with `AgentSchema` / `AgentConfigSchema`, and return a typed definition. An agent with no version, or a config that fails to parse, is an error, never a default.
- `src/build.ts`: turn a definition into a Strands `Agent` (`BedrockModel` from the config, `systemPrompt`, no tools). This is the only file that knows about Strands configuration. Build a new Strands agent per run (they hold conversation state).
- `src/transcript.ts`: turn the posted messages into one prompt: a JSON array of `{ from, kind, text }` entries (so a multi-line body cannot forge a `Name:` line), with names resolved from principals in the database (members and agents), ending with an instruction to reply to the latest message that mentioned the agent.
- `src/publicEvents.ts`: the allowlist mapper from Strands events to `@maple/schema` run events, as in the guide. Reasoning, tool input and lifecycle events are dropped. The final text comes from text blocks of the last message only.
- `src/runs.ts`: an in-process run registry. Each event gets an increasing id, kept in a replay buffer so `Last-Event-ID` resumes. A finished run is deleted after a grace period (about 60s).
- `src/server.ts`: Express 5 on port 3100.
  - `GET /api/agents?householdId=…` → `AgentSummary[]`
  - `POST /api/runs` → validate the body, load the agent, check with `hasPermission(agent.permissions, "create:message@self")` (403 if not), start the run, return `{ runId }`
  - `GET /api/runs/:id/events` → SSE, replaying after `Last-Event-ID`
- `CLAUDE.md`: what the app is (the generic agent runner; agents are data), how to run it, and that hosting and auth come later.
- Tests (vitest): the mapper with fake Strands events, transcript building, and run replay. Loading against the database follows the existing `*.int.test.ts` pattern.

### Web (`apps/web`, chat domain)

- `vite.config.ts`: dev proxy `/api` → `http://localhost:3100`.
- `domains/chat/api/agents.ts`: fetch the household's agents once (TanStack Query, which the app already uses).
- `domains/chat/api/runs.ts`: `startRun` (POST) and `streamRun(runId, onEvent)` (an `EventSource`, events parsed with the schema, closed on `final`).
- `ConversationProvider`: after appending a member's message, find mentioned agents with `findMentions`. For each, start a run with the last 50 messages and keep a **pending reply** per run: `text` appends, `redact` replaces, `tool` shows a status line. On `final` with `complete`, append a real message (`authorId` = agent, `agentVersionId` from the event) and drop the pending reply. Any other status: drop the pending reply and show a short inline notice ("Maple couldn't answer").
- `MessageList`: resolve authors from members (`useSession().members`) or agents (the fetched list), and render pending replies with a typing indicator.
- Update `domains/chat/CLAUDE.md` (agents reply when mentioned, how) in place of "Nobody replies yet".

### Decision record

- `docs/strategy/decisions.md`: entry dated 2026-12-11. Strands for agent runs; no `@tanstack/ai`; agents are stored definitions behind a shared principal; the `owner` scope; one or more owners, people or agents, ending at a person; agents may hold more than their owners, but nobody grants what they don't hold (supersedes ADR 0003's subset line). Decided by Jordan.
- `docs/architecture/adr/0003-identity-and-permissions.md`: a dated note under Agents pointing at the decision (the architect owns the ADR; the note only points).
- `docs/strategy/open-questions/chat-interface.md`: a dated update pointing at it.

## Later (left room for, not built)

- **Per-resource grants**: a `Grant` table (`principalId`, resource type and id, verb) used by people and agents alike. Creating an agent copies the owner's grants as new rows; revoking one deletes that agent's row. `Principal` exists so this needs no reshaping.
- **Grantors, so revokes cascade**: `Agent.permissions` is a plain `String[]` today, so nothing records who granted each permission. When the granter check lands, each granted permission records its grantor (a `grantedById` on the planned `Grant` table, or one row per permission), and revoking a permission removes everything granted downstream from it (for example, revoking from Kid 1's agent also removes it from a helper agent that Kid 1's agent copied it down to).
- Tools, the first being "create an automation", gated by the agent's permissions.
- Creating and editing agents in the UI, using `permissionsForNewAgent`.
- Hosting `apps/agents` in `us-east-2` (a Lambda function URL with response streaming is the likely shape) behind the app's sign-in.

## Left to the builder

- How `reasoning.effort` maps to Ergo's request fields on Bedrock (check the Strands `BedrockModel` options and Bedrock docs; if Ergo has no such field, accept the value and ignore it with a comment).
- Exact Express middleware, CORS (same-origin through the Vite proxy, so likely none), and file names within the shapes above.
- The typing indicator's look, using Chakra like the existing chat UI.

## Verification

- `npm run test -w @maple/schema` (scopes, copy rule, `canCreateWith`, `canGrant`, ownership rules, catalog twins, message, run events, mentions) and `-w @maple/agents`.
- `npm run db:up && npm run db:migrate && npm run db:seed`; the durable-functions integration tests still pass with `createdById`.
- Root `typecheck` and `lint`.
- End to end with the project's credentials: run `apps/agents` and `apps/web`, sign in as Parent A, send "@maple what should we have for dinner?", and watch the reply stream in, then settle as a message by Maple. A message with no mention starts nothing. Reconnecting to a run's events with `Last-Event-ID` replays only the missed events.
