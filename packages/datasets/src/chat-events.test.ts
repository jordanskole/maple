import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createMessagePosted, createReaction, eventIdAt, type CloudEvent } from "@maple/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileStore } from "./file-store.js";
import { appendChatEvent, chatEventKey, chatEventsAfter, chatEventsBefore, findChatEvent, MAX_BYTES } from "./chat-events.js";
import { UnreadableFilesError } from "./events-file.js";
import { localFileStore } from "./local-store.js";

const householdId = "0190a000-0000-7000-8000-000000000001";
const room = { householdId, roomId: "0190a000-0000-7000-8000-000000000002" };
const otherRoom = { householdId, roomId: "0190a000-0000-7000-8000-000000000009" };
const principalId = "0190a000-0000-7000-8000-000000000003";
const clientId = "0190a000-0000-7000-8000-000000000004";
const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date("2026-12-12T14:00:00.000Z");

const post = (at: Date, body = "hi", target = room): CloudEvent =>
  createMessagePosted({ ...target, principalId, at }, { body, parentId: null, clientId });

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "chat-events-test-"))));
afterEach(() => rm(dir, { recursive: true }));
const local = () => localFileStore(dir);

/** Keys in memory, every file the same real one, so 500 events don't take 500 DuckDB writes. */
async function stubStore(keys: string[]): Promise<FileStore & { got: string[] }> {
  const real = localFileStore(dir);
  const event = post(T0);
  await appendChatEvent(real, event);
  const body = await real.get(chatEventKey(room, event.id));
  const got: string[] = [];
  const sorted = [...keys].sort();
  return {
    got,
    put: async () => {},
    get: async (key) => {
      got.push(key);
      return body;
    },
    list: async (prefix, range = {}) =>
      sorted.filter((key) => key.startsWith(prefix) && (!range.after || key > range.after) && (!range.before || key < range.before)),
    exists: async (key) => sorted.includes(key),
  };
}

describe("chatEventKey", () => {
  it("files an event under its household, room and UTC date", async () => {
    const event = post(new Date("2026-12-12T23:59:59.999Z"));
    expect(chatEventKey(room, event.id)).toBe(`chat-events/household=${householdId}/room=${room.roomId}/date=2026-12-12/${event.id}.parquet`);
    await appendChatEvent(local(), event);
    expect(await local().list("chat-events/")).toEqual([chatEventKey(room, event.id)]);
  });

  it("refuses ids that are not UUIDs: they become folder names", async () => {
    expect(() => chatEventKey({ householdId: "../x", roomId: room.roomId }, eventIdAt(T0))).toThrow();
    expect(() => chatEventKey({ householdId, roomId: "a/b" }, eventIdAt(T0))).toThrow();
    await expect(appendChatEvent(local(), { ...post(T0), roomid: "a/b" })).rejects.toThrow();
  });

  it("refuses an uppercase id: one room must not get two folders", () => {
    expect(() => chatEventKey({ householdId, roomId: room.roomId.toUpperCase() }, eventIdAt(T0))).toThrow();
    expect(() => chatEventKey({ householdId: householdId.toUpperCase(), roomId: room.roomId }, eventIdAt(T0))).toThrow();
  });

  it("refuses an event without a room", async () => {
    const { roomid: _roomid, ...noRoom } = post(T0);
    await expect(appendChatEvent(local(), noRoom)).rejects.toThrow(/room/);
  });
});

