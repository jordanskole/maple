import { ApiRequestError, ApiUnreachableError } from "@maple/identity";
import {
  foldChatEvents,
  unreadMessages,
  type ChatMessage,
  type CloudEvent,
  type ReactRequest,
  type Room,
  type SyncResponse,
} from "@maple/schema";
import { DuckDbStoppedError } from "~/lib/duckdb";
import { createQueue } from "~/lib/queue";
import { within } from "~/lib/within";
import type { ChatApi } from "../api/client";
import type { CachedChat, ChatCache } from "./chatCache";
import type { EventTable } from "./eventTable";

export type RoomView = Room & {
  messages: ChatMessage[];
  unread: number;
  /**
   * How far back the history goes without a gap. A message from before it, such as an old thread's first, may be here
   * while others from around it aren't.
   */
  from: string;
  /** Whether nothing older is left to load. */
  atStart: boolean;
};

/** A message of mine that isn't stored yet, as far as this browser knows. */
export type SendingMessage = { clientId: string; roomId: string; parentId: string | null; body: string; failed: boolean };

export type ChatState = {
  /** `failed`: DuckDB couldn't start, or has stopped. Nothing is sent or synced until `start` is called again and works. */
  status: "opening" | "ready" | "failed";
  /** The last sync failed. What is shown may be behind. */
  offline: boolean;
  /**
   * A sync asked since `start`, and since watching last began, has brought everything there was. Before that a room may
   * be missing only because the cache doesn't have it, and a message that comes may have been waiting.
   */
  caughtUp: boolean;
  rooms: RoomView[];
  sending: SendingMessage[];
};

export type ChatStore = ReturnType<typeof createChatStore>;

type HeldRoom = {
  room: Room;
  /** How far back the history goes without a gap. A thread's first message from before it doesn't count. */
  from: string;
  atStart: boolean;
  /**
   * The newest event id that a page or a sync brought. Never one from a post's answer: that can be newer than messages
   * from others which haven't been fetched, and a sync from there would skip them for good.
   */
  cursor: string | null;
  /** The events in the table. */
  ids: ReadonlySet<string>;
  messages: ChatMessage[];
};

const SYNC_MS = 5_000;
const MAX_SYNC_MS = 60_000;
const CACHE_WRITE_MS = 1_000;
/** Storage that is stuck is the same as no cache. */
const CACHE_READ_LIMIT_MS = 5_000;

/** Ids sort by time. */
const newestId = (cursor: string | null, events: readonly CloudEvent[]): string | null =>
  events.reduce((newest, { id }) => (newest === null || id > newest ? id : newest), cursor);

/**
 * One member's chat: the rooms they can read, kept in the browser's event table, filled from the device's cache and
 * then by syncing. Kept out of React so the order of events can be tested.
 */
