import { ApiRequestError, ApiUnreachableError } from "@maple/identity";
import {
  createMessagePosted,
  createReaction,
  MESSAGE_POSTED,
  MessagePostedDataSchema,
  timeOfEventId,
  type ChatPage,
  type CloudEvent,
  type Room,
  type RoomMember,
} from "@maple/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFolder, filesIn, navigatorWith, type FakeFolder } from "~/lib/fakeStorage";
import { DuckDbStoppedError } from "~/lib/duckdb";
import { keepOnly, writePrivate } from "~/lib/privateCache";
import type { ChatApi } from "../api/client";
import { createChatCache, type CachedChat, type ChatCache } from "./chatCache";
import { createChatStore, type RoomView } from "./chatStore";
import type { EventTable } from "./eventTable";

const householdId = "0190a000-0000-7000-8000-0000000000ff";
const ME = "0190a000-0000-7000-8000-000000000001";
const OTHER = "0190a000-0000-7000-8000-000000000002";
const FAMILY = "0190a000-0000-7000-8000-00000000000a";
const PRIVATE = "0190a000-0000-7000-8000-00000000000b";
const T0 = Date.parse("2026-12-12T14:00:00.000Z");
const at = (second: number) => new Date(T0 + second * 1000);
const iso = (second: number) => at(second).toISOString();

const member = (principalId: string, lastReadAt: string | null = null): RoomMember => ({
  principalId,
  kind: "member",
  displayName: principalId === ME ? "Parent A" : "Parent B",
  handle: null,
  removed: false,
  joinedAt: iso(-100_000),
  lastReadAt,
});
const room = (id: string, over: Partial<Room> = {}): Room => ({
  id,
  name: id === FAMILY ? "Family" : "Parent A & Agent A",
  visibility: id === FAMILY ? "public" : "private",
  createdAt: iso(-100_000),
  members: [member(ME), member(OTHER)],
  ...over,
});

type PostOptions = { by?: string; parentId?: string | null; clientId?: string; roomId?: string };
const post = (second: number, body: string, { by = OTHER, parentId = null, clientId = crypto.randomUUID(), roomId = FAMILY }: PostOptions = {}) =>
  createMessagePosted({ householdId, roomId, principalId: by, at: at(second) }, { body, parentId, clientId });

/** The API's rules for pages and syncs, over events in memory. */
function fakeServer(rooms: Room[], events: CloudEvent[]) {
  const server = { rooms, events, limit: 500, up: true };
  const sorted = (roomId: string) => server.events.filter((e) => e.roomid === roomId).sort((a, b) => (a.id < b.id ? -1 : 1));
  const startsOf = (roomId: string, page: CloudEvent[]) => {
    const parents = page.flatMap((e) => (e.type === MESSAGE_POSTED ? (MessagePostedDataSchema.parse(e.data).parentId ?? []) : []));
    return sorted(roomId).filter((e) => parents.includes(e.id) && !page.includes(e));
  };
  const pageBefore = (roomId: string, before: number): ChatPage => {
    const older = sorted(roomId).filter((e) => timeOfEventId(e.id).getTime() < before);
    const page = older.slice(-server.limit);
    const cut = older.length > server.limit;
    const from = cut ? new Date(timeOfEventId(page[0]!.id).getTime() + 1).toISOString() : server.rooms.find((r) => r.id === roomId)!.createdAt;
    return { events: page, threadStarts: startsOf(roomId, page), from, atStart: !cut };
  };
  const reachable = () => {
    if (!server.up) throw new ApiUnreachableError();
  };
  const add = (event: CloudEvent) => {
    server.events.push(event);
    return event;
  };
  let second = 1000;
  const api = {
    sync: vi.fn(async (after) => {
      reachable();
      return {
        rooms: server.rooms.map((r) => {
          const last = after[r.id];
          if (last === undefined) return { ...r, page: pageBefore(r.id, Infinity), events: [], threadStarts: [], more: false };
          const overlap = sorted(r.id).filter((e) => e.id <= last && timeOfEventId(e.id).getTime() >= timeOfEventId(last).getTime() - 60_000);
          const newer = sorted(r.id).filter((e) => e.id > last);
          const page = [...overlap, ...newer.slice(0, server.limit)];
          return { ...r, page: null, events: page, threadStarts: startsOf(r.id, page), more: newer.length > server.limit };
        }),
      };
    }),
    older: vi.fn(async (roomId, { before }) => {
      reachable();
      return pageBefore(roomId, Date.parse(before));
    }),
    post: vi.fn(async (roomId, { body, clientId, parentId }) => {
      reachable();
      return add(post(second++, body, { by: ME, roomId, clientId, parentId }));
    }),
    react: vi.fn(async (roomId, messageId, { emoji, on }) => {
      reachable();
      return add(createReaction({ householdId, roomId, principalId: ME, at: at(second++) }, messageId, on, emoji));
    }),
    markRead: vi.fn(async (_roomId, eventId) => {
      reachable();
      return { lastReadAt: timeOfEventId(eventId).toISOString() };
    }),
    join: vi.fn(async () => reachable()),
  } satisfies ChatApi;
  return { server, api, add };
}

/** An event table in memory. */
function fakeTable() {
  const rows = new Map<string, CloudEvent>();
  const table = {
    merge: vi.fn(async (events: readonly CloudEvent[]) => {
      for (const event of events) if (!rows.has(event.id)) rows.set(event.id, event);
    }),
    ofRoom: vi.fn(async (roomId: string) => [...rows.values()].filter((e) => e.roomid === roomId).sort((a, b) => (a.id < b.id ? -1 : 1))),
    keepRooms: vi.fn(async (roomIds: readonly string[]) => {
      for (const [id, event] of rows) if (!roomIds.includes(event.roomid!)) rows.delete(id);
    }),
  } satisfies EventTable;
  return { table, rows };
}

