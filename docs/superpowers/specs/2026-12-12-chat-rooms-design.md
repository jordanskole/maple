# Chat: rooms, messages, threads, reactions and read markers

- **Date:** 2026-12-12
- **Status:** approved by Jordan (2026-12-12)
- **Builds on:** `2026-12-11-agents-design.md` (principals, agent runs), `2026-12-12-automation-library-design.md` (CloudEvents, `@maple/datasets`), ADR 0004

Items marked **(my call)** were chosen by the author, not by Jordan.

## Intent

Jordan set out to build agent management, then saw that chat has to come first: an agent's only effect today is what it says in chat, and chat is one browser's memory. Nobody else sees a message, and a reload loses it.

This pass makes chat real: rooms with members, messages that last, threads, reactions, and knowing what is unread and who has seen what. Jordan: "it's amazing how much managing a family and Mattermost have in common".

**Done looks like this:** in the deployed app, two parents have the Family room open on their own phones. One posts; the other sees it within a few seconds. They reply in a thread and react, and the first parent can tell that it was seen. Both reload and nothing is lost. Run locally, Parent A also has a private room with their own agent, which answers without being mentioned, and Parent B cannot see that room.

### The order of the larger work (agreed)

1. **Chat** (this document).
2. Creating and managing agents.
3. Actions as agent tools, with a separate grant for running an automation.

## Goals

1. Rooms as data: a name, a visibility, and members who are people or agents.
2. Messages and reactions kept as events in a dataset, one shape for every event.
3. Threads, through a message that points at the message it replies to.
4. Opening a room shows the cached conversation at once and refreshes behind it.
5. New messages from others arrive within a few seconds while chat is open.
6. Unread counts and "Seen by".
7. Agents read and write the same store, and see only the room they answer in.
8. A push channel (SSE or sockets) can be added next without changing the schema or the screen.

## Non-goals

- Push delivery. It is the next step after this pass.
- Creating, renaming or deleting rooms, and adding people to them, in the app. Rooms come from a migration and the seed.
- **Lurking** (tabled by Jordan), and any hidden reader.
- Notifications and "subscribed" (Jordan: out of scope, though they would hang off room membership).
- Editing and deleting messages **(my call)**. They will be further event types (`Chat.Message.Edited`, `Chat.Message.Deleted`).
- Threads deeper than one level on the screen. The data allows them.
- A virtualised list on TanStack Table (Jordan: not necessarily this pass).
- Deploying `apps/agents`, or giving it sign-in. Agents still answer only locally (Jordan: fine for now).
- Agent memory across rooms, agent tools, recording tool calls.
- Attachments, search, typing indicators for people.

**Anti-goals**

- A `Message` table in Postgres. What happened is a dataset.
- A special kind of room for "family" or "me and my agent". They are the same thing with different members.
- A way to read a private room without appearing in its member list.

## Approaches

**Where messages live**

| Option | Tradeoff | |
| --- | --- | --- |
| Events in a Parquet dataset, read through DuckDB | Follows the storage rule, and chat can be queried beside the run log. No foreign keys in files, and one small file per event. | **Chosen by Jordan** |
| A Postgres table, copied to Parquet | Simplest fast reads. Breaks the storage rule. | |

**How a new message reaches an open screen**

| Option | Tradeoff | |
| --- | --- | --- |
| A. Cache first, then check every few seconds | No new infrastructure. A few seconds behind. Keeps Neon awake while someone has chat open, at roughly 3 cents an hour. | **Chosen by Jordan for this pass** |
| B. The same, plus a push channel | Feels instant. Needs a push service with its own access check per room. | Jordan leans here for later |

B needs A's "everything since X" to catch up after a phone sleeps, so only A's timer is throwaway. Three rules keep the move cheap (agreed):

1. **One way in.** Every event enters the browser through one function that merges by event id, whatever brought it.
2. **One way out.** Every event is saved through one server function, which is where a push would be sent.
3. **One access check.** One rule decides who can read a room, used everywhere.

## Config and state: Postgres

