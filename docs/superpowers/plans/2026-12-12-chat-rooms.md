# Chat Rooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A family chat that lasts: rooms with members, messages, threads, reactions, unread and "Seen by", with agents reading and writing the same store.

**Architecture:** Rooms, membership and read markers are Postgres rows. Messages and reactions are CloudEvents in a Parquet dataset, one file each, saved and read only through a new server package, `@maple/chat`, which the API and the agent runner share. The browser keeps events in DuckDB-WASM, filled from a private cache first and a sync every 5 seconds after that.

**Tech Stack:** TypeScript, Zod, Prisma 7 on Postgres 18, DuckDB (`@duckdb/node-api` on the server, `@duckdb/duckdb-wasm` in the browser), Hono, AWS CDK, React 19, Chakra UI v3, TanStack Router and Query, Strands.

**Spec:** `docs/superpowers/specs/2026-12-12-chat-rooms-design.md`

## Global Constraints

- Follow `.claude/rules/workflow.md`: work in a worktree, test first, one PR per task below in a `gh stack`, each passing CI on its own with only its own commits.
- No `unknown` and no `any` in new code; parse foreign data with Zod where it arrives. Never add to `eslint-suppressions.json`.
- No `Message` table in Postgres. Dataset columns and fields are only ever added.
- The server makes every event id (UUID v7) and takes `time` from the same instant. A client never chooses either.
- A private room is readable only by principals with a `RoomMember` row; no permission or role overrides that. An agent needs a row even in a public room. A room you can't read answers **404**.
- Posting and reacting need `create:message@self` **and** a `RoomMember` row.
- Message body: trimmed, 1 to 16,000 characters. Reactions: 👍 ❤️ 😂 🎉 😮 😢.
- Never log a message body. Placeholder names only.
- The main API Lambda (`apps/functions/src/team/lambda.ts`) must never bundle DuckDB.
- In `apps/web`: one component per file, Chakra v3 compound APIs, Tabler icons, `<Stack direction>`, nothing touches `window` during render.
- **The browser's DuckDB loads nothing from another server.** Checked 2026-12-12 on `@duckdb/duckdb-wasm` 1.33.1-dev57.0 (the `latest` tag): Parquet and JSON functions are not built in, and it fetches them from DuckDB's servers on first use. So both auto-load settings are turned off, `data` is a text column parsed in TypeScript, and the cache is a JSON file.
- **Its size, measured:** `duckdb-eh.wasm` is 35.9 MB raw, 8.1 MB gzip, 6.2 MB Brotli. CloudFront compresses only files up to 10 MB, so the build compresses it.

## Review Focus

1. **A send whose answer is lost, then retried:** the message appears once, for everyone. (Tasks 1, 8)
2. **A damaged or half-written cache file:** chat opens as if there were no cache. It never fails to load. (Task 8)
3. **Losing a room while looking at it:** its messages leave the screen, DuckDB and the cache, and the app goes to the room list. (Tasks 8, 10)
4. **A new message while scrolled up reading:** the list doesn't jump, and the marker doesn't move. (Task 10)
5. **An event that becomes visible after a newer one was already fetched:** the next sync still brings it. (Task 3)

## Files

| Where | New or changed | Responsible for |
| --- | --- | --- |
| `packages/schema/src/events/ids.ts` | new | UUID v7 from a time, and back |
| `packages/schema/src/chat/{events,messages,rooms,markdown}.ts`, `src/api/chat.ts` | new | Event data, folding, room rules, the Markdown set, the API's shapes |
| `packages/prisma/src/rooms.ts`, one migration | new | Rooms and members |
| `packages/datasets/src/{events-file,chat-events}.ts` | new | One event to and from Parquet; the chat dataset's keys and range reads |
| `packages/chat/` | new workspace | Access, saving and reading on the server |
| `apps/functions/src/chat/` | new | Routes and the Lambda entry |
| `packages/infra/lib/{api-stack,web-stack,node-function}.ts` | changed | The chat function; serving the compressed wasm |
| `apps/web/app/lib/{duckdb,privateCache}.ts` | new | DuckDB in the browser; per-member files |
| `apps/web/app/domains/chat/` | mostly replaced | The store, the hooks and the screen |
| `apps/agents/src/{app,runs,transcript}.ts` | changed | Reading and answering through `@maple/chat` |

## The stack

Task 0 is the bottom PR (these documents). Each later task is one PR on top of it. Old shapes (`Message`, `createMessage`, the old `StartRunRequest`) stay until Task 11 removes them, so every PR builds.

---

### Task 0: Documents

- [ ] **Step 1:** Commit the spec and this plan on the stack's bottom branch. Add to `docs/strategy/decisions.md`, dated 2026-12-12 and decided by Jordan: chat is our own; messages are events in a dataset, rooms and read markers are in Postgres; the app polls now and push comes next; private means members only; message text is a limited set of Markdown.
- [ ] **Step 2:** Mark `docs/strategy/open-questions/chat-interface.md` resolved except push and notifications; in `data-store.md` strike "Where chat messages live"; add a dated note to the chat row of ADR 0004's "awkward cases".
- [ ] **Step 3:** Commit `docs: design and plan chat rooms`.