let root: FakeFolder;
beforeEach(async () => {
  vi.useFakeTimers({ now: at(2000) });
  root = fakeFolder();
  vi.stubGlobal("navigator", navigatorWith(root));
  await keepOnly(ME);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A page load: a new store over the same server and the same device. */
function open(api: ChatApi, cache = createChatCache(ME)) {
  const { table, rows } = fakeTable();
  const openTable = vi.fn(async (): Promise<EventTable> => {
    rows.clear();
    return table;
  });
  const store = createChatStore({ memberId: ME, api, openTable, cache });
  const seen: string[] = [];
  store.subscribe(() => seen.push(store.getState().status));
  const find = (roomId = FAMILY): RoomView => store.getState().rooms.find((r) => r.id === roomId)!;
  const bodies = (roomId = FAMILY) => find(roomId).messages.map((m) => m.body);
  return { store, table, rows, openTable, seen, find, bodies };
}

function setup(events: CloudEvent[] = [], rooms: Room[] = [room(FAMILY)]) {
  const backend = fakeServer(rooms, events);
  return { ...backend, ...open(backend.api) };
}

/** Lets promises settle, and the cache be written. */
const settle = () => vi.advanceTimersByTimeAsync(1500);

/** Holds the next call until the test answers it as the server then would, or fails it. */
function hold<A extends unknown[], T>(call: ReturnType<typeof vi.fn<(...args: A) => Promise<T>>>) {
  const answer = call.getMockImplementation()!;
  let release!: () => void;
  let fail!: (error: Error) => void;
  call.mockImplementationOnce(async (...args: A) => {
    const answered = await answer(...args);
    await new Promise<void>((resolve, reject) => {
      release = resolve;
      fail = reject;
    });
    return answered;
  });
  return { release: () => release(), fail: () => fail(new Error("timed out")) };
}

const cacheFile = () => Object.values(filesIn(root))[0] ?? "";

describe("opening", () => {
  it("shows the cache before the first sync answers", async () => {
    const { api, store, add } = setup([post(1, "hello")]);
    await store.start();
    await settle();
    store.stop();

    add(post(2, "while away"));
    const held = hold(api.sync);
    const later = open(api);
    const started = later.store.start();
    await vi.waitFor(() => expect(later.store.getState().status).toBe("ready"));
    expect(later.find()).toMatchObject({ name: "Family", unread: 1, atStart: true });
    expect(later.bodies()).toEqual(["hello"]);

    held.release();
    await started;
    expect(later.bodies()).toEqual(["hello", "while away"]);
  });

  it("has caught up once a sync has answered since start(): neither the cache nor a failed sync counts", async () => {
    const { api, server, store } = setup([post(1, "hello")]);
    expect(store.getState().caughtUp).toBe(false);
    server.up = false;
    await store.start();
    expect(store.getState()).toMatchObject({ status: "ready", offline: true, caughtUp: false });
    server.up = true;
    store.setWatching(true);
    await settle();
    expect(store.getState()).toMatchObject({ offline: false, caughtUp: true });
    server.up = false;
    await vi.advanceTimersByTimeAsync(6_000);
    expect(store.getState()).toMatchObject({ offline: true, caughtUp: true });
    server.up = true;

    const held = hold(api.sync);
    const started = store.start();
    expect(store.getState()).toMatchObject({ status: "opening", caughtUp: false });
    await vi.waitFor(() => expect(store.getState().status).toBe("ready"));
    expect(store.getState()).toMatchObject({ rooms: [{ name: "Family" }], caughtUp: false });
    held.release();
    await started;
    expect(store.getState().caughtUp).toBe(true);
    store.stop();
  });

  it("has to catch up again when watching begins, with a sync asked after that, and all of its pages", async () => {
    const { api, server, store, add, bodies } = setup([post(1, "hello")]);
    await store.start();
    expect(store.getState().caughtUp).toBe(true);

    const early = hold(api.sync);
    const joined = store.join(FAMILY);
    await vi.waitFor(() => expect(api.sync).toHaveBeenCalledTimes(2));
    server.limit = 1;
    add(post(2, "a"));
    add(post(3, "b"));
    const seen: [boolean, number][] = [];
    store.subscribe(() => seen.push([store.getState().caughtUp, bodies().length]));
    store.setWatching(true);
    expect(store.getState().caughtUp).toBe(false);
    early.release();
    await joined;
    await settle();
    expect(bodies()).toEqual(["hello", "a", "b"]);
    // The first two answers were asked too early, or left more to fetch.
    expect(seen.filter(([, count]) => count < 3).every(([caughtUp]) => !caughtUp)).toBe(true);
    expect(store.getState().caughtUp).toBe(true);

    // Looking away changes nothing by itself.
    store.setWatching(false);
    expect(store.getState().caughtUp).toBe(true);
    store.stop();
  });

  it("is opening until the first sync answers when nothing is cached", async () => {
    const { api, store, bodies } = setup([post(1, "hello")]);
    const held = hold(api.sync);
    const started = store.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(store.getState()).toMatchObject({ status: "opening", rooms: [] });
    held.release();
    await started;
    expect(store.getState().status).toBe("ready");
    expect(bodies()).toEqual(["hello"]);
  });

  it("isn't left opening when the first sync fails with nothing cached", async () => {
    const { server, store } = setup();
    server.up = false;
    await store.start();
    expect(store.getState()).toMatchObject({ status: "ready", offline: true, rooms: [] });
  });

  it("opens without a cache when the file is damaged", async () => {
    await writePrivate(ME, "chat.json", '{"v":1,"rooms":{"half a fi');
    const { store, bodies } = setup([post(1, "hello")]);
    await store.start();
    expect(store.getState()).toMatchObject({ status: "ready", offline: false });
    expect(bodies()).toEqual(["hello"]);
    await settle();
    expect(JSON.parse(cacheFile())).toMatchObject({ v: 1 });
  });

  it("opens without a cache when its events can't be merged", async () => {
    const { api, store } = setup([post(1, "hello")]);
    await store.start();
    await settle();
    const later = open(api);
    later.table.merge.mockRejectedValueOnce(new Error("no"));
    await later.store.start();
    expect(api.sync).toHaveBeenLastCalledWith({});
    expect(later.bodies()).toEqual(["hello"]);
  });

  it("says when DuckDB can't start, and can be started again", async () => {
    const { store, openTable, bodies, api } = setup([post(1, "hello")]);
    openTable.mockRejectedValueOnce(new Error("no wasm"));
    await store.start();
    expect(store.getState()).toMatchObject({ status: "failed", rooms: [] });
    expect(api.sync).not.toHaveBeenCalled();
    const again = store.start();
    expect(store.getState().status).toBe("opening");
    await again;
    expect(store.getState().status).toBe("ready");
    expect(bodies()).toEqual(["hello"]);
  });
});

describe("before the cache is in", () => {
  /** A device that cached both rooms, opened again once the private one is lost, with the cache read held back. */
  async function reopened() {
    const backend = setup([post(1, "hello"), post(2, "a secret", { roomId: PRIVATE })], [room(FAMILY), room(PRIVATE)]);
    await backend.store.start();
    await settle();
    backend.store.stop();
    backend.server.rooms = [room(FAMILY)];
    backend.add(post(3, "while away"));
    backend.api.sync.mockClear();

    const cache = createChatCache(ME);
    let release!: () => void;
    const read = cache.read;
    cache.read = async () => {
      const cached = await read();
      await new Promise<void>((resolve) => (release = resolve));
      return cached;
    };
    const write = vi.spyOn(cache, "write");
    const page = open(backend.api, cache);
    const started = page.store.start();
    await vi.advanceTimersByTimeAsync(1);
    return { ...backend, ...page, write, started, release: () => release() };
  }

  it("watching doesn't sync, so a late cache brings back neither a lost room nor an older history", async () => {
    const { store, api, rows, bodies, started, release } = await reopened();
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.sync).not.toHaveBeenCalled();
    release();
    await started;
    await settle();
    expect(api.sync.mock.calls[0]![0]).toHaveProperty(FAMILY);
    expect(store.getState().rooms.map((r) => r.id)).toEqual([FAMILY]);
    expect(bodies()).toEqual(["hello", "while away"]);
    expect([...rows.values()].map((e) => e.roomid)).toEqual([FAMILY, FAMILY]);
    expect(cacheFile()).not.toContain("a secret");
  });

  it("nothing is sent, joined, read or written", async () => {
    const { store, server, api, write, started, release } = await reopened();
    const message = server.events[0]!;
    expect(await store.post(FAMILY, "mine", null)).toBeNull();
    await store.join(FAMILY);
    await store.markRead(FAMILY, message.id);
    await store.react(FAMILY, message.id, "👍", true);
    await store.loadOlder(FAMILY);
    await settle();
    for (const call of [api.sync, api.post, api.join, api.markRead, api.react, api.older, write]) expect(call).not.toHaveBeenCalled();
    release();
    await started;
  });

  it("a cache read that never ends is the same as no cache", async () => {
    const { store, api, bodies, started } = await reopened();
    await vi.advanceTimersByTimeAsync(5000);
    await started;
    expect(api.sync).toHaveBeenCalledWith({});
    expect(store.getState().status).toBe("ready");
    expect(bodies()).toEqual(["hello", "while away"]);
  });
});

describe("when the device's storage is stuck", () => {
  const never = () => new Promise<never>(() => {});

  it("chat goes on, and can be stopped and started", async () => {
    const { server, api, add } = fakeServer([room(FAMILY), room(PRIVATE)], [post(1, "hello"), post(2, "a secret", { roomId: PRIVATE })]);
    const cache = { read: vi.fn(never), write: vi.fn<ChatCache["write"]>(never) };
    const { store, bodies, rows } = open(api, cache);
    void store.start();
    await vi.advanceTimersByTimeAsync(5000);
    store.setWatching(true);
    await settle();
    expect(cache.write).toHaveBeenCalledTimes(1);

    add(post(10, "new"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(bodies()).toEqual(["hello", "new"]);
    const sent = vi.fn();
    void store.post(FAMILY, "mine", null).then(sent);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ body: "mine" }));
    expect(store.getState().sending).toEqual([]);

    server.rooms = [room(FAMILY)];
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getState().rooms.map((r) => r.id)).toEqual([FAMILY]);
    expect([...rows.values()].some((e) => e.roomid === PRIVATE)).toBe(false);

    store.stop();
    void store.start();
    await vi.advanceTimersByTimeAsync(5001);
    expect(store.getState()).toMatchObject({ status: "ready", offline: false });
    expect(bodies()).toEqual(["hello", "new", "mine"]);
  });

  /** A cache whose writes end when the test says so. */
  function heldCache() {
    const written: CachedChat[] = [];
    const ends: ((failed?: boolean) => void)[] = [];
    const cache: ChatCache = {
      read: async () => null,
      write: (chat) => {
        written.push(chat);
        return new Promise((resolve, reject) => ends.push((failed) => (failed ? reject(new Error("no")) : resolve())));
      },
    };
    const holds = (i: number) => ({ rooms: written[i]!.rooms.map((r) => r.id), events: written[i]!.events.length });
    return { cache, written, ends, holds };
  }

  it("has one write under way and the newest one waiting, and ends with the newest", async () => {
    const { server, api, add } = fakeServer([room(FAMILY), room(PRIVATE)], [post(1, "hello"), post(2, "a secret", { roomId: PRIVATE })]);
    const { cache, written, ends, holds } = heldCache();
    const { store } = open(api, cache);
    await store.start();
    store.setWatching(true);
    await settle();
    for (const n of [10, 11, 12]) {
      add(post(n, String(n)));
      await vi.advanceTimersByTimeAsync(7000);
    }
    server.rooms = [room(FAMILY)];
    await vi.advanceTimersByTimeAsync(7000);
    expect(written).toHaveLength(1);
    expect(holds(0)).toEqual({ rooms: [FAMILY, PRIVATE], events: 2 });

    // One that fails doesn't hold up the next.
    ends[0]!(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(written).toHaveLength(2);
    expect(holds(1)).toEqual({ rooms: [FAMILY], events: 4 });
    ends[1]!();
    await vi.advanceTimersByTimeAsync(4000);
    expect(written).toHaveLength(2);
    add(post(20, "later"));
    await vi.advanceTimersByTimeAsync(7000);
    expect(holds(2)).toEqual({ rooms: [FAMILY], events: 5 });
  });

  it("stop() cancels a write that is waiting, and the next start's waits for the one under way", async () => {
    const { api, add } = fakeServer([room(FAMILY)], [post(1, "hello")]);
    const { cache, written, ends, holds } = heldCache();
    const { store } = open(api, cache);
    await store.start();
    store.setWatching(true);
    await settle();
    add(post(10, "new"));
    await vi.advanceTimersByTimeAsync(7000);
    store.stop();
    ends[0]!();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(written).toHaveLength(1);

    await store.start();
    await settle();
    expect(holds(1).events).toBe(2);
    store.stop();
    add(post(20, "later"));
    await store.start();
    await settle();
    expect(written).toHaveLength(2);
    ends[1]!();
    await vi.advanceTimersByTimeAsync(1);
    expect(holds(2).events).toBe(3);
  });
});