describe("the chat dataset", () => {
  it("gives back exactly what was written", async () => {
    const message = post(T0, `It's "☀️" — 'quoted';\nsecond line; drop table x;`);
    const reaction = createReaction({ ...room, principalId, at: new Date(T0.getTime() + 1) }, message.id, true, "👍");
    await appendChatEvent(local(), message);
    await appendChatEvent(local(), reaction);
    expect(await findChatEvent(local(), room, message.id)).toEqual(message);
    expect(await findChatEvent(local(), room, reaction.id)).toEqual(reaction);
  });

  it("finds one event by room and id, and not from another room", async () => {
    const event = post(T0);
    await appendChatEvent(local(), event);
    expect(await findChatEvent(local(), otherRoom, event.id)).toBeNull();
    expect(await findChatEvent(local(), room, eventIdAt(T0))).toBeNull();
  });

  it("answers null, not an error, for an id that is not an event id", async () => {
    for (const id of ["nope", "../x", "0190A000-0000-7000-8000-000000000001", ""]) expect(await findChatEvent(local(), room, id)).toBeNull();
  });

  it("tells a damaged file from a store that fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const event = post(T0);
    await local().put(chatEventKey(room, event.id), Buffer.from("junk"));
    await expect(findChatEvent(local(), room, event.id)).rejects.toBeInstanceOf(UnreadableFilesError);
    warn.mockRestore();

    const denied = new Error("Access denied");
    const store: FileStore = { ...local(), get: () => Promise.reject(denied) };
    await expect(findChatEvent(store, room, event.id)).rejects.toBe(denied);
  });

  it("reads what came after an id, across midnight", async () => {
    const events = [new Date("2026-12-12T23:58:00.000Z"), new Date("2026-12-12T23:59:59.000Z"), new Date("2026-12-13T00:00:01.000Z"), new Date("2026-12-13T00:05:00.000Z")].map((at) => post(at));
    for (const event of events) await appendChatEvent(local(), event);
    await appendChatEvent(local(), post(new Date("2026-12-13T00:01:00.000Z"), "elsewhere", otherRoom));
    const { events: read, more } = await chatEventsAfter(local(), room, events[1]!.id);
    // The cursor itself may come back: readers merge by id.
    expect(read.map((event) => event.id)).toEqual(events.slice(1).map((event) => event.id));
    expect(more).toBe(false);
  });

  it("reads again from 60 seconds before the id", async () => {
    const cursor = post(new Date(T0.getTime() + 60_000));
    const late = post(new Date(T0.getTime() + 30_000), "became visible late");
    const tooOld = post(new Date(T0.getTime() - 5_000), "too old");
    await appendChatEvent(local(), tooOld);
    await appendChatEvent(local(), cursor);
    await appendChatEvent(local(), late);
    const { events } = await chatEventsAfter(local(), room, cursor.id);
    expect(events.map((event) => event.id)).toEqual([late.id, cursor.id]);
  });

  it("says there is more past 500, and the next read goes on from the last id", async () => {
    const ids = Array.from({ length: 520 }, (_, i) => eventIdAt(new Date(T0.getTime() + i * 1000)));
    const keys = ids.map((id) => chatEventKey(room, id));
    const store = await stubStore(keys);
    const first = await chatEventsAfter(store, room, eventIdAt(new Date(T0.getTime() - 1000)));
    expect(first.more).toBe(true);
    expect(first.events).toHaveLength(500);
    expect(store.got).toEqual(keys.slice(0, 500));

    store.got.length = 0;
    const second = await chatEventsAfter(store, room, ids[499]!);
    // 60 seconds of overlap on top of the 20 that are left.
    expect(second.more).toBe(false);
    expect(store.got).toEqual(keys.slice(439));
  });

  it("does not say there is more when exactly 500 came after", async () => {
    const ids = Array.from({ length: 501 }, (_, i) => eventIdAt(new Date(T0.getTime() + i * 1000)));
    const store = await stubStore(ids.map((id) => chatEventKey(room, id)));
    const { events, more } = await chatEventsAfter(store, room, ids[0]!);
    expect(events).toHaveLength(500 + 1);
    expect(more).toBe(false);
  });

  it("lists only the range it needs", async () => {
    const lists: unknown[] = [];
    const store = await stubStore([chatEventKey(room, eventIdAt(T0))]);
    const list = store.list;
    store.list = async (prefix, range) => {
      lists.push(range);
      return list(prefix, range);
    };
    await chatEventsAfter(store, room, eventIdAt(T0));
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ after: expect.stringContaining(`room=${room.roomId}/date=2026-12-12/`) });
  });
});

