# Chat domain

The family conversation.

- One conversation, **no rooms yet**. Messages are held in memory by `ConversationProvider` (mounted in `routes/_layout.tsx`, above the pages, so they survive moving between pages) and disappear on reload; where they are stored is still open (ADR 0004).
- **Agents answer when mentioned.** After a member's message is appended, `ConversationProvider` runs `findMentions` over it with the agents' handles, calls `startRun` (`POST /api/runs`, the last 50 messages) for each, and streams the run (`streamRun`, SSE) into a per-run `PendingReply` via `applyRunEvent`. `settleReply` decides the end: `complete` with text becomes a message from the agent; `incomplete` with text (the final's, else what streamed) becomes a message too, noted "Reply was cut off." (the note is UI state, `cutOffIds`, since `Message` has no field for it); anything else stays marked failed until the next message is sent. Agent ids and handles come from `GET /api/agents` (`useAgentList`, or `useAgents` for just the list), served by `apps/agents` (proxied to port 3100 in dev). If a message `@mentions` something while that list is still loading or failed to load, a failed pending entry says "Agents are unavailable right now, so no one answered." (`needsAgentsUnavailableNotice`); once the list is loaded, a mention that isn't an agent is left alone.
- `send` builds the message with `createMessage` from `@maple/schema` (it trims, and turns away blank text) and needs `create:message@self`.
- **`store/` is the next chat, not on screen yet**: rooms, kept in the browser's DuckDB. `openChatStore(memberId, client)` puts it together; the rules are in `chatStore.ts`, plain TypeScript so they can be tested.
  - Every event goes through `receive`, whatever brought it. Positions (`from`, `cursor`) move only once the events are in the table.
  - **A room's `cursor` comes only from a page or a sync**, never from the table: your own post can be newer than messages you haven't fetched, and a sync from there would skip them for good.
  - `from` and `atStart` claim history without gaps. A thread's first message from before `from` doesn't count, and trimming the cache to 2,000 events a room moves `from` up.
  - **Messages are sent one at a time in each room** (`sendInOrder`): the server orders them by when each arrives, and requests overtake each other. One that fails lets the next go, and a retry joins the end.
  - Nothing syncs, posts or writes until the cache is in: a late cache would otherwise replace what a sync brought.
  - Work that takes turns (`inTurn`) waits only for the event table, never for the API or the device's storage, which can be stuck for good. Cache snapshots are taken in turn and written outside it.
  - If DuckDB stops, the store is `failed` until `start()`, which fills a new table.
  - The cache (`chat.json`) is one member's, deleted at sign-out or a switch. A file that doesn't parse is no cache.
- Display names come from `useSession().members`; an unknown author shows as "Someone".