describe("when DuckDB stops", () => {
  it("says failed instead of hanging, and start() fills the new table again", async () => {
    const { store, table, rows, api, add, bodies, openTable } = setup([post(1, "hello")]);
    await store.start();
    store.setWatching(true);
    await settle();
    const held = hold(api.post);
    const sent = store.post(FAMILY, "mine", null);
    await vi.advanceTimersByTimeAsync(1);
    add(post(5, "new"));
    table.merge.mockRejectedValueOnce(new DuckDbStoppedError("DuckDB's worker stopped"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getState()).toMatchObject({ status: "failed", sending: [{ body: "mine", failed: true }] });
    held.fail();
    expect(await sent).toBeNull();
    const calls = api.sync.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sync).toHaveBeenCalledTimes(calls);

    // The new DuckDB is empty.
    rows.clear();
    await store.start();
    expect(openTable).toHaveBeenCalledTimes(2);
    expect(store.getState().status).toBe("ready");
    expect(bodies()).toEqual(["hello", "new", "mine"]);
    expect(rows.size).toBe(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.sync.mock.calls.length).toBeGreaterThan(calls + 1);
  });

  it("says failed when it stops while the cache is filled or written", async () => {
    const { store, table, api } = setup([post(1, "hello")]);
    await store.start();
    table.ofRoom.mockRejectedValueOnce(new DuckDbStoppedError("stopped"));
    await settle();
    expect(store.getState().status).toBe("failed");
    await store.start();
    await settle();

    const later = open(api);
    later.table.merge.mockRejectedValueOnce(new DuckDbStoppedError("stopped"));
    await later.store.start();
    expect(later.store.getState().status).toBe("failed");
  });
});

