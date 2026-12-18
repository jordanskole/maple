# @maple/chat

The server side of chat, shared by the HTTP API and the agent runner: who may read a room, saving messages and reactions, and reading them back. Rooms, their members and read markers are rows (`@maple/prisma`); messages and reactions are events (`chat-events` in `@maple/datasets`). It is the only thing between a private room and someone who isn't in it.

- **One access check.** Every function goes through `readableRooms` in `src/rooms.ts` (`readableRoom` for one room, `joinedRoom` to write), which asks `canReadRoom` in `@maple/schema`. Never read a room's rows or events another way. It looks the actor up too, so a removed person, or an actor whose kind or household doesn't match its row, reads nothing.
- **Refusals** are a `ChatRefusal`. "not-found" covers a room the actor can't read, a message that isn't in the room, and a bad id; "not-joined" comes only after the room is known to be readable. So nobody learns that a room they can't read exists.
- **One way out.** `saveEvent` in `src/save.ts` is the only caller of `appendChatEvent`, and where push will go.
- **The caller checks `create:message@self`** before `postMessage` and `react`: the API route and the runner do. This package checks rooms, not permissions.
- **The caller also parses its input** with the shapes in `@maple/schema`: the picker's emoji, the ids in `after`, and the dates of `olderEvents`. `postMessage` itself drops `agentVersionId` and `cutOff` from any message but an agent's, and `card` from a person's. Room and message ids may be raw text from a URL.
- **Use the id of the room's row, never the caller's text**: the dataset takes only lowercase ids, and one room must not get two folders.
- **Never log a message body**, nor put one in an error.
- **Agents and automations** need a row even in a public room, and can't join one. The member list shows an automation under its current name. `answerContext` gives an agent one thread, or the room's last 50 messages outside threads, and nothing from another room.
- **Asking an agent in an old, busy thread is slow**: it reads every event in the room since the thread began, one file each.
- **A reply to a reply is allowed**, because the data allows deeper threads, but the screen never sends one. An agent asked in one is given only its parent and the replies beside it.
- **The first messages of threads** that a read sends along are limited to 500 KB too, the newest replies' first, so any of them can be missing.
- **A damaged file of a thread's first message** is left out of a sync with a warning. **A room none of whose files in range can be read** has no news in it, with a warning, and the other rooms are complete; to someone with no cursor it says that there is older history, never that the room is empty. A store that fails still fails the sync.
- **A reply or a reaction to a message whose file is damaged** throws the store's error, not a `ChatRefusal`: the message is there, so "not found" would be wrong.
- It brings DuckDB, through `@maple/datasets`: never import it from anything the main API's Lambda reaches.
- **Tests** use local Postgres (`npm run db:up`, `npm run db:migrate`) and a temporary folder as the store; each makes its own household with `src/test-household.ts`.
