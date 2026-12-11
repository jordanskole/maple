# Chat domain

The family conversation.

- One conversation, **no rooms yet**. Messages are held in memory by `ConversationProvider` (mounted in `routes/_layout.tsx`, above the pages, so they survive moving between pages) and disappear on reload; where they are stored is still open (ADR 0004).
- **Agents answer when mentioned.** After a member's message is appended, `ConversationProvider` runs `findMentions` over it with the agents' handles, calls `startRun` (`POST /api/runs`, the last 50 messages) for each, and streams the run (`streamRun`, SSE) into a per-run `PendingReply` via `applyRunEvent`. `settleReply` decides the end: `complete` with text becomes a message from the agent; `incomplete` with text (the final's, else what streamed) becomes a message too, noted "Reply was cut off." (the note is UI state, `cutOffIds`, since `Message` has no field for it); anything else stays marked failed until the next message is sent. Agent ids and handles come from `GET /api/agents` (`useAgents`), served by `apps/agents` (proxied to port 3100 in dev).
- `send` builds the message with `createMessage` from `@maple/schema` (it trims, and turns away blank text) and needs `create:message@self`.
- Display names come from `useSession().members`; an unknown author shows as "Someone".