describe("the events it holds", () => {
  it("shows an event once, from the cache, a sync and a post's answer", async () => {
    const { store, bodies, api } = setup([post(1, "hello")]);
    await store.start();
    await store.post(FAMILY, "mine", null);
    await settle();
    const later = open(api);
    await later.store.start();
    later.store.setWatching(true);
    await settle();
    expect(bodies()).toEqual(["hello", "mine"]);
    expect(later.bodies()).toEqual(["hello", "mine"]);
  });

  it("gives the same state until something changes", async () => {
    const { store, seen, add } = setup([post(1, "hello"), post(1, "private", { roomId: PRIVATE })], [room(FAMILY), room(PRIVATE)]);
    await store.start();
    store.setWatching(true);
    await settle();
    const before = store.getState();
    const told = seen.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.getState()).toBe(before);
    expect(seen).toHaveLength(told);

    add(post(5, "new"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getState()).not.toBe(before);
    // The other room didn't change.
    expect(store.getState().rooms[1]).toBe(before.rooms[1]);
  });

  it("drops a lost room from the state, the table and the cache", async () => {
    const { server, api, store, rows } = setup([post(1, "hello"), post(2, "a secret", { roomId: PRIVATE })], [room(FAMILY), room(PRIVATE)]);
    await store.start();
    await settle();
    expect(cacheFile()).toContain("a secret");
    api.post.mockRejectedValueOnce(new Error("timed out"));
    await store.post(PRIVATE, "unsent there", null);

    server.rooms = [room(FAMILY)];
    store.setWatching(true);
    await settle();
    expect(store.getState().rooms.map((r) => r.id)).toEqual([FAMILY]);
    expect(store.getState().sending).toEqual([]);
    expect([...rows.values()].map((e) => e.roomid)).toEqual([FAMILY]);
    expect(cacheFile()).toContain("hello");
    expect(cacheFile()).not.toContain("a secret");
    expect(cacheFile()).not.toContain(PRIVATE);
  });

  it("keeps trying to delete a lost room's events until it works", async () => {
    const { server, store, table, rows } = setup([post(1, "a secret", { roomId: PRIVATE })], [room(FAMILY), room(PRIVATE)]);
    await store.start();
    await settle();
    server.rooms = [room(FAMILY)];
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    table.keepRooms.mockRejectedValueOnce(new Error("no")).mockRejectedValueOnce(new Error("no"));
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rows.size).toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(rows.size).toBe(0);
    const calls = table.keepRooms.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(table.keepRooms).toHaveBeenCalledTimes(calls);
    logged.mockRestore();
  });

  it("an answer for a room lost meanwhile doesn't bring its messages back", async () => {
    const { server, api, store, rows, add } = setup([post(1, "a secret", { roomId: PRIVATE })], [room(FAMILY), room(PRIVATE)]);
    server.limit = 1;
    add(post(2, "another secret", { roomId: PRIVATE }));
    await store.start();
    const held = hold(api.older);
    const loading = store.loadOlder(PRIVATE);
    await vi.advanceTimersByTimeAsync(1);
    server.rooms = [room(FAMILY)];
    store.setWatching(true);
    await settle();
    held.release();
    await loading;
    expect(rows.size).toBe(0);
  });

  it("counts unread after my marker, and takes the server's word for a new marker at once", async () => {
    const events = [post(1, "read"), post(3, "new"), post(4, "mine", { by: ME })];
    const { store, find, api } = setup(events, [room(FAMILY, { members: [member(ME, iso(2)), member(OTHER)] })]);
    await store.start();
    expect(find().unread).toBe(1);
    const syncs = api.sync.mock.calls.length;
    await store.markRead(FAMILY, events[2]!.id);
    expect(find().unread).toBe(0);
    expect(find().members[0]!.lastReadAt).toBe(iso(4));
    expect(api.sync).toHaveBeenCalledTimes(syncs);
  });

  it("a sync asked before I read doesn't move my marker back", async () => {
    const events = [post(1, "read"), post(3, "new")];
    const { store, find, api } = setup(events, [room(FAMILY, { members: [member(ME, iso(2)), member(OTHER)] })]);
    await store.start();
    const held = hold(api.sync);
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(1);
    await store.markRead(FAMILY, events[1]!.id);
    held.release();
    await settle();
    expect(find().unread).toBe(0);
  });

  it("shows a reaction when the server has confirmed it", async () => {
    const message = post(1, "hello");
    const { store, api, find } = setup([message]);
    await store.start();
    const held = hold(api.react);
    const reacting = store.react(FAMILY, message.id, "👍", true);
    await vi.advanceTimersByTimeAsync(1);
    expect(find().messages[0]!.reactions).toEqual([]);
    held.release();
    await reacting;
    expect(find().messages[0]!.reactions).toEqual([{ emoji: "👍", principalIds: [ME] }]);
  });

  it("joining brings my row with the next sync, asked for after the answer", async () => {
    const { store, server, api, find } = setup([], [room(FAMILY, { members: [member(OTHER)] })]);
    await store.start();
    const held = hold(api.sync);
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(1);
    api.join.mockImplementationOnce(async () => void (server.rooms = [room(FAMILY)]));
    const joining = store.join(FAMILY);
    await vi.advanceTimersByTimeAsync(1);
    held.release();
    await joining;
    expect(find().members.map((m) => m.principalId)).toContain(ME);
  });
});