```prisma
enum RoomVisibility {
  public
  private
}

model Room {
  id          String         @id @default(dbgenerated("uuidv7()")) @db.Uuid
  householdId String         @db.Uuid
  name        String
  visibility  RoomVisibility
  createdAt   DateTime       @default(now())
  members     RoomMember[]
}

model RoomMember {
  roomId      String    @db.Uuid
  principalId String    @db.Uuid   // a person or an agent
  lastReadAt  DateTime?
  createdAt   DateTime  @default(now())

  @@id([roomId, principalId])
}
```

(Relations to `Household` and `Principal` are left out above.) A row in `RoomMember` means joined. There is no status column until lurking returns.

**The access rule**, `canReadRoom` in `@maple/schema`, pure and unit-tested:

- A **private** room: only principals with a `RoomMember` row.
- A **public** room: any current person in the household. An **agent** still needs a row, so a new agent cannot read every public room.
- Never across households. A removed person reads nothing.
- No permission or role overrides this, a parent's included. When kids get rooms, parents are added as ordinary, visible members. That keeps the 2026-12-07 decision (no private chat parents can't read) with no back door.

**Posting and reacting** need `create:message@self` and a `RoomMember` row. Someone reading a public room they haven't joined sees a **Join** button in place of the composer **(my call)**. A person added later through Team finds Family this way.

**Which rooms exist**

- The migration creates one public room named "Family" in every existing household, and joins every current person and every agent in it.
- `ensureFamilyRoom` does the same for a new household: it joins the people and agents there at that moment, usually the first person, the owner, and does nothing once the household has any room. It runs after the first people exist, not beside `ensureStarterRoles`, which runs before anyone does: otherwise Family would start empty. The seed and the `add-member` script's new-household path call it.
- **People added later press Join. Agents added later can't**, and need a row to read even a public room, so putting a new agent in a room belongs to the agent management pass.
- The seed also adds a placeholder agent for each placeholder parent, owned by that parent, and a private room holding the two of them. These are development data only: real personal agents wait for the agent management pass.

## What happened: the `chat-events` dataset

Every event is a CloudEvent made with `createEvent`. `CloudEventSchema` gains two optional attributes, which are new columns and so follow the "only ever add" rule:

- `roomid`: the room it happened in.
- `principalid`: who did it, a person or an agent. Later events, such as an agent's tool calls, will use it too.

| Type | `subject` | `data` |
| --- | --- | --- |
| `Chat.Message.Posted` | the message's id, which is the event's own id | `{ body, parentId: string \| null, clientId, agentVersionId?, cutOff? }` |
| `Chat.Reaction.Added` | the id of the message reacted to | `{ emoji }` |
| `Chat.Reaction.Removed` | the id of the message reacted to | `{ emoji }` |

- `scope` stays `household` **(my call)**: a room can hold several people, so `roomid` is the fence, not a member scope.
- `body` is trimmed, 1 to 16,000 characters **(my call)**, and is Markdown source: see "Message text".
- `cutOff: true` marks an agent's answer that stopped early. Today that is lost on reload.
- A new `ChatMessage` is the shape the screen uses, built from events, and the in-memory chat's `MessageSchema` goes: `id`, `clientId`, `roomId`, `authorId`, `parentId`, `agentVersionId`, `cutOff`, `body`, `sentAt`, and its reactions. `packages/schema/src/chat/` holds the event data schemas and the function that folds events into messages.

**Message text is a limited set of Markdown** (Jordan), the same for people and agents, from the first stored message on. The details are **(my call)**:

- **Supported:** bold, italic, strikethrough, inline code, code blocks, links, bulleted and numbered lists, quotes. A single line break stays a line break, as people expect in chat.
- **Not supported:** raw HTML, images, headings, tables. Images are left out for safety as well as looks: loading one tells its server that the message was read, and an agent tricked by something it read could put private text in an image's address.
- **Links** open only `http`, `https` and `mailto` addresses.
- **The text is stored as it was typed.** The limit is applied when a message is shown: anything unsupported appears as the plain text that was typed, and is never refused or rewritten. So the set can grow later without touching stored messages.
- The supported set is defined once, in `packages/schema/src/chat/`. The screen renders from it, and the runner tells agents what they may use.
- An `@mention` inside code doesn't call an agent.
- The composer is a plain text box. No formatting toolbar in this pass.

