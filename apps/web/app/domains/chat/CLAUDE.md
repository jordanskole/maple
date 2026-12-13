# Chat domain

The household's rooms: messages, threads, reactions, read markers, and agents' answers.

- **One store for each signed-in member.** `ChatProvider` (mounted in `routes/_layout.tsx`, above the pages) makes it in render and starts it in an effect. Its context value never changes, so a component re-renders only for the hook it uses: `useChat` (rooms and messages), `useAnswers` (streams), `useUnread` (the sidebar's badge), `useChatStore` (only to call it).
- **Addresses:** `/chat` is the room list (a wide screen goes to the first room), `/chat/<room>`, and `?thread=<message>` for its thread. `ChatPage` is the rooms column, `RoomPage` the room. An address that isn't a room I can read goes to `/chat`, but only once the store has `caughtUp`: until then the cache may just not have it. If chat opened the room, it goes back in the history (`LeaveRoom`). A thread sits beside the room on a wide screen and over it otherwise; the room stays mounted under it, hidden, so it keeps its place and isn't marked read.
- **Back** (`BackLink`): closing a thread, or "Back to rooms", goes back in the history if the entry says that chat opened it from there (`openedFrom` in its state), and otherwise replaces the address. Open a thread with `ThreadLink`, which records that and the link to give the focus back to.
- **Drafts** are in memory in the context, by room and thread, so they outlive the page. Each member has their own.
- **What a room shows** is worked out in `hooks/timeline.ts`. New is measured from my marker as it was when the room opened (`OpenRoom`), so "New" and "1 new" stay when the marker moves. What arrives while I am reading (tab visible, at the bottom) is never new, once the store has `caughtUp`: what the first sync after opening or returning brings was waiting. Never compare a message's time with the device's clock.
- **A room renders its newest 200 items**, and a thread too (`useShownItems`). Scrolling to the top, or the button, shows 200 more of what is loaded, and asks the server only when none are left. Once someone scrolls up nothing they were shown is cut off, until they are back at the bottom. So the "New" line can be above what is rendered.
- **One message must not render the others.** `MessageItem` is memoised by what its message says, because every fold makes new objects. Never give it the members, or me: read markers move all the time. What needs them reads `MembersContext`. And nothing in it may depend on the clock by itself: the day comes from `useToday`, as a prop.
- **A message's menus** exist only while they are open (`MessageMenu`). A Chakra `Menu.Root` on every message made long rooms slow.
- **Scrolling** is `useStickyScroll`: at the bottom it stays there, otherwise what is being read stays put: the first item that was in view and is still there, because the "New" line and an old thread's row can go when older messages load. A new message of mine goes to the bottom, once for each `clientId`. The browser's own scroll anchoring is off, because they differ. Anything that briefly changes the size of the list, as Chakra's `autoresize` did, breaks this.
- **The marker** (`useReadMarker`) moves only with the tab visible and the room uncovered and at its bottom, once for each newest message. A failure is tried again after 30 seconds.
- **Agents** (`createAnswers` in `useAnswers.ts`). When a message leaves the store's `sending` because it is stored, the browser that sent it starts a run (`POST /api/runs`) for each of `agentsToAnswer`. That covers a post, a retry, and a post whose answer was lost but which a sync brings.
  - The runner saves the answer; the stream only fills the wait, in the same thread or room as the question. It goes in the same step in which the saved message arrives, whichever comes first.
  - The saved message is the agent's whose `clientId` is the run's id (`isSavedAs`). Never match by text: an agent can answer two people at once.
  - If the stream is lost it says "<name> couldn't answer." until the saved answer turns up, or more is written there. After a refusal (4xx) there is no run, so only writing more clears it.
  - If the start itself got no answer, or a 5xx, there may be a run with an id nobody knows. Only then is the agent's next message there taken for the answer, and for one only, the older first. A start is given up after 35 seconds.
- **What a person does can fail** (`useAttempt`): it is said where they did it, and the button works again.
- Names come from the room's members (`nameOf`): with Cognito the session knows only the signed-in person.
- **Message text** goes through `MessageText` everywhere, streams included.
- **`store/`** keeps the rooms in the browser's DuckDB. `openChatStore(memberId, client)` puts it together; the rules are in `chatStore.ts`, plain TypeScript so they can be tested.
  - Every event goes through `receive`, whatever brought it. Positions (`from`, `cursor`) move only once the events are in the table.
  - **A room's `cursor` comes only from a page or a sync**, never from the table: your own post can be newer than messages you haven't fetched, and a sync from there would skip them for good.
  - `from` and `atStart` claim history without gaps. A thread's first message from before `from` doesn't count, and trimming the cache to 300 events a room moves `from` up.
  - **Messages are sent one at a time in each room** (`sendInOrder`): the server orders them by when each arrives, and requests overtake each other. One that fails lets the next go, and a retry joins the end.
  - Nothing syncs, posts or writes until the cache is in: a late cache would otherwise replace what a sync brought.
  - Work that takes turns (`inTurn`) waits only for the event table, never for the API or the device's storage, which can be stuck for good. Cache snapshots are taken in turn and written outside it.
  - If DuckDB stops, the store is `failed` until `start()`, which fills a new table.
  - The cache (`chat.json`) is one member's, deleted at sign-out or a switch. A file that doesn't parse is no cache.