describe("sending", () => {
  it("shows a message while it is sent, then only as itself, and syncs at once", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    const held = hold(api.post);
    const sent = store.post(FAMILY, "mine", null);
    expect(store.getState().sending).toMatchObject([{ roomId: FAMILY, parentId: null, body: "mine", failed: false }]);
    await vi.advanceTimersByTimeAsync(1);
    const syncs = api.sync.mock.calls.length;
    held.release();
    expect(await sent).toMatchObject({ body: "mine", authorId: ME });
    expect(store.getState().sending).toEqual([]);
    expect(bodies()).toEqual(["mine"]);
    expect(api.sync).toHaveBeenCalledTimes(syncs + 1);
  });

  it("shows one message when a lost send is retried with the same clientId", async () => {
    const { store, server, api, bodies } = setup();
    await store.start();
    const held = hold(api.post);
    const sent = store.post(FAMILY, "mine", null);
    await vi.advanceTimersByTimeAsync(1);
    held.fail();
    expect(await sent).toBeNull();
    const [failed] = store.getState().sending;
    expect(failed).toMatchObject({ body: "mine", failed: true });

    const retried = store.retry(failed!.clientId);
    expect(store.getState().sending).toMatchObject([{ failed: false }]);
    expect(await retried).toMatchObject({ body: "mine", clientId: failed!.clientId });
    await settle();
    expect(server.events).toHaveLength(2);
    expect(bodies()).toEqual(["mine"]);
    expect(store.getState().sending).toEqual([]);
  });

  it("a sync that brings a message whose answer was lost takes it out of sending", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    const held = hold(api.post);
    const sent = store.post(FAMILY, "mine", null);
    await vi.advanceTimersByTimeAsync(1);
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(bodies()).toEqual(["mine"]);
    expect(store.getState().sending).toEqual([]);
    // It was posted after all, so it didn't fail.
    held.fail();
    expect(await sent).toMatchObject({ body: "mine" });
    expect(store.getState().sending).toEqual([]);
  });

  it("someone else's message with the same clientId doesn't count as mine", async () => {
    const { store, api, add } = setup();
    await store.start();
    api.post.mockRejectedValueOnce(new Error("timed out"));
    await store.post(FAMILY, "mine", null);
    add(post(5, "theirs", { clientId: store.getState().sending[0]!.clientId }));
    store.setWatching(true);
    await settle();
    expect(store.getState().sending).toHaveLength(1);
  });

  it("sends nothing to a room it doesn't hold", async () => {
    const { store, api } = setup();
    await store.start();
    const before = store.getState();
    expect(await store.post(PRIVATE, "mine", null)).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    expect(store.getState()).toBe(before);
  });

  it("discards a message that wasn't sent, and won't send one twice at once", async () => {
    const { store, server, api } = setup();
    await store.start();
    server.up = false;
    await store.post(FAMILY, "mine", null);
    const { clientId } = store.getState().sending[0]!;
    const held = hold(api.post);
    server.up = true;
    const first = store.retry(clientId);
    expect(await store.retry(clientId)).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    held.fail();
    await first;
    expect(api.post).toHaveBeenCalledTimes(2);
    store.discard(clientId);
    expect(store.getState().sending).toEqual([]);
    expect(await store.retry(clientId)).toBeNull();
  });

  it("after posting while offline, the next sync still brings what others sent before it", async () => {
    const first = post(1, "hello");
    const { store, add, api, bodies } = setup([first]);
    await store.start();
    // Sent by someone else more than the overlap before mine, and not synced yet.
    add(post(10, "missed?"));
    const held = hold(api.sync);
    await store.post(FAMILY, "mine", null);
    expect(api.sync).toHaveBeenLastCalledWith({ [FAMILY]: first.id });
    expect(bodies()).toEqual(["hello", "mine"]);
    held.release();
    await settle();
    expect(bodies()).toEqual(["hello", "missed?", "mine"]);
  });

  it("nor does a reload lose them", async () => {
    const first = post(1, "hello");
    const { store, server, add, api } = setup([first]);
    await store.start();
    add(post(10, "missed?"));
    const mine = api.post.getMockImplementation()!;
    api.post.mockImplementationOnce(async (...args) => {
      const event = await mine(...args);
      server.up = false;
      return event;
    });
    await store.post(FAMILY, "mine", null);
    await settle();
    store.stop();
    server.up = true;
    const later = open(api);
    await later.store.start();
    expect(api.sync).toHaveBeenLastCalledWith({ [FAMILY]: first.id });
    expect(later.bodies()).toEqual(["hello", "missed?", "mine"]);
  });
});