**Ids and time.** The server makes each event's id (UUID v7) and takes `time` from the same instant, so the id alone gives the date. A client never chooses an id or a time.

**Layout:** `chat-events/household=<id>/room=<id>/date=<yyyy-mm-dd>/<event id>.parquet`, in UTC, one event per file as in the run log. Two things follow:

- Keys sort by time, so "everything since X in this room" is one S3 listing that starts after a key.
- A message's file can be found from its room and id alone. That makes the parent check one read.

**Relationships.** The dataset's definition (name, columns, key, and that a message's parent and a reaction's subject are messages) lives in `@maple/schema`, and both the server and the browser's table derive from it. The API enforces it when an event is saved: a parent or a reacted-to message must exist **in the same room**, or the request is a 404. The browser's DuckDB does not declare a foreign key, because it holds only recent events and would refuse a reply to an older message.

**Retries.** The browser sends a `clientId` (a UUID) with each message and reuses it when it retries. Two messages from the same author, in the same room, with the same `clientId` are shown once, the earliest winning.

**Reactions** are folded per message, person and emoji: the latest event decides. The picker offers a small fixed set: 👍 ❤️ 😂 🎉 😮 😢 **(my call)**.

## The server

**`packages/chat` (`@maple/chat`)** **(my call)**: the server-side chat logic, used by both the API and the agent runner, so there really is one way out. It depends on `@maple/schema`, `@maple/prisma` and `@maple/datasets`. It checks access, saves events and reads them. `@maple/datasets` gains the chat dataset's key, append, and range reads.

**Routes**, in `apps/functions/src/chat/`, listed in a `CHAT_ROUTES` table like the others:

| Route | Guard | Does |
| --- | --- | --- |
| `POST /v1/chat/sync` | signed in | Given the last event id held for each room, returns every readable room (name, visibility, members with name, kind, handle, removed flag and `lastReadAt`) and each room's newer events, plus the first message of any thread they belong to |
| `GET /v1/chat/rooms/:id/events?before=<time>&to=<time>` | signed in | Older events, for scrolling back and for old threads |
| `POST /v1/chat/rooms/:id/messages` | `create:message@self` | Posts a message, returns its event |
| `POST /v1/chat/rooms/:id/messages/:messageId/reactions` | `create:message@self` | Adds or removes a reaction, returns its event |
| `PUT /v1/chat/rooms/:id/read` | signed in | Moves your read marker forward |
| `POST /v1/chat/rooms/:id/join` | signed in | Joins a public room |

- A room you can't read answers 404, not 403, so its existence isn't given away.
- **Names come from sync.** With Cognito the browser knows only the signed-in person, and kids don't hold `read:member@household`, so the room's member list is the only place to get them.
- **Overlap.** Two events saved at nearly the same moment can become visible out of order. Sync reads from one minute before the id it is given; the merge drops repeats.
- **A room with nothing cached:** sync goes back 14 days, and further if needed, until it has 50 events or reaches the room's creation **(my call)**. Scrolling back works the same way. Each room's part of a response is capped, by its number of events and by size, and says when there is more. Lambda sends at most 6 MB, and a browser that is owed more than that in one answer could never catch up. **Before rooms can be created in the app, share one limit between the rooms**: today each has its own, which is enough for a handful.
- **Own Lambda.** Reading and writing Parquet takes DuckDB, so chat gets a third function in `MapleApi`, on `/v1/chat/*`, allowed to list, read and write only `chat-events/`. It never joins the main API's bundle.
- Message bodies are never logged.

## Agents