---

### Task 1: Schema

**Files:**
- Create: `packages/schema/src/events/ids.ts`, `src/chat/events.ts`, `src/chat/messages.ts`, `src/chat/rooms.ts`, `src/chat/markdown.ts`, `src/api/chat.ts`, each with a `.test.ts` beside it
- Modify: `src/events/cloud-event.ts`, `src/chat/mentions.ts`, `src/agents/fixtures.ts`, the three `index.ts` files, `CLAUDE.md`, `src/chat/CLAUDE.md`

**Interfaces, produced:**

```ts
// events/ids.ts
eventIdAt(at: Date): string            // a random UUID v7 at that millisecond
eventIdFloor(at: Date): string         // the lowest one: ...-7000-8000-000000000000
timeOfEventId(id: string): Date        // throws if it is not a UUID v7

// events/cloud-event.ts: two new optional attributes, before `data`
roomid: z.uuid().optional(); principalid: z.uuid().optional()

// chat/events.ts
MESSAGE_POSTED = "Chat.Message.Posted"; REACTION_ADDED = "Chat.Reaction.Added"; REACTION_REMOVED = "Chat.Reaction.Removed"
REACTION_EMOJI = ["👍", "❤️", "😂", "🎉", "😮", "😢"] as const
MAX_BODY_LENGTH = 16_000
MessageBodySchema          // trimmed string, 1..MAX_BODY_LENGTH
MessagePostedDataSchema    // { body, parentId: uuid | null, clientId: uuid, agentVersionId?: uuid, cutOff?: true }
ReactionDataSchema         // { emoji: string 1..32 }, wider than the picker so old events always parse
type ChatEventRef = { householdId: string; roomId: string; principalId: string; at: Date }
createMessagePosted(ref: ChatEventRef, data: MessagePostedData): CloudEvent
createReaction(ref: ChatEventRef, messageId: string, on: boolean, emoji: string): CloudEvent
// source: `/households/<householdId>/rooms/<roomId>`; a message's subject is its own id

// chat/messages.ts
type ChatMessage = { id; roomId; authorId; parentId: string | null; clientId; body; sentAt: string;
  agentVersionId?: string; cutOff?: true; reactions: { emoji: string; principalIds: string[] }[] }
foldChatEvents(events: readonly CloudEvent[]): ChatMessage[]   // oldest first; skips what it can't parse

// chat/rooms.ts
RoomVisibilitySchema = z.enum(["public", "private"])
RoomMemberSchema  // { principalId, kind: PrincipalKind, displayName, handle: string | null, removed: boolean, joinedAt, lastReadAt: iso | null }
RoomSchema        // { id, name, visibility, createdAt, members: RoomMember[] }
canReadRoom(room: { householdId; visibility; memberIds: readonly string[] },
            principal: { id; kind: PrincipalKind; householdId; removed: boolean }): boolean
agentsToAnswer(message: { authorId: string; body: string }, members: readonly RoomMember[]): string[]
unreadMessages(messages: readonly ChatMessage[], me: RoomMember | undefined): ChatMessage[]
seenBy(message: ChatMessage, members: readonly RoomMember[]): RoomMember[]   // people only, never the author

// chat/markdown.ts
MARKDOWN_ELEMENTS = ["p", "br", "strong", "em", "del", "code", "pre", "a", "ul", "ol", "li", "blockquote"] as const
LINK_PROTOCOLS = ["http:", "https:", "mailto:"] as const
MARKDOWN_FOR_AGENTS: string   // one sentence naming what is and isn't supported

// api/chat.ts
SyncRequestSchema          // { after: Record<roomId, eventId> }
ChatPageSchema             // { events: CloudEvent[], threadStarts: CloudEvent[], from: iso, atStart: boolean }
SyncResponseSchema         // { rooms: (Room & { page: ChatPage | null, events: CloudEvent[], threadStarts: CloudEvent[], more: boolean })[] }
PostMessageRequestSchema   // { body: MessageBody, clientId: uuid, parentId: uuid | null }
ReactRequestSchema         // { emoji: z.enum(REACTION_EMOJI), on: boolean }
MarkReadRequestSchema      // { eventId: uuid }
MarkReadResponseSchema     // { lastReadAt: iso }
```

In a sync, a room missing from `after` gets `page` (its recent history) and empty `events`; a room in `after` gets `page: null` and its newer `events`. `from` is how far back a page reaches.

