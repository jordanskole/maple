import { createMessagePosted, createReaction, type CloudEvent } from "@maple/schema";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeFolder, navigatorWith } from "~/lib/fakeStorage";
import { keepOnly, readPrivate, writePrivate } from "~/lib/privateCache";
import { createChatCache, type CachedRoom } from "./chatCache";

const ME = "0190a000-0000-7000-8000-000000000001";
const ROOM = "0190a000-0000-7000-8000-00000000000a";
const householdId = "0190a000-0000-7000-8000-0000000000ff";
const T0 = Date.parse("2026-12-12T14:00:00.000Z");
const at = (second: number) => new Date(T0 + second * 1000);

const post = (second: number, parentId: string | null = null): CloudEvent =>
  createMessagePosted({ householdId, roomId: ROOM, principalId: ME, at: at(second) }, { body: `at ${second}`, parentId, clientId: crypto.randomUUID() });

const room = (over: Partial<CachedRoom> = {}): CachedRoom => ({
  id: ROOM,
  name: "Family",
  visibility: "public",
  createdAt: at(-1000).toISOString(),
  members: [],
  from: at(0).toISOString(),
  atStart: false,
  cursor: null,
  ...over,
});

beforeEach(async () => {
  vi.stubGlobal("navigator", navigatorWith(fakeFolder()));
  await keepOnly(ME);
});
afterEach(() => void vi.unstubAllGlobals());

it("gives back what was written", async () => {
  const events = [post(1), post(2)];
  const chat = { rooms: [room({ cursor: events[1]!.id })], events };
  await createChatCache(ME).write(chat);
  expect(await createChatCache(ME).read()).toEqual(chat);
});

it("is one file, chat.json, with a version", async () => {
  const event = post(1);
  await createChatCache(ME).write({ rooms: [room({ atStart: true, cursor: event.id })], events: [event] });
  expect(JSON.parse((await readPrivate(ME, "chat.json"))!)).toMatchObject({
    v: 1,
    rooms: { [ROOM]: { from: at(0).toISOString(), atStart: true, cursor: event.id } },
    events: [event],
  });
});

it("ignores a file that is damaged, cut short, or of another version", async () => {
  await createChatCache(ME).write({ rooms: [room()], events: [post(1)] });
  const good = (await readPrivate(ME, "chat.json"))!;
  for (const text of ["", "not json", "null", good.slice(0, -20), good.replace('"v":1', '"v":2'), good.replace('"time"', '"when"')]) {
    await writePrivate(ME, "chat.json", text);
    expect(await createChatCache(ME).read()).toBeNull();
  }
});

it("keeps the newest 2,000 events of a room, and moves `from` up to match", async () => {
  const events = Array.from({ length: 2003 }, (_, i) => post(i));
  await createChatCache(ME).write({ rooms: [room({ atStart: true })], events });
  const cached = (await createChatCache(ME).read())!;
  expect(cached.events).toEqual(events.slice(3));
  // A millisecond after the oldest kept: the next read stops before `from`, so it takes in the rest of that one.
  expect(cached.rooms[0]).toMatchObject({ from: new Date(at(3).getTime() + 1).toISOString(), atStart: false });
});

it("keeps all of 2,000, with `from` as it was", async () => {
  const events = Array.from({ length: 2000 }, (_, i) => post(i));
  await createChatCache(ME).write({ rooms: [room({ atStart: true })], events });
  expect(await createChatCache(ME).read()).toEqual({ rooms: [room({ atStart: true })], events });
});

it("a thread's first message from before `from` is kept only for a reply that is kept, and isn't counted", async () => {
  const wanted = post(-500);
  const dropped = post(-400);
  const cutOffStart = post(0);
  const cutOffReply = post(1, dropped.id);
  const rest = Array.from({ length: 1998 }, (_, i) => post(10 + i));
  const replies = [post(5000, wanted.id), post(5001, cutOffStart.id)];
  const oldReaction = createReaction({ householdId, roomId: ROOM, principalId: ME, at: at(-450) }, wanted.id, true, "👍");
  await createChatCache(ME).write({ rooms: [room()], events: [wanted, oldReaction, dropped, cutOffStart, cutOffReply, ...rest, ...replies] });
  const cached = (await createChatCache(ME).read())!;
  expect(cached.events.map((event) => event.id)).toEqual([wanted, cutOffStart, ...rest, ...replies].map((event) => event.id));
  expect(cached.rooms[0]!.from).toBe(new Date(at(10).getTime() + 1).toISOString());
});

it("counts everything as history in a room loaded to its start, even a message dated before the room", async () => {
  const early = post(-5);
  await createChatCache(ME).write({ rooms: [room({ atStart: true })], events: [early, post(1)] });
  expect((await createChatCache(ME).read())!.events).toHaveLength(2);
});