- **The runner reads and writes the store itself.** Today the browser sends the history and keeps the answer. A browser must not be able to post as an agent, so `StartRunRequest` becomes `{ agentId, roomId, messageId }`. The runner loads the message and its history, checks that the agent is in the room and that a person in the room wrote the message, and saves the answer through `@maple/chat` as the agent, with the run's id as the `clientId`. The browser got that id when it started the run, so it finds its answer even when the stream drops.
- **An answer finishes even if the asker leaves (my call).** Today a run is cancelled after 30 seconds with nobody listening. Now that the answer belongs to the room, it runs to its end, within the existing 120-second limit. Only `complete` and `incomplete` answers with text are saved, the second with `cutOff`. Cancelled, blocked and failed runs save nothing.
- **The stream is unchanged**, except that `final` carries the saved message's id, so the streaming reply is replaced by the real one without showing twice.
- **An agent sees one room.** Its history is the room's last 50 messages outside threads. When asked inside a thread, it is that thread, and the answer goes in the same thread **(my call)**. It is never given anything from another room. If agents get memory later, it needs the same boundary.
- **When an agent answers:** when a person mentions it and it is in the room; and, in a room with exactly one person and one agent, always. An agent's message never starts another agent. This rule is one function in `@maple/schema`.
- The browser of the person who posted starts the run once the post is saved, as now. Others see the answer when it is finished. In the deployed app, where the runner doesn't exist, the message is kept and the screen says the agent couldn't answer. If that browser closes between the post and the start, nobody answers until the agent is asked again. Asking twice about one message saves two answers.
- **Before the runner is deployed it must check who is calling**, and that they can read the room. Today it checks only the agent and the message, and replays a run's stream to anyone who has the run's id, which the whole room can see.

## The browser

Prior Art's approach, reimplemented: a local DuckDB, filled from a cached file first and refreshed behind it.

1. `apps/web` starts DuckDB-WASM in the background once someone is signed in, from files on our own site.
2. It loads that person's cached chat events from the browser's private file storage (OPFS) and shows the newest. Scrolling up shows more of what is loaded, then asks the server.
3. It calls sync, merges what comes back by event id, and updates the cache.
4. While chat is open and the tab is visible, it syncs every 5 seconds, and at once when the tab becomes visible or after posting. Elsewhere in the app it syncs once on load, so the sidebar has an unread count **(my call)**.

- The API sends events as JSON, checked with the schema on arrival **(my call)**. Arrow can come later if size matters.
- **The cache is private.** It is kept per member, and deleted on sign-out or when a different member signs in. The session store's existing `clearCache` also runs on an ordinary page load, so the chat cache can't simply hang off it: it would never survive a reload.
- **Losing access:** events from a room that sync no longer returns are deleted from the table and the cache.
- **No OPFS** (an old or private browser): chat works without a cache.
- **A failed or slow send** shows the message at once, marked as sending, then "Not sent. Retry".
- DuckDB code lives in `apps/web/app/lib`, not in the chat domain, because the run log and later screens will want it.

## The screen

Wide:

```
┌──────────────┬────────────────────────────────┬──────────────────────────┐
│ Rooms        │ Family              5 people   │ Thread                 ✕ │
│              │                                │                          │
│ Family     2 │ Parent A  8:02                 │ Parent A  8:02           │
│ 🔒 Parent A  │ Who's doing pickup today?      │ Who's doing pickup today?│
│    & Agent A │ 👍 1   2 replies               │                          │
│              │                                │ Parent B  8:05           │
│              │ ── New ──────────────────────  │ I can, after 3           │
│              │ Parent B  8:10                 │                          │
│              │ @maple what's for dinner?      │ Parent A  8:06           │
│              │                                │ Thanks!                  │
│              │ Maple  8:10                    │                          │
│              │ How about tacos?               │                          │
│              │ Seen by Parent B               │                          │
│              │ [ Message Family            ]  │ [ Reply               ]  │
└──────────────┴────────────────────────────────┴──────────────────────────┘
```

On a phone each column is its own page: rooms, then the room, then the thread. Rooms and threads have addresses (`/chat/<room>`, and the thread within it), so Back works. Replies appear only in the thread; the room shows the count under the message. There is no Reply button on a reply, so every reply points at the thread's first message. Opening a thread older than what is loaded fetches back to its first message.