export function createChatStore({
  memberId,
  api,
  openTable,
  cache,
}: {
  memberId: string;
  api: ChatApi;
  openTable: () => Promise<EventTable>;
  cache: ChatCache;
}) {
  let state: ChatState = { status: "opening", offline: false, caughtUp: false, rooms: [], sending: [] };
  const listeners = new Set<() => void>();

  // Every start and stop takes the next number. Whatever comes back to an older one is ignored.
  let latest = 0;
  const sinceNow = () => {
    const turn = latest;
    return () => turn !== latest;
  };

  /** Null until it has opened, and once stopped. */
  let table: EventTable | null = null;
  /** Once the cache is in, or there is none: a late cache would replace what a sync had brought. `rooms` is empty until then. */
  let isOpen = false;
  let rooms = new Map<string, HeldRoom>();
  /** Whether the table may still hold events of a room that was lost. */
  let hasLostEvents = false;
  // Everything that changes the table or `rooms` takes turns, so neither changes under a job that waits for the table.
  // A job may wait for nothing else: one that never ended would stop chat for good. The table always answers, or
  // rejects once DuckDB's worker is gone.
  const inTurn = createQueue();

  let watching = false;
  /** Goes up each time watching begins: a sync asked before that doesn't catch up. */
  let watchings = 0;
  let failures = 0;
  let syncing: Promise<void> | null = null;
  let syncAgain = false;
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  let cacheTimer: ReturnType<typeof setTimeout> | undefined;
  let isWriting = false;
  /** The newest snapshot for the cache, waiting for the write under way. It takes the place of an older one. */
  let nextWrite: CachedChat | null = null;
  const loadingOlder = new Map<string, Promise<void>>();
  /**
   * One for each room. The server orders messages by when each reaches it, and a later request can overtake an earlier
   * one, so a message is sent once the one before it is stored or has failed.
   */
  let sendQueues = new Map<string, ReturnType<typeof createQueue>>();

  function set(change: Partial<ChatState>) {
    const next = { ...state, ...change };
    const keys = ["status", "offline", "caughtUp", "rooms", "sending"] as const;
    if (keys.every((key) => next[key] === state[key])) return;
    state = next;
    for (const listener of listeners) listener();
  }

  /** My message with this `clientId`, if it is stored. */
  function messageOf(roomId: string, clientId: string): ChatMessage | null {
    return rooms.get(roomId)?.messages.find((m) => m.clientId === clientId && m.authorId === memberId) ?? null;
  }

  // Which held room each view was made from: a held room is replaced, never changed.
  const viewed = new WeakMap<RoomView, HeldRoom>();

  /** Puts `rooms` into the state, keeping the same objects for what hasn't changed, and drops what is no longer being sent. */
  function show(change: Partial<ChatState> = {}) {
    const before = new Map(state.rooms.map((view) => [view.id, view]));
    const views = [...rooms.values()].map((held) => {
      const old = before.get(held.room.id);
      return old && viewed.get(old) === held ? old : viewOf(held);
    });
    const same = views.length === state.rooms.length && views.every((view, i) => view === state.rooms[i]);
    const sending = state.sending.filter((message) => rooms.has(message.roomId) && !messageOf(message.roomId, message.clientId));
    set({
      ...change,
      rooms: same ? state.rooms : views,
      sending: sending.length === state.sending.length ? state.sending : sending,
    });
  }

  function viewOf(held: HeldRoom): RoomView {
    const { room, messages, from, atStart } = held;
    const me = room.members.find((member) => member.principalId === memberId);
    const view = { ...room, messages, from, atStart, unread: unreadMessages(messages, me).length };
    viewed.set(view, held);
    return view;
  }

  /** Replaces a held room if the change is one. */
  function hold(id: string, next: HeldRoom) {
    const now = rooms.get(id);
    const keys = ["room", "from", "atStart", "cursor", "ids", "messages"] as const;
    if (!now || keys.some((key) => now[key] !== next[key])) rooms.set(id, next);
  }

  /**
   * The one way in for events, whatever brought them. Call it in turn. `settle` says what they mean for the rooms, such
   * as a new cursor. It runs once they are safely in the table and folded, so a failure before that changes nothing and
   * the same events are asked for again. What it returns goes into the state with them.
   */
  async function receive(events: readonly CloudEvent[], settle: () => Partial<Omit<ChatState, "rooms" | "sending">> | void): Promise<void> {
    const isStale = sinceNow();
    if (!table) return;
    const here = table;
    const fresh = events.filter((event) => event.roomid !== undefined && !rooms.get(event.roomid)?.ids.has(event.id));
    if (fresh.length > 0) await here.merge(fresh);
    const folded = new Map<string, Pick<HeldRoom, "ids" | "messages">>();
    for (const roomId of new Set(fresh.flatMap((event) => event.roomid ?? []))) {
      const all = await here.ofRoom(roomId);
      folded.set(roomId, { ids: new Set(all.map((event) => event.id)), messages: foldChatEvents(all) });
    }
    if (isStale()) return;
    const before = rooms;
    rooms = new Map(rooms);
    const change = settle();
    for (const [roomId, contents] of folded) {
      const held = rooms.get(roomId);
      if (held) rooms.set(roomId, { ...held, ...contents });
    }
    const changed = rooms.size !== before.size || [...rooms].some(([id, held]) => before.get(id) !== held);
    show(change ?? {});
    if (changed) scheduleCacheWrite();
  }

  function scheduleCacheWrite() {
    cacheTimer ??= setTimeout(() => void writeCache(), CACHE_WRITE_MS);
  }

  /** Takes a snapshot in turn, and leaves the writing for after it. */
  async function writeCache(): Promise<void> {
    clearTimeout(cacheTimer);
    cacheTimer = undefined;
    const isStale = sinceNow();
    await inTurn(async () => {
      if (isStale() || !table) return;
      const here = table;
      const held = [...rooms.values()];
      const events = (await Promise.all(held.map(({ room }) => here.ofRoom(room.id)))).flat();
      if (isStale()) return;
      nextWrite = { rooms: held.map(({ room, from, atStart, cursor }) => ({ ...room, from, atStart, cursor })), events };
      void writeSnapshots();
    }).catch(() => {}); // Without it the next visit only has more to fetch.
  }

  /** Writes one snapshot at a time, so they reach the file in order. Storage can be stuck for good, so nothing waits for this. */
  async function writeSnapshots(): Promise<void> {
    if (isWriting) return;
    isWriting = true;
    while (nextWrite) {
      const snapshot = nextWrite;
      nextWrite = null;
      await cache.write(snapshot).catch(() => {});
    }
    isWriting = false;
  }

  /** Takes in a sync's answer. `isCurrent`: it was asked since watching began. True when there is more to ask for now. */
  async function receiveSync(answer: SyncResponse, isCurrent: () => boolean): Promise<boolean> {
    const isStale = sinceNow();
    return inTurn(async () => {
      if (isStale() || !table) return false;
      const readable = new Set(answer.rooms.map((room) => room.id));
      const lost = [...rooms.keys()].some((id) => !readable.has(id));
      if (lost) {
        // Off the screen first, whatever happens to the rest of the answer.
        rooms = new Map([...rooms].filter(([id]) => readable.has(id)));
        show();
        // At once, not in a second: its messages shouldn't stay on the device. It waits its turn, so it comes after this.
        void writeCache();
        hasLostEvents = true;
      }
      if (hasLostEvents) {
        // Until it has worked: should it fail, this sync has too, and the next one tries again.
        await table.keepRooms([...readable]);
        if (isStale()) return false;
        hasLostEvents = false;
      }

      let more = false;
      const events = answer.rooms.flatMap((room) => [
        ...(room.page ? [...room.page.threadStarts, ...room.page.events] : []),
        ...room.threadStarts,
        ...room.events,
      ]);
      const settle = () => {
        const before = rooms;
        rooms = new Map();
        for (const { page, events: newer, threadStarts: _threadStarts, more: hasMore, ...room } of answer.rooms) {
          const held = before.get(room.id);
          // A room is sent without a page only when we sent a cursor for it, so it is held.
          const history = page ?? held;
          if (!history) continue;
          const cursor = newestId(held?.cursor ?? null, page ? page.events : newer);
          if (hasMore && cursor !== held?.cursor) more = true;
          if (held) rooms.set(room.id, held);
          hold(room.id, {
            room: held ? latestRoom(held.room, room) : room,
            // A page takes the place of the history before it. It comes only while there is no cursor, so nothing says
            // how far that history reached, and messages may lie between the two.
            from: history.from,
            atStart: history.atStart,
            cursor,
            ids: held?.ids ?? new Set(),
            messages: held?.messages ?? [],
          });
        }
        return { status: "ready", offline: false, caughtUp: state.caughtUp || (!more && isCurrent()) } as const;
      };
      await receive(events, settle);
      return more;
    });
  }

  /**
   * The room as a sync describes it, or the same object if nothing is new. My marker never goes back: the sync may have
   * been asked before I read.
   */
  function latestRoom(held: Room, synced: Room): Room {
    const mine = held.members.find((member) => member.principalId === memberId)?.lastReadAt ?? null;
    const room = mine === null ? synced : withMyMarker(synced, mine);
    return JSON.stringify(room) === JSON.stringify(held) ? held : room;
  }

  /** The room with my marker moved up to `lastReadAt`, or the same room if it is already there. */
  function withMyMarker(room: Room, lastReadAt: string): Room {
    const me = room.members.find((member) => member.principalId === memberId);
    if (!me || (me.lastReadAt !== null && Date.parse(me.lastReadAt) >= Date.parse(lastReadAt))) return room;
    return { ...room, members: room.members.map((member) => (member === me ? { ...me, lastReadAt } : member)) };
  }

  /** Syncs now, or again as soon as the one under way is done, since that may have been asked too early. */
  function syncNow(): Promise<void> {
    if (!isOpen) return Promise.resolve();
    clearTimeout(syncTimer);
    if (syncing) {
      syncAgain = true;
      return syncing;
    }
    const isStale = sinceNow();
    syncing = runSyncs(isStale).then(() => {
      if (isStale()) return;
      syncing = null;
      // Asked for after the last round looked, and before this ran.
      if (syncAgain) return syncNow();
      if (watching) syncTimer = setTimeout(() => void syncNow(), Math.min(SYNC_MS * 2 ** failures, MAX_SYNC_MS));
    });
    return syncing;
  }

  /** Never rejects. */
  async function runSyncs(isStale: () => boolean): Promise<void> {
    let more: boolean;
    do {
      syncAgain = false;
      more = false;
      try {
        const after = [...rooms].flatMap(([id, { cursor }]) => (cursor === null ? [] : [[id, cursor] as const]));
        const asked = watchings;
        const answer = await api.sync(Object.fromEntries(after));
        if (isStale()) return;
        more = await receiveSync(answer, () => asked === watchings);
        if (isStale()) return;
        failures = 0;
      } catch (error) {
        if (isStale()) return;
        // A bug would otherwise only look like being offline. Never its message, which may quote chat.
        if (!(error instanceof ApiRequestError || error instanceof ApiUnreachableError))
          console.error("Chat couldn't sync:", error instanceof Error ? error.name : "not an Error");
        failures++;
        set({ status: "ready", offline: true });
      }
    } while (more || syncAgain);
  }

  /** The answer, or null when the store was stopped meanwhile, which nobody is waiting for. */
  async function unlessStopped<T>(asked: Promise<T>): Promise<T | null> {
    const isStale = sinceNow();
    try {
      const answer = await asked;
      return isStale() ? null : answer;
    } catch (error) {
      if (isStale()) return null;
      throw error;
    }
  }

  /** Takes in events of one room, unless it was lost, or the store stopped, while they were on their way. */
  function receiveInRoom(roomId: string, events: readonly CloudEvent[], settle: () => void = () => {}): Promise<void> {
    const isStale = sinceNow();
    return inTurn(async () => {
      if (!isStale() && rooms.has(roomId)) await receive(events, settle);
    });
  }

  function markFailed(clientId: string) {
    if (state.sending.some((message) => message.clientId === clientId))
      set({ sending: state.sending.map((message) => (message.clientId === clientId ? { ...message, failed: true } : message)) });
  }

  /** Sends a message of `sending` when its turn comes, unless it was discarded, or a sync brought it, meanwhile. */
  function sendInOrder(message: SendingMessage): Promise<ChatMessage | null> {
    const { clientId, roomId } = message;
    const isStale = sinceNow();
    const inOrder = sendQueues.get(roomId) ?? createQueue();
    sendQueues.set(roomId, inOrder);
    return inOrder(async () => {
      if (isStale()) return null;
      return state.sending.some((each) => each.clientId === clientId) ? send(message) : messageOf(roomId, clientId);
    });
  }

  async function send({ clientId, roomId, parentId, body }: SendingMessage): Promise<ChatMessage | null> {
    const isStale = sinceNow();
    try {
      const event = await api.post(roomId, { body, clientId, parentId });
      if (isStale()) return null;
      await receiveInRoom(roomId, [event]);
      if (isStale()) return null;
      void syncNow();
    } catch {
      if (isStale()) return null;
      // A sync may have brought it while its answer was lost, and then it isn't there to mark.
      markFailed(clientId);
    }
    return messageOf(roomId, clientId);
  }

  /** Loads one older page, or with `to`, as many as it takes to reach that time. */
  async function loadBack(roomId: string, to?: Date): Promise<void> {
    const isStale = sinceNow();
    for (;;) {
      const held = rooms.get(roomId);
      if (isStale() || !held || held.atStart) return;
      const before = held.from;
      if (to && Date.parse(before) <= to.getTime()) return;
      const page = await unlessStopped(api.older(roomId, { before, ...(to ? { to: to.toISOString() } : {}) }));
      if (!page) return;
      await receiveInRoom(roomId, [...page.threadStarts, ...page.events], () => {
        const now = rooms.get(roomId);
        // A sync's page may have taken the history's place meanwhile, with a gap between it and this one.
        if (now && Date.parse(before) >= Date.parse(now.from)) hold(roomId, { ...now, from: page.from, atStart: page.atStart });
      });
      // One page is enough without `to`. One that gets no further back would only come again.
      if (!to || rooms.get(roomId)?.from === before) return;
    }
  }

  /** Forgets everything under way. */
  function cancel() {
    latest++;
    clearTimeout(syncTimer);
    clearTimeout(cacheTimer);
    cacheTimer = undefined;
    nextWrite = null;
    syncing = null;
    syncAgain = false;
    failures = 0;
    loadingOlder.clear();
    // New ones: a request that never ends would hold up what is sent after the next start.
    sendQueues = new Map();
    table = null;
    isOpen = false;
    hasLostEvents = false;
  }

  /** Whether the room can be asked about now: not before the cache is in, nor once stopped. */
  const canAsk = (roomId: string) => isOpen && rooms.has(roomId);

  /** What was on its way has nobody waiting for it now. Sending it again is safe: it keeps its clientId. */
  const unsent = () => state.sending.map((message) => ({ ...message, failed: true }));

  /** The table, which ends this run of the store if DuckDB stops: everything after would fail too. */
  function watched(opened: EventTable): EventTable {
    const isStale = sinceNow();
    const watch = async <T>(asked: Promise<T>): Promise<T> => {
      try {
        return await asked;
      } catch (error) {
        if (error instanceof DuckDbStoppedError && !isStale()) {
          cancel();
          set({ status: "failed", offline: false, sending: unsent() });
        }
        throw error;
      }
    };
    return {
      merge: (events) => watch(opened.merge(events)),
      ofRoom: (roomId) => watch(opened.ofRoom(roomId)),
      keepRooms: (roomIds) => watch(opened.keepRooms(roomIds)),
    };
  }

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Opens the table, shows the cache, then syncs once. Never rejects; after `failed` or a stop, call it again. */
    async start(): Promise<void> {
      cancel();
      const isStale = sinceNow();
      rooms = new Map();
      set({ status: "opening", offline: false, caughtUp: false, rooms: [], sending: unsent() });
      try {
        const opened = await openTable();
        if (isStale()) return;
        table = watched(opened);
      } catch {
        if (!isStale()) set({ status: "failed" });
        return;
      }
      const cached = await within(CACHE_READ_LIMIT_MS, cache.read(), null);
      if (isStale()) return;
      if (cached) {
        const settle = () => {
          isOpen = true;
          for (const { from, atStart, cursor, ...room } of cached.rooms)
            rooms.set(room.id, { room, from, atStart, cursor, ids: new Set(), messages: [] });
          return { status: "ready" } as const;
        };
        // A cache that can't be used is the same as none.
        await inTurn(() => receive(cached.events, settle)).catch(() => {});
        if (isStale()) return;
      }
      isOpen = true;
      await syncNow();
    },
    /** Ignores whatever is still under way, and empties the page's table: the next person's chat may use it. */
    stop(): void {
      const last = table;
      cancel();
      void last?.keepRooms([]).catch(() => {});
    },
    /** Whether chat is on screen: syncs at once, then every 5 seconds until it is not. */
    setWatching(on: boolean): void {
      if (on === watching) return;
      watching = on;
      if (on) {
        watchings++;
        set({ caughtUp: false });
        void syncNow();
      } else clearTimeout(syncTimer);
    },
    /** Shows the message as sending at once, and sends it after those before it in the room. Null when it failed; it is then kept in `sending` for `retry` or `discard`. */
    async post(roomId: string, body: string, parentId: string | null): Promise<ChatMessage | null> {
      if (!canAsk(roomId)) return null;
      const message: SendingMessage = { clientId: crypto.randomUUID(), roomId, parentId, body, failed: false };
      set({ sending: [...state.sending, message] });
      return sendInOrder(message);
    },
    /**
     * Sends a failed message again, after those already waiting, with the same `clientId`, so it shows once even if the
     * first try was stored.
     */
    async retry(clientId: string): Promise<ChatMessage | null> {
      const message = state.sending.find((each) => each.clientId === clientId);
      if (!message?.failed || !canAsk(message.roomId)) return null;
      const again = { ...message, failed: false };
      set({ sending: [...state.sending.filter((each) => each !== message), again] });
      return sendInOrder(again);
    },
    /** Forgets a message. One that is still waiting for its turn is never sent. */
    discard(clientId: string): void {
      set({ sending: state.sending.filter((message) => message.clientId !== clientId) });
    },
    /** Shown once the server has confirmed it. Rejects when that fails. */
    async react(roomId: string, messageId: string, emoji: ReactRequest["emoji"], on: boolean): Promise<void> {
      if (!canAsk(roomId)) return;
      const event = await unlessStopped(api.react(roomId, messageId, { emoji, on }));
      if (event) await receiveInRoom(roomId, [event]);
    },
    /** Loads the page before what is loaded, or with `to`, back to that time. Rejects when that fails. */
    async loadOlder(roomId: string, to?: Date): Promise<void> {
      if (!canAsk(roomId)) return;
      const underWay = loadingOlder.get(roomId);
      if (underWay && !to) return underWay;
      const loading = (underWay ?? Promise.resolve()).catch(() => {}).then(() => loadBack(roomId, to));
      loadingOlder.set(roomId, loading);
      try {
        await loading;
      } finally {
        if (loadingOlder.get(roomId) === loading) loadingOlder.delete(roomId);
      }
    },
    /** Moves my marker to the server's answer. Rejects when that fails. */
    async markRead(roomId: string, eventId: string): Promise<void> {
      if (!canAsk(roomId)) return;
      const answer = await unlessStopped(api.markRead(roomId, eventId));
      const held = rooms.get(roomId);
      if (!answer || !held) return;
      hold(roomId, { ...held, room: withMyMarker(held.room, answer.lastReadAt) });
      show();
      scheduleCacheWrite();
    },
    /** Joins a public room, then syncs for its new member list. Rejects when joining fails. */
    async join(roomId: string): Promise<void> {
      if (!canAsk(roomId)) return;
      await unlessStopped(api.join(roomId));
      await syncNow();
    },
  };
}