Fixtures, in `agents/fixtures.ts`: `PLACEHOLDER_PARENT_AGENTS` (`Agent A`/`agent-a` owned by Parent A, `Agent B`/`agent-b` owned by Parent B, the same config as `HOUSE_AGENT_CONFIG` with their own name in the prompt, `permissions: ["create:message@self"]`) and `PLACEHOLDER_PRIVATE_ROOMS` (`{ id, householdId, name: "Parent A & Agent A", memberIds }` and B's), with fixed UUID v7 ids.

- [ ] **Step 1: Write the failing tests**

```ts
// events/ids.test.ts
it("keeps the millisecond", () => expect(timeOfEventId(eventIdAt(at))).toEqual(at));
it("sorts by time", () => expect(eventIdAt(new Date(1000)) < eventIdAt(new Date(1001))).toBe(true));
it("has a floor below every id of that millisecond", () => expect(eventIdFloor(at) <= eventIdAt(at)).toBe(true));
it("refuses a v4 id", () => expect(() => timeOfEventId(crypto.randomUUID())).toThrow());

// chat/messages.test.ts
"shows a message once when its clientId was sent twice, keeping the earlier"
"keeps two messages with one clientId from different authors"
"adds, removes and re-adds a reaction: the latest event decides"
"ignores a reaction to a message that isn't loaded"
"keeps a reply whose parent isn't loaded"
"gives the same result whatever order the events come in"
"drops an emoji nobody holds any more"

// chat/rooms.test.ts, canReadRoom as a table
[public,  person in household, no row]  -> true
[public,  agent, no row]                -> false
[public,  agent, row]                   -> true
[private, person, no row]               -> false
[private, person, row]                  -> true
[private, removed person, row]          -> false
[public,  person of another household]  -> false
// agentsToAnswer
"answers a mention of an agent in the room"            // ["maple"]
"ignores a mention of an agent that isn't in the room" // []
"always answers when the room is one person and one agent"
"never answers an agent's message, even in a room of two"
"never answers through a removed agent"
// unread and seen by
"counts newer messages and replies, not my own"
"counts from when I joined when there is no marker"
"is empty in a room I haven't joined"
"is seen by a person whose marker equals the message's time"
"leaves out the author and agents"

// chat/mentions.test.ts (added)
it.each(["`@maple`", "```\n@maple\n```"])("ignores a mention inside code: %j", (body) => expect(findMentions(body, ["maple"])).toEqual([]));
```

- [ ] **Step 2:** `npm test -w @maple/schema` fails on the missing modules.
- [ ] **Step 3: Implement.** `seenBy` and `unreadMessages` compare `timeOfEventId(message.id)` with the marker. In `foldChatEvents`, sort by id first; that alone makes order irrelevant.
- [ ] **Step 4:** `npm test -w @maple/schema`, then root `npm run build`, `typecheck`, `lint`, all pass. The run log's tests in `@maple/datasets` still pass with the two new columns.
- [ ] **Step 5:** Update both `CLAUDE.md` files. Commit `feat(schema): rooms, chat events and the chat API's shapes`.

---

### Task 2: Rooms in Postgres

**Files:**
- Modify: `packages/prisma/prisma/schema.prisma`, `src/index.ts`, `src/seed.ts`, `CLAUDE.md`; `packages/identity/scripts/aws-deps.ts`
- Create: `packages/prisma/prisma/migrations/<timestamp>_rooms/migration.sql`, `src/rooms.ts`, `src/rooms.int.test.ts`, `src/rooms-migration.int.test.ts`

**Interfaces, produced:**

```ts
ensureFamilyRoom(db: PrismaClient | Prisma.TransactionClient, householdId: string): Promise<void>
upsertPrivateRoom(prisma: PrismaClient, room: { id; householdId; name; memberIds: readonly string[] }): Promise<void>
```

Models exactly as in the spec, plus `@@index([principalId])` on `RoomMember`, and back-relations on `Household` and `Principal`.

- [ ] **Step 1: Write the failing tests.** The migration test follows `composable-roles-migration.int.test.ts` (a scratch schema). Give one household two people, one removed person and an agent, and a second household nobody:

```ts
"makes one public Family room in each household"
"joins the current people and the agents, not the removed person"
// rooms.int.test.ts
"ensureFamilyRoom joins everyone there now, and running it again changes nothing"
"ensureFamilyRoom does nothing in a household that has any room"
"upsertPrivateRoom refuses a member of another household"
```

- [ ] **Step 2:** With `npm run db:up`, `npm test -w @maple/prisma` fails.
- [ ] **Step 3: Implement.** Generate with `npx prisma migrate dev --create-only --name rooms`, then append the two `INSERT … SELECT` statements. It only adds tables, so the previous release keeps working; say so in the SQL comment.
- [ ] **Step 4:** In `seed.ts`, after the house agent: the two parent agents, then `ensureFamilyRoom`, then the two private rooms. In `aws-deps.ts`, `findOrCreateMember` calls `ensureFamilyRoom` after creating a member.
- [ ] **Step 5:** `npm run db:migrate && npm run db:seed` twice without error; the tests pass. Commit `feat(prisma): rooms and their members`.

---

### Task 3: The chat dataset

**Files:**
- Create: `packages/datasets/src/events-file.ts`, `src/chat-events.ts`, `src/chat-events.test.ts`
- Modify: `src/{file-store,s3-store,local-store,run-events,index}.ts`, `src/stores.test.ts`, `CLAUDE.md`

**Interfaces, produced:**

```ts
// file-store.ts
list(prefix: string, range?: { after?: string; before?: string }): Promise<string[]>  // keys strictly between, in order
exists(key: string): Promise<boolean>

// events-file.ts, moved out of run-events.ts unchanged
writeEventFile(store: FileStore, key: string, event: CloudEvent): Promise<void>
readEventFiles(store: FileStore, keys: readonly string[]): Promise<CloudEvent[]>       // in the order of `keys`

// chat-events.ts
CHAT_EVENTS_PREFIX = "chat-events/"
type RoomRef = { householdId: string; roomId: string }
chatEventKey(room: RoomRef, eventId: string): string   // chat-events/household=…/room=…/date=…/<id>.parquet
appendChatEvent(store: FileStore, event: CloudEvent): Promise<void>
findChatEvent(store: FileStore, room: RoomRef, eventId: string): Promise<CloudEvent | null>
chatEventsAfter(store: FileStore, room: RoomRef, eventId: string): Promise<{ events: CloudEvent[]; more: boolean }>
chatEventsBefore(store: FileStore, room: RoomRef, range: { before: Date; roomCreatedAt: Date; to?: Date }):
  Promise<{ events: CloudEvent[]; from: Date; atStart: boolean }>
```

Values: a read returns at most **500** events and 500 KB (the spec's limit by size, added in review). `chatEventsAfter` starts **60 seconds** before the given id and returns the oldest 500. `chatEventsBefore` opens a **14-day** window and doubles it until it holds **50** events, passes `to` if given, or reaches `roomCreatedAt`; it returns the newest 500, with `from` one millisecond after the oldest one returned when it had to cut, so the next read (which stops before `before`) takes in any other event of that millisecond.

`exists` on S3 is a `ListObjectsV2` with `Prefix: key, MaxKeys: 1`, not a `HeadObject`: the function may list only under its prefix, and without a general list permission S3 answers 403, not 404, for a missing file.

- [ ] **Step 1: Write the failing tests**

```ts
"files an event under its household, room and UTC date"
"gives back exactly what was written"        // body with quotes, an emoji and a newline
"finds one event by room and id, and not from another room"
"reads what came after an id, across midnight"
"reads again from 60 seconds before the id"  // Review Focus 5: an event 30 s older than the cursor, written last, is returned
"says there is more past 500, and the next read goes on from the last id"
"goes back past a quiet month to find 50 events"
"stops at the room's creation, and says so"
"goes back as far as `to`"
// stores.test.ts, for both stores
"lists only the keys between after and before"
"says whether a file exists"
```

Write the 500-event case with a stub store that records keys, not 500 DuckDB writes.

- [ ] **Step 2:** `npm test -w @maple/datasets` fails.
- [ ] **Step 3: Implement.** The S3 `list` passes `StartAfter` and stops paging at the first key at or past `before`.
- [ ] **Step 4:** All dataset tests pass, the run log's unchanged. Commit `feat(datasets): keep chat events`.

---

### Task 4: `@maple/chat`

**Files:**
- Create: `packages/chat/{package.json,tsconfig.json,tsconfig.build.json,vitest.config.ts,CLAUDE.md}` modelled on `packages/datasets`; `src/{index,refusal,rooms,save,read}.ts`; `src/chat.int.test.ts`

**Interfaces, produced:**

```ts
type ChatDeps = { prisma: PrismaClient; store: FileStore }
type Actor = { id: string; kind: PrincipalKind; householdId: string }
class ChatRefusal extends Error { reason: "not-found" | "not-joined" }

listRooms(prisma: PrismaClient, actor: Actor): Promise<Room[]>                  // readable ones, Family-first by createdAt
syncRooms(deps: ChatDeps, actor: Actor, after: Record<string, string>): Promise<SyncResponse>
olderEvents(deps: ChatDeps, actor: Actor, roomId: string, range: { before: Date; to?: Date }): Promise<ChatPage>
postMessage(deps: ChatDeps, actor: Actor, roomId: string, message: Omit<MessagePostedData, "parentId"> & { parentId: string | null }): Promise<CloudEvent>
react(deps: ChatDeps, actor: Actor, roomId: string, messageId: string, reaction: { emoji: string; on: boolean }): Promise<CloudEvent>
markRead(prisma: PrismaClient, actor: Actor, roomId: string, eventId: string): Promise<Date>
joinRoom(prisma: PrismaClient, actor: Actor, roomId: string): Promise<void>
answerContext(deps: ChatDeps, agent: Actor, roomId: string, messageId: string):
  Promise<{ message: ChatMessage; history: ChatMessage[]; room: Room }>
```

`save.ts` holds one private `saveEvent(deps, event)`, the only caller of `appendChatEvent`. Its comment says that this is where push will go. Access is one private `readableRoom(prisma, actor, roomId)` built on `canReadRoom`; everything above goes through it. It checks for a UUID before asking Postgres.

- `markRead` is one `UPDATE … WHERE "lastReadAt" IS NULL OR "lastReadAt" < $new`, with the time capped at now.
- `threadStarts`: for each event whose `parentId` is not among the events returned, find the parent.
- `answerContext`: for a message in a thread, the history is the thread's first message and its replies; otherwise the room's last 50 messages with no parent. It ends at the message itself.

- [ ] **Step 1: Write the failing integration tests** (local Postgres, a temporary folder as the store, one household per test)

```ts
"a private room is not-found to someone without a row, a parent included"
"a person reads a public room without joining, but can't post until they join"
"an agent can't read a public room it isn't in"
"an agent can't join by itself"                                 // joinRoom refuses kind "agent"
"refuses a parent from another room, and one that doesn't exist" // not-found
"refuses a reaction to another room's message, and to a reaction"
"names every member of the room, agents and removed people included"
"sync returns history for a room it isn't told about, and only newer events for one it is"
"sync leaves out a room the actor can no longer read"
"sends the first message of an old thread with a new reply"
"the read marker never goes back, and never past now"
"an agent asked in a thread gets that thread; asked in the room, gets no replies"
"an agent's context never holds another room's messages"
```

- [ ] **Step 2:** The tests fail. **Step 3:** Implement. **Step 4:** The tests pass, and root `build`, `typecheck`, `lint` pass.
- [ ] **Step 5:** Write `CLAUDE.md` (one way out, one access check, never log a body). Commit `feat(chat): save and read rooms on the server`.

---

### Task 5: The chat API

**Files:**
- Create: `apps/functions/src/chat/{routes,lambda}.ts`, `routes.int.test.ts`, `lambda.test.ts`
- Modify: `apps/functions/src/shared/errors.ts`, `src/team/local.ts`, `package.json`, `CLAUDE.md`

**Interfaces, produced:** `CHAT_ROUTES: ApiRoute<ChatDeps>[]`, with the paths and guards of the spec's route table. `GET /v1/chat/rooms/:id/events` takes `?before=<iso>&to=<iso>`, where `to` is optional and a bad date is a 400. Posting and reacting answer 201 with the event; `join` answers 200 with `{}`.

`toErrorResponse` maps `ChatRefusal`: `not-found` → 404 "There is no such room or message."; `not-joined` → 403 "Join this room to post in it."

- [ ] **Step 1: Write the failing tests**

```ts
"every route refuses a caller it doesn't know"                  // 401, over CHAT_ROUTES
"someone without create:message@self can read but not post or react"
"another parent gets 404 for a private room, on every room route"
"a kid, who can't list members, gets the names of a room's members"
"a message posted by one person is in the next person's sync"
"refuses a blank body and one of 16,001 characters"
"never writes a message's text to the log"                      // spy on console, post, then force a store failure
// lambda.test.ts, as in runs-lambda.test.ts
"starts and asks who is calling"; "has no dev sign-in in its bundle"
```

- [ ] **Step 2:** They fail. **Step 3:** Implement; add `CHAT_ROUTES` to `local.ts` with its existing `store`.
- [ ] **Step 4:** `npm test -w @maple/functions` passes, including the existing test that the main Lambda's bundle has no DuckDB. Commit `feat(api): chat rooms, messages and reactions`.

---

### Task 6: Infrastructure

**Files:**
- Modify: `packages/infra/lib/{node-function,api-stack,web-stack}.ts`, `test/{api-stack,web-stack}.test.ts`, `CLAUDE.md`; `apps/web/package.json`; the web build step in the deploy workflow if it names `dist/client`
- Create: `apps/web/scripts/compress-wasm.mjs`

**Decisions:**
- A `Chat` function like `Runs` (`duckDbBundling`, 1024 MB, 25 seconds, a week of logs), on `GET`, `POST` and `PUT /v1/chat/{proxy+}` with the same authorizer. It may read the database URL; list the datasets bucket where `s3:prefix` is like `chat-events/*`; and `GetObject` and `PutObject` on `chat-events/*`. Nothing else.
- `CHAT_EVENTS_PREFIX` in `node-function.ts`, with a test that it matches `@maple/datasets`, as for the run log.
- `npm run build -w @maple/web` becomes `vite build && node scripts/compress-wasm.mjs`, which writes a Brotli copy of each `dist/client/assets/*.wasm` to `dist/client-br/assets/` under the same name. `WebStack`'s `Assets` deployment leaves out `*.wasm`, and a new `Wasm` deployment uploads the copies with `contentEncoding: "br"`, `contentType: "application/wasm"` and the same one-year cache header. `Pages` depends on both. With no wasm yet (it arrives in Task 8), the script writes an empty folder and the deployment still synthesises.

- [ ] **Step 1: Write the failing tests:** the route list gains the three chat routes, all with the authorizer; they reach the `Chat` function; `statementsFor(template, "Chat")` is exactly the list above; the `Wasm` deployment has that encoding and type; `Assets` excludes `*.wasm`.
- [ ] **Step 2:** They fail. **Step 3:** Implement.
- [ ] **Step 4:** `npm test -w @maple/infra`, and `npx cdk synth` with the placeholder context used in CI, both pass. Commit `feat(infra): a chat function, and compressed wasm`.

---

### Task 7: The agent runner answers from the store

**Files:**
- Modify: `packages/schema/src/chat/runEvents.ts`; `apps/agents/src/{app,runs,transcript,server}.ts` and their tests, `package.json`, `CLAUDE.md`

**Interfaces, produced:**

```ts
// runEvents.ts. The old shape stays in the union until Task 11.
StartAnswerRequestSchema = z.object({ agentId: uuid, roomId: uuid, messageId: uuid })
StartRunRequestSchema = z.union([StartAnswerRequestSchema, <the old object>])
// the `final` event gains: messageId: z.uuid().optional()

// runs.ts
RunRegistry.start(produce, agentVersionId, save?: (final: FinalRunEvent, streamed: string) => Promise<string | null>): AgentRun
// `save` returns the saved message's id, which `final` then carries. If it throws, `final` is an error.
```

**Decisions:**
- With a `save`, a run is not cancelled for having no listener. The 120-second limit stays.
- Saved: `complete` with text; `incomplete` with text, using the streamed text when the final has none, with `cutOff: true`. Nothing else.
- `POST /api/runs` with the new shape: `answerContext` (404 on `ChatRefusal`), then 409 `{ error: "agent does not answer this message" }` unless `agentsToAnswer` includes the agent, then the existing permission check. The answer's `parentId` is the asking message's `parentId`.
- `buildTranscript` takes `ChatMessage`s as well, and its last line gains `MARKDOWN_FOR_AGENTS`.
- `server.ts` uses `localFileStore` on the repo's `.data/datasets`, as the local API does.

- [ ] **Step 1: Write the failing tests**

```ts
"saves the answer as the agent, in the room, and names it in the final event"
"answers in the thread it was asked in"
"finishes and saves with nobody listening"            // fake timers, past 30 s
"saves a cut-off answer from what was streamed, marked cut off"
"saves nothing for a blocked, cancelled or failed run"
"sends an error final when saving fails"
"404s for an agent that isn't in the room; 409s for a message it shouldn't answer"
"tells the agent which Markdown it may use"
```

- [ ] **Step 2:** They fail. **Step 3:** Implement. **Step 4:** `npm test -w @maple/agents` passes, the old-shape tests included. Commit `feat(agents): answer from the room's own history`.

---

### Task 8: The browser's store

**Files:**
- Create: `apps/web/app/lib/{duckdb,privateCache}.ts`, `app/domains/chat/store/{eventTable,chatCache,chatStore}.ts`, `app/domains/chat/api/client.ts`, tests beside each
- Modify: `app/domains/identity/hooks/{sessionStore,SessionProvider}.ts(x)` and tests, `apps/web/package.json`, `vite.config.ts` if the worker needs it

Nothing on screen changes in this PR.

**Interfaces, produced:**

```ts
// lib/duckdb.ts
type Sql = { run(sql: string, params?: readonly (string | null)[]): Promise<Record<string, string | null>[]> }
openDuckDb(): Promise<Sql>   // once per page; a failed start is not kept

// lib/privateCache.ts: OPFS, one folder per member. Every function resolves, doing nothing, where OPFS is missing.
readPrivate(memberId: string, name: string): Promise<string | null>
writePrivate(memberId: string, name: string, text: string): Promise<void>
keepOnly(memberId: string | null): Promise<void>   // deletes every other member's folder; null deletes all

// chat/store/eventTable.ts
createEventTable(sql: Sql): Promise<{
  merge(events: readonly CloudEvent[]): Promise<void>
  ofRoom(roomId: string): Promise<CloudEvent[]>
  keepRooms(roomIds: readonly string[]): Promise<void>
}>

// chat/store/chatStore.ts: plain TypeScript, as sessionStore is
type ChatState = {
  status: "opening" | "ready"; offline: boolean
  rooms: RoomView[]   // Room & { messages: ChatMessage[]; unread: number; atStart: boolean }
  sending: { clientId; roomId; parentId; body; failed: boolean }[]
}
createChatStore(deps: { memberId; api: ChatApi; openTable: () => Promise<EventTable>; cache: ChatCache }): {
  getState(); subscribe(listener)
  start(): Promise<void>; stop(): void
  setWatching(on: boolean): void                 // 5-second sync while on; one at once when it turns on
  post(roomId, body, parentId: string | null): Promise<ChatMessage | null>   // null when it failed
  retry(clientId): Promise<ChatMessage | null>; discard(clientId): void
  react(roomId, messageId, emoji, on): Promise<void>
  loadOlder(roomId, to?: Date): Promise<void>
  markRead(roomId, eventId): Promise<void>; join(roomId): Promise<void>
}
```

**Decisions:**
- Pin `@duckdb/duckdb-wasm` to `1.33.1-dev57.0`. Ship only the `eh` build (wasm and worker, through Vite `?url` imports). On opening, run `SET autoinstall_known_extensions=false` and `SET autoload_known_extensions=false`.
- The table's columns come from `Object.keys(CloudEventSchema.shape)`, all `VARCHAR`, `id` the primary key, `data` as JSON text. Merge is `INSERT OR IGNORE` in one transaction. No foreign key.
- **One way in:** a single private `receive(events)` merges, refolds the rooms touched, notifies, and schedules a cache write a second later. Cache, sync, older pages and the answers to post and react all go through it. `threadStarts` do too, but they never move a room's `from`.
- **The sync cursor** of a room is the newest event id that a **page or a sync** brought, kept beside `from`. Never take it from the table: posting while behind puts your own newer event there, and a cursor past it would skip everyone else's messages from before it for good.
- **The cache** is one JSON file, `chat.json`: `{ v: 1, rooms: { [id]: { from, atStart, cursor } }, events }`, parsed with Zod, the newest 300 events a room. Anything that doesn't parse is ignored.
- Each failed sync doubles the wait, up to 60 seconds, and sets `offline`; a success resets both. Only one sync runs at a time.
- A room no longer in a sync leaves the table, the state and the cache.
- `sessionStore` gains `onMember: (memberId: string | null) => void`, called with the id once a session is signed in and with null when signed out. `SessionProvider` passes `keepOnly`. It must **not** go through `clearCache`, which also runs on an ordinary page load.

- [ ] **Step 1: Write the failing tests.** `eventTable.test.ts` runs the real thing through `@duckdb/duckdb-wasm/blocking` under `// @vitest-environment node`. `chatStore.test.ts` uses a fake API and fake timers.

```ts
// eventTable
"works with extension loading off"; "merging an event twice keeps one"
"keeps quotes, newlines and emoji in data"
// chatStore
"shows the cache before the first sync answers"
"shows an event once, from the cache, a sync and a post's answer"
"shows one message when a lost send is retried with the same clientId"   // Review Focus 1
"opens without a cache when the file is damaged"                         // Review Focus 2
"drops a lost room from the state, the table and the cache"              // Review Focus 3
"syncs every 5 seconds only while watching"; "never runs two syncs at once"
"waits longer after each failure, and says it is offline"
"asks again at once when a sync says there is more"
"an old thread's first message doesn't count as history loaded"
"after posting while offline, the next sync still brings what others sent before it"
"ignores an answer that arrives after stop()"
// privateCache, with an in-memory stand-in for navigator.storage
"keepOnly(me) leaves my files and deletes others'"; "does nothing without OPFS"
// sessionStore
"a reload of the same person keeps their files; sign-out and a switch delete them"
```

- [ ] **Step 2:** They fail. **Step 3:** Implement. **Step 4:** `npm test`, `typecheck`, `lint` and `build` pass for `@maple/web`, and `dist/client-br/assets/` holds one wasm file of roughly 6 MB.
- [ ] **Step 5:** Commit `feat(web): keep chat in the browser with DuckDB`.

---

### Task 9: Message text

**Files:**
- Create: `apps/web/app/domains/chat/ui/MessageText.tsx`, `MessageText.test.tsx`
- Modify: `apps/web/package.json`

**Interfaces, produced:** `<MessageText body={string} />`

Use `react-markdown` (it builds React elements) with `remark-gfm` and `remark-breaks`. Unsupported Markdown must show as **what was typed**, which dropping an element does not do. So a small remark plugin replaces each `html`, `image`, `imageReference`, `heading`, `table`, `thematicBreak`, footnote and unsafe-link node with a text node holding its slice of the source, taken from `node.position`. Links open in a new tab with `rel="noopener noreferrer"`.

- [ ] **Step 1: Write the failing tests**

```ts
it.each([["**b**", "strong"], ["*i*", "em"], ["~~s~~", "del"], ["`c`", "code"], ["> q", "blockquote"], ["- a", "ul"], ["1. a", "ol"]])("renders %s", …);
it("keeps a single line break", …);   // "a\nb" has one <br>
it.each(["# Title", "<b>hi</b>", "![x](https://a.example/p.png)", "| a |\n|---|\n| b |", "[x](javascript:alert(1))"])(
  "shows %j as it was typed, with no element for it", (body) => {
    const { container } = render(<MessageText body={body} />);
    expect(container.textContent).toContain(body.split("\n")[0]);
    expect(container.querySelector("h1, b, img, table, a")).toBeNull();
  });
it("renders a half-streamed answer", () => void render(<MessageText body={"**bold and ```ts\nconst"} />));
```

- [ ] **Step 2:** They fail. **Step 3:** Implement. **Step 4:** They pass. Commit `feat(web): show a limited set of Markdown in messages`.

---

### Task 10: The screen

**Files:**
- Create, in `app/domains/chat/`: `hooks/{ChatProvider.tsx,chatContext.ts,useChat.ts,useAnswers.ts}`; `ui/{RoomList,RoomPage,ThreadPanel,MessageItem,MessageTimeline,ReactionBar,SeenBy,OldThreadRow,JoinRoom,SendingMessage,PendingAnswer}.tsx`; tests for the hooks and `RoomPage`
- Modify: `ui/{ChatPage,Composer}.tsx`, `api/runs.ts`, `hooks/pendingReplies.ts`, `index.ts`, `CLAUDE.md`; `app/routes/_layout.tsx`, `_layout.chat.tsx`, new `_layout.chat.index.tsx` and `_layout.chat.$roomId.tsx`; `menu/ui/Sidebar.tsx`
- Delete: `hooks/{ConversationProvider.tsx,conversationContext.ts,useConversation.ts}`, `ui/MessageList.tsx`, `api/agents.ts`

**Interfaces, consumed:** `createChatStore` (Task 8), `MessageText` (Task 9), `agentsToAnswer`, `seenBy`, `unreadMessages` (Task 1).

**Decisions:**
- `ChatProvider` takes the API client in `_layout.tsx`, as `TeamProvider` does, and makes one store per signed-in member. `setWatching(true)` while a chat route is open and `document.visibilityState` is `visible`.
- Addresses: `/chat` is the list (on a wide screen it goes to the first room); `/chat/<roomId>`; `?thread=<messageId>` opens the thread. On a phone each is a full page with Back. An id that isn't a readable room goes to `/chat`.
- The timeline shows messages with no parent. Under one with replies: "2 replies", or "2 replies, 1 new" when a reply is newer than the marker was when the room opened, until the thread is opened or the room is left. A "New" line sits at that marker.
- A reply whose first message is older than the room's `from` shows as `OldThreadRow`: "Parent B replied to: <its first line>". Opening it calls `loadOlder(roomId, <its time>)`.
- The marker moves when the room is open, the tab visible and the list at the bottom (within 40 pixels), and at most once for each newest event.
- "Seen by" shows under the latest message in the room, and from an item in the menu of your own older ones. Never on replies.
- After `post` resolves, start a run for each id from `agentsToAnswer`. The streaming answer goes away when its `final` `messageId` is in the store, so it never shows twice. If `final` has no `messageId`, or the run couldn't start: "<name> couldn't answer."
- Names come from the room's members: "Someone" when unknown, "(removed)" after a removed person.
- While the store is `opening` with nothing cached, show a spinner, never "No messages yet".
- The composer's placeholder is "Message <room>" or "Reply", and it refuses more than 16,000 characters with a message. Without `create:message@self` there is no composer.
- The sidebar's Chat link has a badge with the total unread.

- [ ] **Step 1: Write the failing tests** (`RoomPage` with a fake store, as `AutomationPage.test.tsx` does)

```ts
"replies are only in the thread, with a count in the room"
"a thread with a newer reply says so until it is opened"
"a reply to a message that isn't loaded has its own row, which opens the thread"
"doesn't scroll or mark read when a message arrives while scrolled up"   // Review Focus 4
"marks read at the bottom, once per new event, and not in a hidden tab"
"goes to the room list when the open room is gone"                       // Review Focus 3
"offers Join, not a composer, in a public room I'm not in"
"a failed send says Not sent, with Retry, and keeps the text"
"lists who has seen the latest message, and nothing on replies"
"shows a spinner, not an empty room, while opening"
// useAnswers
"asks the only agent in a room of two without a mention; asks nobody in Family without one"
"a streamed answer and its saved message never show together"
"says the agent couldn't answer when the runner can't be reached"
```

- [ ] **Step 2:** They fail. **Step 3:** Implement with the `chakra-ui-builder` skill. **Step 4:** Tests, `typecheck`, `lint`, `build` pass.
- [ ] **Step 5: Try it.** With `npm run dev -w @maple/functions`, `-w @maple/web` and `-w @maple/agents` (AWS profile as in `CLAUDE.local.md`), and two separate browser profiles as Parent A and Parent B: go through "Done looks like this", at phone width too. Parent B must not see Parent A's private room. Then switch member in one browser and check that OPFS holds nothing of the first person's, and that the network log shows no request to a DuckDB server.
- [ ] **Step 6:** Commit `feat(web): chat rooms, threads, reactions and read markers`.

---

### Task 11: Clean up and release notes

**Files:** `packages/schema/src/chat/{message,runEvents}.ts`, `apps/agents/src/{app,transcript}.ts` and tests; `.claude/rules/start-here.md`; `README.md`; `.changeset/`

- [ ] **Step 1:** Delete `MessageSchema`, `createMessage`, the old `StartRunRequest` shape, `GET /api/agents`, `AgentSummarySchema`, and the runner's no-listener cancel if nothing uses it. `git grep -nE 'createMessage\b|AgentSummary|MessageSchema\b'` finds nothing outside `CHANGELOG`s and `docs`.
- [ ] **Step 2:** Update start-here's tables and layout (`packages/chat`, rooms, the chat dataset) and the README's "Run it".
- [ ] **Step 3:** Add a changeset: minor, "Chat lasts: rooms, threads, reactions, unread and Seen by".
- [ ] **Step 4:** Root `npm run lint`, `typecheck`, `test`, `build` pass. Commit `chore: drop the in-memory chat`.

---

### After release (with Jordan)

These touch the live app, so ask first.

- [ ] The migration made one Family room with the right people in it.
- [ ] Two phones: a post shows on the other within about 5 seconds, and "Seen by" follows.
- [ ] Time the first open on a phone on mobile data, and the first post after the app has been idle. Write both in the spec.
- [ ] The wasm file is served with `content-encoding: br`.