**A new reply to an old message** has no place in the room if that message isn't loaded. Sync sends the thread's first message along with the reply, and the room shows a row where the reply falls: "Parent B replied to: Who's doing pickup today?", which opens the thread **(my call)**.

## Unread and "Seen by"

One marker per person per room, `RoomMember.lastReadAt`. It is current state, so it lives in Postgres (agreed). Moving it is not an event.

- The marker moves to the newest event in the room, replies included, when the room is open, the tab is visible and the list is at the bottom. Reading a thread doesn't move it. The server takes the time from that id, never moves the marker backwards, and never past now.
- **New thread replies are pointed out.** Because the room's marker passes them without the thread being opened, a thread with replies newer than the marker had when you opened the room shows "2 replies, 1 new" until you open it or leave the room. One marker per room was Jordan's choice; a marker per thread is one more table and can be added later.
- **Unread** is any message after your marker that you didn't write, replies included. Reactions don't count. It is worked out in the browser. You have a marker only in rooms you've joined; with no marker yet, everything since you joined is unread.
- **Seen by** (important to Jordan) lists the other people whose marker is at or past a message. It shows under the latest message in the room, and for your own older messages from their menu **(my call)**. Agents are left out.
- **What it can't say:** when someone saw a message, or whether they opened a thread. So replies show no "Seen by" **(my call)**. If that matters later, reads can become events without changing this. A message that is slow to save can also appear just behind a marker that has already passed it: it shows in the room, but counts as read and seen.

## Records to update

- `docs/strategy/decisions.md`: chat is our own, stored as events in a dataset; rooms and read markers in Postgres; polling now and push next; private means members only.
- `docs/strategy/open-questions/chat-interface.md` (resolved, except push and notifications) and `data-store.md`; a dated note on ADR 0004's "awkward case" for chat messages.
- `CLAUDE.md` in `packages/schema` (and `src/chat`), `packages/datasets`, `packages/chat`, `packages/prisma`, `apps/functions`, `apps/agents`, the web's chat domain, and the start-here rule.

## Later (left room for)

- **Push**, as the next pass.
- **Tool calls as events** (Jordan), in the same envelope, with `principalid` as the agent.
- **Agents running automations** (Jordan): the agent publishes an event, and a setting on the automation says whether agents may invoke it. Running gets its own grant, apart from `create:automation`.
- Merging each day's small files. Until then every event is one S3 read the first time a browser sees it, and an open browser reads the last minute's events again at each sync. That is fine for a family.
- Lurking, notifications, edits and deletes, managing rooms in the app.

## Left to the builder

- The Markdown parser. It must build React elements, never an HTML string.
- Component and file names, exact response shapes, the response cap, and how the stack of PRs is cut.
- How the sidebar shows unread.
- **DuckDB-WASM, measured while planning (2026-12-12):** 36 MB raw, 6.2 MB with Brotli. CloudFront compresses only files up to 10 MB, so the build does it. It also fetches its Parquet and JSON support from DuckDB's servers on first use, so that is turned off and the browser's cache is a JSON file. While it loads, chat must show that it is loading, not look empty.

## Verification

- **Schema:** the access rule (public, private, agents, removed, other household), folding events (reactions added and removed, repeated `clientId`, replies before their parent), when an agent answers.
- **Datasets and chat:** write and read back in a temporary folder; events either side of midnight; the overlap; a parent or reaction in another room refused; an agent or person without a row refused.
- **API:** every route's guard; a private room is a 404 to others, parents included; names present for someone without `read:member@household`; the main API's bundle still has no DuckDB.
- **Message text:** each supported form renders; HTML, images, headings, tables and `javascript:` links come out as plain text; a half-streamed answer renders without errors.
- **Web:** merging the same event from cache and sync shows it once; the cache survives a reload, and is gone after sign-out or a switch of member; a lost room disappears.
- **Infra:** the chat function reaches only `chat-events/`.
- **By hand, locally:** two browsers as Parent A and Parent B, through everything in "Done looks like this", then switch member on one browser and confirm nothing private remains.
- **By hand, deployed:** the first open on a phone, and how long a post takes after the app has been idle.