describe("sending several at once", () => {
  const sendingBodies = (store: ReturnType<typeof open>["store"]) => store.getState().sending.map(({ body, failed }) => (failed ? `${body} (failed)` : body));
  const posted = (api: ReturnType<typeof setup>["api"]) => api.post.mock.calls.map(([, { body }]) => body);

  it("shows all of them at once, and sends each when the one before is stored, so they keep the order they were typed in", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    // Held before it reaches the server, where a second request could overtake it.
    let release!: () => void;
    const answer = api.post.getMockImplementation()!;
    api.post.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return answer(...args);
    });
    const sent = ["one", "two", "three"].map((body) => store.post(FAMILY, body, null));
    expect(sendingBodies(store)).toEqual(["one", "two", "three"]);
    await settle();
    expect(posted(api)).toEqual(["one"]);
    expect(sendingBodies(store)).toEqual(["one", "two", "three"]);
    release();
    expect((await Promise.all(sent)).map((message) => message?.body)).toEqual(["one", "two", "three"]);
    expect(posted(api)).toEqual(["one", "two", "three"]);
    expect(bodies()).toEqual(["one", "two", "three"]);
    expect(store.getState().sending).toEqual([]);
  });

  it("goes on after one that fails, and a retry joins the end", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    // It never reaches the server.
    let fail!: () => void;
    api.post.mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error("timed out")))));
    const sent = ["one", "two", "three"].map((body) => store.post(FAMILY, body, null));
    await settle();
    const second = hold(api.post);
    fail();
    await settle();
    expect(posted(api)).toEqual(["one", "two"]);
    expect(sendingBodies(store)).toEqual(["one (failed)", "two", "three"]);
    const retried = store.retry(store.getState().sending[0]!.clientId);
    expect(sendingBodies(store)).toEqual(["two", "three", "one"]);
    second.release();
    await Promise.all([...sent, retried]);
    expect(posted(api)).toEqual(["one", "two", "three", "one"]);
    expect(bodies()).toEqual(["two", "three", "one"]);
  });

  it("never sends one that is discarded while it waits", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    const first = hold(api.post);
    const sent = ["one", "two", "three"].map((body) => store.post(FAMILY, body, null));
    await settle();
    store.discard(store.getState().sending.find(({ body }) => body === "two")!.clientId);
    first.release();
    expect((await Promise.all(sent)).map((message) => message?.body)).toEqual(["one", undefined, "three"]);
    expect(posted(api)).toEqual(["one", "three"]);
    expect(bodies()).toEqual(["one", "three"]);
  });

  it("doesn't send a retry that turned out to be stored while it waited", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    const lost = hold(api.post);
    const sent = store.post(FAMILY, "one", null);
    await settle();
    lost.fail();
    await sent;
    const second = hold(api.post);
    const other = store.post(FAMILY, "two", null);
    const retried = store.retry(store.getState().sending[0]!.clientId);
    store.setWatching(true);
    await settle();
    second.release();
    await other;
    expect(await retried).toMatchObject({ body: "one" });
    expect(posted(api)).toEqual(["one", "two"]);
    expect(bodies()).toEqual(["one", "two"]);
  });

  it("one room doesn't wait for another", async () => {
    const { store, api, bodies } = setup([], [room(FAMILY), room(PRIVATE)]);
    await store.start();
    const held = hold(api.post);
    const slow = store.post(FAMILY, "slow", null);
    await settle();
    expect(await store.post(PRIVATE, "quick", null)).toMatchObject({ body: "quick" });
    expect(bodies(PRIVATE)).toEqual(["quick"]);
    expect(sendingBodies(store)).toEqual(["slow"]);
    held.release();
    await slow;
  });

  it("stop() and start() leave nothing waiting behind a request that never ends, and what waited can be retried", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    api.post.mockImplementationOnce(() => new Promise(() => {}));
    void store.post(FAMILY, "stuck", null);
    void store.post(FAMILY, "waiting", null);
    await settle();
    store.stop();
    await store.start();
    expect(sendingBodies(store)).toEqual(["stuck (failed)", "waiting (failed)"]);
    expect(await store.post(FAMILY, "after", null)).toMatchObject({ body: "after" });
    const { clientId } = store.getState().sending.find(({ body }) => body === "waiting")!;
    expect(await store.retry(clientId)).toMatchObject({ body: "waiting" });
    expect(posted(api)).toEqual(["stuck", "after", "waiting"]);
    expect(bodies()).toEqual(["after", "waiting"]);
  });

  it("stop() sends nothing that was still waiting", async () => {
    const { store, api } = setup();
    await store.start();
    const held = hold(api.post);
    const sent = [store.post(FAMILY, "one", null), store.post(FAMILY, "two", null)];
    await settle();
    store.stop();
    await store.start();
    held.release();
    expect(await Promise.all(sent)).toEqual([null, null]);
    await settle();
    expect(posted(api)).toEqual(["one"]);
  });
});

