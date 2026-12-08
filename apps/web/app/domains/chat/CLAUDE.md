# Chat domain

The family conversation.

- One conversation, **no rooms yet**. Messages are held in memory by `ConversationProvider` (mounted in `routes/_layout.tsx`, above the pages, so they survive moving between pages) and disappear on reload; where they are stored is still open (ADR 0004).
- **Nobody replies yet.** Agents join the conversation in a later pass.
- `send` builds the message with `createMessage` from `@maple/schema` (it trims, and turns away blank text) and needs `create:message@self`.
- Display names come from `useSession().members`; an unknown author shows as "Someone".