describe("chatEventsBefore", () => {
  const created = new Date(T0.getTime() - 400 * DAY);

  it("goes back past a quiet month to find 50 events", async () => {
    const old = Array.from({ length: 60 }, (_, i) => post(new Date(T0.getTime() - 40 * DAY + i * 1000)));
    for (const event of old) await appendChatEvent(local(), event);
    const recent = post(new Date(T0.getTime() - 2 * DAY));
    await appendChatEvent(local(), recent);
    const { events, atStart } = await chatEventsBefore(local(), room, { before: T0, roomCreatedAt: created });
    expect(atStart).toBe(false);
    expect(events.map((event) => event.id)).toEqual([...old, recent].map((event) => event.id));
  });

  it("stops at the room's creation, and says so", async () => {
    // Dated just before its room: database and server clocks differ.
    const first = post(new Date(created.getTime() - 5_000));
    await appendChatEvent(local(), first);
    const result = await chatEventsBefore(local(), room, { before: T0, roomCreatedAt: created });
    expect(result.atStart).toBe(true);
    expect(result.from).toEqual(created);
    expect(result.events.map((event) => event.id)).toEqual([first.id]);
  });

  it("goes back as far as `to`", async () => {
    await appendChatEvent(local(), post(new Date(T0.getTime() - 10 * DAY)));
    const far = post(new Date(T0.getTime() - 200 * DAY));
    await appendChatEvent(local(), far);
    const { events, atStart, from } = await chatEventsBefore(local(), room, { before: T0, roomCreatedAt: created, to: new Date(T0.getTime() - 20 * DAY) });
    expect(atStart).toBe(false);
    expect(events).toHaveLength(1);
    expect(from.getTime()).toBeLessThanOrEqual(T0.getTime() - 20 * DAY);
  });

  it("takes only events strictly before `before`, and the next read continues from `from`", async () => {
    const at = post(T0, "exactly at");
    const earlier = post(new Date(T0.getTime() - 1));
    await appendChatEvent(local(), at);
    await appendChatEvent(local(), earlier);
    const { events, from } = await chatEventsBefore(local(), room, { before: T0, roomCreatedAt: created });
    expect(events.map((event) => event.id)).toEqual([earlier.id]);
    expect(from <= T0).toBe(true);
  });

  it("cuts at the newest 500, and the next read takes in the rest of the oldest's millisecond", async () => {
    const times = Array.from({ length: 520 }, (_, i) => new Date(T0.getTime() - 5 * DAY + i * 1000));
    const keys = times.map((at) => chatEventKey(room, eventIdAt(at)));
    const store = await stubStore(keys);
    const { events, from, atStart } = await chatEventsBefore(store, room, { before: T0, roomCreatedAt: created });
    expect(events).toHaveLength(500);
    expect(atStart).toBe(false);
    expect(store.got).toEqual(keys.slice(20));
    expect(from).toEqual(new Date(times[20]!.getTime() + 1));
  });

  it("keeps `from` at or before `before` when `before` is earlier than the room's creation", async () => {
    const before = new Date(created.getTime() - 1000);
    const { from, atStart } = await chatEventsBefore(local(), room, { before, roomCreatedAt: created });
    expect(atStart).toBe(true);
    expect(from.getTime()).toBeLessThanOrEqual(before.getTime());
  });

  it("loses nothing when a cut falls inside one millisecond: both reads together hold every event", async () => {
    const shared = new Date(T0.getTime() - 5 * DAY);
    // 30 events in one millisecond, then 490 later: the cut keeps only 10 of the 30.
    const times = [...Array.from({ length: 30 }, () => shared), ...Array.from({ length: 490 }, (_, i) => new Date(shared.getTime() + 1000 + i * 1000))];
    const keys = times.map((at) => chatEventKey(room, eventIdAt(at)));
    const store = await stubStore(keys);
    const first = await chatEventsBefore(store, room, { before: T0, roomCreatedAt: created });
    expect(first.events).toHaveLength(500);
    expect(first.from).toEqual(new Date(shared.getTime() + 1));
    const readFirst = [...store.got];
    store.got.length = 0;
    await chatEventsBefore(store, room, { before: first.from, roomCreatedAt: created });
    expect(new Set([...readFirst, ...store.got])).toEqual(new Set(keys));
  });

  it("says it is not at the start when it was cut, even in a young room", async () => {
    const times = Array.from({ length: 510 }, (_, i) => new Date(T0.getTime() - DAY + i * 1000));
    const store = await stubStore(times.map((at) => chatEventKey(room, eventIdAt(at))));
    const result = await chatEventsBefore(store, room, { before: T0, roomCreatedAt: new Date(T0.getTime() - 2 * DAY) });
    expect(result.events).toHaveLength(500);
    expect(result.atStart).toBe(false);
  });

  it("lists with no lower bound for the last window", async () => {
    const ranges: Array<{ after?: string; before?: string } | undefined> = [];
    const store = await stubStore([]);
    const list = store.list;
    store.list = async (prefix, range) => {
      ranges.push(range);
      return list(prefix, range);
    };
    await chatEventsBefore(store, room, { before: T0, roomCreatedAt: new Date(T0.getTime() - 20 * DAY) });
    expect(ranges.at(-1)?.after).toBeUndefined();
    expect(ranges.at(-1)?.before).toBeDefined();
  });
});

describe("large events", () => {
  const bytes = (events: CloudEvent[]) => Buffer.byteLength(JSON.stringify(events));
  /** 24 messages of the most bytes a body can take: 1.1 MB together. */
  async function largeRoom(): Promise<{ store: FileStore; ids: string[] }> {
    const store = local();
    const events = Array.from({ length: 24 }, (_, i) => post(new Date(T0.getTime() + i * 1000), "字".repeat(16_000)));
    await Promise.all(events.map((event) => appendChatEvent(store, event)));
    return { store, ids: events.map((event) => event.id) };
  }

  it("come after an id in parts a response can hold, and none is missed", async () => {
    const { store, ids } = await largeRoom();
    const got = new Set<string>();
    let cursor = eventIdAt(new Date(T0.getTime() - 5 * 60_000));
    for (let reads = 0, more = true; more; reads++) {
      expect(reads).toBeLessThan(10);
      const page = await chatEventsAfter(store, room, cursor);
      // The overlap, which every event here falls in, and what is new.
      expect(bytes(page.events)).toBeLessThan(2 * MAX_BYTES + 1000);
      for (const event of page.events) got.add(event.id);
      expect(page.events.at(-1)!.id > cursor).toBe(true);
      cursor = page.events.at(-1)!.id;
      more = page.more;
    }
    expect([...got].sort()).toEqual(ids);
  });

  it("come before a time in parts a response can hold, and none is missed", async () => {
    const { store, ids } = await largeRoom();
    const got = new Set<string>();
    let before = new Date(T0.getTime() + DAY);
    for (let reads = 0, atStart = false; !atStart; reads++) {
      expect(reads).toBeLessThan(10);
      const page = await chatEventsBefore(store, room, { before, roomCreatedAt: T0 });
      expect(bytes(page.events)).toBeLessThan(MAX_BYTES + 1000);
      for (const event of page.events) got.add(event.id);
      ({ from: before, atStart } = page);
    }
    expect([...got].sort()).toEqual(ids);
  });
});