describe("syncing", () => {
  it("syncs every 5 seconds only while watching", async () => {
    const { store, api } = setup();
    await store.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sync).toHaveBeenCalledTimes(1);
    store.setWatching(true);
    expect(api.sync).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4999);
    expect(api.sync).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.sync).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.sync).toHaveBeenCalledTimes(4);
    store.setWatching(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sync).toHaveBeenCalledTimes(4);
  });

  it("watching from before it has opened starts the 5 seconds after the first sync", async () => {
    const { store, api } = setup();
    store.setWatching(true);
    await store.start();
    expect(api.sync).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.sync).toHaveBeenCalledTimes(2);
  });

  it("never runs two syncs at once", async () => {
    const { store, api } = setup();
    await store.start();
    let running = 0;
    let most = 0;
    const answer = api.sync.getMockImplementation()!;
    api.sync.mockImplementation(async (after) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 7000));
      running--;
      return answer(after);
    });
    store.setWatching(true);
    void store.post(FAMILY, "one", null);
    void store.post(FAMILY, "two", null);
    store.setWatching(false);
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(most).toBe(1);
    expect(api.sync.mock.calls.length).toBeGreaterThan(3);
  });

  it("syncs after a join that is answered at any moment of a sync's ending", async () => {
    // One microtask apart, to land between the last look for another request and the sync being over.
    for (let ticks = 0; ticks < 60; ticks++) {
      const { store, api } = setup();
      await store.start();
      const sync = hold(api.sync);
      const answer = hold(api.join);
      store.setWatching(true);
      store.setWatching(false);
      const joined = store.join(FAMILY);
      await vi.advanceTimersByTimeAsync(1);
      sync.release();
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      answer.release();
      await joined;
      await vi.advanceTimersByTimeAsync(1);
      expect(api.sync, `${ticks} ticks`).toHaveBeenCalledTimes(3);
      store.stop();
    }
  });

  it("logs the name of an error that isn't the API client's, and nothing else of it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, api } = setup();
    api.sync.mockRejectedValueOnce(new ApiUnreachableError());
    await store.start();
    api.sync.mockRejectedValueOnce(new ApiRequestError({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong." }));
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(logged).not.toHaveBeenCalled();
    api.sync.mockRejectedValueOnce(new TypeError("a secret"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(logged.mock.calls).toEqual([["Chat couldn't sync:", "TypeError"]]);
    logged.mockRestore();
  });

  it("waits longer after each failure, and says it is offline", async () => {
    const { store, server, api, bodies, add } = setup([post(1, "hello")]);
    await store.start();
    server.up = false;
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().offline).toBe(true);
    expect(bodies()).toEqual(["hello"]);
    let calls = api.sync.mock.calls.length;
    for (const seconds of [10, 20, 40, 60, 60]) {
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(api.sync).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(api.sync).toHaveBeenCalledTimes(++calls);
    }
    server.up = true;
    add(post(2, "back"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.getState().offline).toBe(false);
    expect(bodies()).toEqual(["hello", "back"]);
    calls = api.sync.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.sync).toHaveBeenCalledTimes(calls + 1);
  });

  it("asks for the same events again when they couldn't be kept", async () => {
    const first = post(1, "hello");
    const { store, add, api, table, bodies } = setup([first]);
    await store.start();
    await settle();
    add(post(100, "not lost"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    table.merge.mockRejectedValueOnce(new Error("no"));
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(bodies()).toEqual(["hello"]);
    table.ofRoom.mockRejectedValueOnce(new Error("no"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bodies()).toEqual(["hello"]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.sync).toHaveBeenLastCalledWith({ [FAMILY]: first.id });
    expect(bodies()).toEqual(["hello", "not lost"]);
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });

  it("asks again at once when a sync says there is more", async () => {
    const { store, server, add, api, bodies } = setup([post(1, "0")]);
    await store.start();
    for (let i = 1; i <= 5; i++) add(post(i * 100, String(i)));
    server.limit = 2;
    const calls = api.sync.mock.calls.length;
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sync).toHaveBeenCalledTimes(calls + 3);
    expect(bodies()).toEqual(["0", "1", "2", "3", "4", "5"]);
  });

  it("doesn't ask without end when there is said to be more but nothing comes", async () => {
    const { store, api } = setup([post(1, "0")]);
    await store.start();
    // It ends at 50, so a store that did would fail here and not hang.
    api.sync.mockImplementation(async () => ({
      rooms: [{ ...room(FAMILY), page: null, events: [], threadStarts: [], more: api.sync.mock.calls.length < 50 }],
    }));
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sync).toHaveBeenCalledTimes(2);
  });
});

describe("history", () => {
  it("loads older pages back to the start, then asks no more", async () => {
    const { store, server, api, bodies, find } = setup([1, 2, 3, 4, 5].map((n) => post(n, String(n))));
    server.limit = 2;
    await store.start();
    expect(find()).toMatchObject({ atStart: false, from: new Date(at(4).getTime() + 1).toISOString() });
    // Asked twice together, as a scroll does.
    await Promise.all([store.loadOlder(FAMILY), store.loadOlder(FAMILY)]);
    expect(api.older).toHaveBeenCalledTimes(1);
    // A page starts with the oldest it already has, in case others share its millisecond.
    expect(bodies()).toEqual(["3", "4", "5"]);
    await store.loadOlder(FAMILY);
    await store.loadOlder(FAMILY);
    expect(find().atStart).toBe(true);
    await store.loadOlder(FAMILY);
    expect(api.older).toHaveBeenCalledTimes(3);
    expect(bodies()).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("loads as far back as a thread's first message", async () => {
    const { store, server, api, bodies } = setup([1, 2, 3, 4, 5, 6, 7].map((n) => post(n, String(n))));
    server.limit = 2;
    await store.start();
    await store.loadOlder(FAMILY, at(3));
    expect(bodies()).toEqual(["2", "3", "4", "5", "6", "7"]);
    expect(api.older).toHaveBeenLastCalledWith(FAMILY, { before: new Date(at(3).getTime() + 1).toISOString(), to: iso(3) });
    const calls = api.older.mock.calls.length;
    await store.loadOlder(FAMILY, at(5));
    expect(api.older).toHaveBeenCalledTimes(calls);
  });

  it("an old thread's first message doesn't count as history loaded", async () => {
    const start = post(1, "start");
    const { store, server, api, add, bodies } = setup([start, post(2, "between"), post(300, "last"), post(301, "latest")]);
    server.limit = 2;
    await store.start();
    add(post(400, "reply", { parentId: start.id }));
    store.setWatching(true);
    await settle();
    expect(bodies()).toEqual(["start", "last", "latest", "reply"]);
    store.stop();

    // Nor after a reload.
    const later = open(api);
    await later.store.start();
    expect(later.find().atStart).toBe(false);
    await later.store.loadOlder(FAMILY);
    expect(api.older).toHaveBeenLastCalledWith(FAMILY, { before: new Date(at(300).getTime() + 1).toISOString() });
    await later.store.loadOlder(FAMILY);
    expect(later.bodies()).toEqual(["start", "between", "last", "latest", "reply"]);
    expect(later.find().atStart).toBe(true);
  });

  it("a room cached while empty doesn't claim the messages a later page left out", async () => {
    const { store, server, api, add, find } = setup();
    await store.start();
    expect(find().atStart).toBe(true);
    await settle();
    store.stop();

    // While this device was away: more than one page.
    for (let i = 1; i <= 5; i++) add(post(i, String(i)));
    server.limit = 2;
    const later = open(api);
    await later.store.start();
    expect(later.bodies()).toEqual(["4", "5"]);
    expect(later.find().atStart).toBe(false);
    for (let i = 0; i < 3; i++) await later.store.loadOlder(FAMILY);
    expect(later.bodies()).toEqual(["1", "2", "3", "4", "5"]);
    expect(later.find().atStart).toBe(true);
  });

  it("an older page that arrives after a newer page replaced the history doesn't claim the gap between them", async () => {
    // Nothing readable in the first page, so there is no cursor and the next sync brings a page again.
    const { store, server, api, add, find } = setup([post(1, "1"), post(2, "2")]);
    api.sync.mockImplementationOnce(async () => ({
      rooms: [{ ...room(FAMILY), page: { events: [], threadStarts: [], from: iso(3), atStart: false }, events: [], threadStarts: [], more: false }],
    }));
    await store.start();
    const held = hold(api.older);
    const loading = store.loadOlder(FAMILY);
    await vi.advanceTimersByTimeAsync(1);
    for (const n of [4, 5, 6]) add(post(n, String(n)));
    server.limit = 1;
    store.setWatching(true);
    await vi.advanceTimersByTimeAsync(1);
    held.release();
    await loading;
    expect(find().atStart).toBe(false);
    await store.loadOlder(FAMILY);
    expect(api.older).toHaveBeenLastCalledWith(FAMILY, { before: new Date(at(6).getTime() + 1).toISOString() });
  });

  it("a reload after the cache was trimmed still reaches what was trimmed", async () => {
    const events = Array.from({ length: 305 }, (_, i) => post(i - 3000, String(i)));
    const { store, server, api, find } = setup(events);
    server.limit = 3000;
    await store.start();
    expect(find().atStart).toBe(true);
    await settle();
    store.stop();

    const later = open(api);
    await later.store.start();
    expect(later.find().messages).toHaveLength(300);
    expect(later.find().atStart).toBe(false);
    await later.store.loadOlder(FAMILY);
    expect(later.bodies()).toEqual(events.map((_, i) => String(i)));
    expect(later.find().atStart).toBe(true);
  });
});

describe("stop()", () => {
  it("ignores an answer that arrives after stop()", async () => {
    const message = post(1, "hello");
    const { store, server, api, add, rows } = setup([message, post(2, "later")]);
    server.limit = 1;
    await store.start();
    store.setWatching(true);
    await settle();
    const answers = [hold(api.sync), hold(api.older), hold(api.post), hold(api.react), hold(api.markRead)];
    await vi.advanceTimersByTimeAsync(5000);
    const asked = [
      store.loadOlder(FAMILY),
      store.post(FAMILY, "mine", null),
      store.react(FAMILY, message.id, "👍", true),
      store.markRead(FAMILY, message.id),
    ];
    add(post(50, "too late"));
    await vi.advanceTimersByTimeAsync(1);
    const before = store.getState();
    const syncs = api.sync.mock.calls.length;
    const file = cacheFile();
    store.stop();
    for (const answer of answers) answer.release();
    await Promise.all(asked);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.getState()).toBe(before);
    expect(api.sync).toHaveBeenCalledTimes(syncs);
    expect(cacheFile()).toBe(file);
    // Nothing of this person's is left in the page's DuckDB.
    expect(rows.size).toBe(0);
  });

  it("cancels a pending cache write", async () => {
    const { store } = setup([post(1, "hello")]);
    await store.start();
    store.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(filesIn(root)).toEqual({});
  });

  it("starts again after a stop, as strict mode does", async () => {
    const { store, api, bodies } = setup([post(1, "hello")]);
    store.setWatching(true);
    const first = store.start();
    store.stop();
    await Promise.all([first, store.start()]);
    expect(store.getState().status).toBe("ready");
    expect(bodies()).toEqual(["hello"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.sync).toHaveBeenCalledTimes(2);
  });

  it("a message on its way at a stop can be retried after the next start", async () => {
    const { store, api, bodies } = setup();
    await store.start();
    const held = hold(api.post);
    const sent = store.post(FAMILY, "mine", null);
    await vi.advanceTimersByTimeAsync(1);
    store.stop();
    held.fail();
    expect(await sent).toBeNull();
    api.sync.mockRejectedValueOnce(new ApiUnreachableError());
    await store.start();
    expect(store.getState().sending).toMatchObject([{ body: "mine", failed: true }]);
    store.setWatching(true);
    await settle();
    expect(bodies()).toEqual(["mine"]);
    expect(store.getState().sending).toEqual([]);
  });
});
