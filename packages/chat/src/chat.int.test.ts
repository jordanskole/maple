import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAX_BYTES, appendChatEvent, chatEventKey, localFileStore } from "@maple/datasets";
import { createPrismaClient } from "@maple/prisma";
import { SyncResponseSchema, createMessagePosted, eventIdAt, foldChatEvents, timeOfEventId, type CloudEvent } from "@maple/schema";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerContext,
  joinRoom,
  listRooms,
  markRead,
  olderEvents,
  postMessage,
  react,
  syncRooms,
  type Actor,
  type ChatDeps,
} from "./index.js";
import { testHouseholds } from "./test-household.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ago = (ms: number): Date => new Date(Date.now() - ms);

const say = (body: string, parentId: string | null = null) => ({ body, parentId, clientId: randomUUID() });
const ids = (events: readonly { id: string }[]): string[] => events.map((event) => event.id);
const notFound = { name: "ChatRefusal", reason: "not-found" };
const notJoined = { name: "ChatRefusal", reason: "not-joined" };

describe.skipIf(!process.env.DATABASE_URL)("chat (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  let dir: string;
  let deps: ChatDeps;

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.room.count();
  });
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "chat-test-"));
    deps = { prisma, store: localFileStore(dir) };
  });
  afterEach(() => rm(dir, { recursive: true }));
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  /** A message put straight into the dataset, at a time of the test's choosing. */
  async function past(
    roomId: string,
    author: Actor,
    at: Date,
    { body = "Earlier", parentId = null, clientId = randomUUID() }: { body?: string; parentId?: string | null; clientId?: string } = {},
  ): Promise<CloudEvent> {
    const event = createMessagePosted({ householdId: author.householdId, roomId, principalId: author.id, at }, { body, parentId, clientId });
    await appendChatEvent(deps.store, event);
    return event;
  }

  const stored = () => deps.store.list("chat-events/");

  /** Every function that takes a room, asked by this actor about this room and message. */
  const everyWayIn = (actor: Actor, roomId: string, messageId: string): Record<string, () => Promise<unknown>> => ({
    olderEvents: () => olderEvents(deps, actor, roomId, { before: new Date() }),
    postMessage: () => postMessage(deps, actor, roomId, say("Let me in")),
    reply: () => postMessage(deps, actor, roomId, say("Let me in", messageId)),
    react: () => react(deps, actor, roomId, messageId, { emoji: "👍", on: true }),
    markRead: () => markRead(prisma, actor, roomId, messageId),
    joinRoom: () => joinRoom(prisma, actor, roomId),
    answerContext: () => answerContext(deps, actor, roomId, messageId),
  });

  async function expectShutOut(actor: Actor, roomId: string, messageId: string): Promise<void> {
    const [files, rows] = [await stored(), await prisma.roomMember.findMany({ where: { roomId } })];
    for (const [name, call] of Object.entries(everyWayIn(actor, roomId, messageId))) {
      await expect(call(), name).rejects.toMatchObject(notFound);
    }
    expect(ids(await listRooms(prisma, actor))).not.toContain(roomId);
    expect(ids((await syncRooms(deps, actor, { [roomId]: messageId })).rooms)).not.toContain(roomId);
    expect(await stored()).toEqual(files);
    expect(await prisma.roomMember.findMany({ where: { roomId } })).toEqual(rows);
  }

  describe("who may read a room", () => {
    it("a private room is not-found to someone without a row, a parent included", async () => {
      const home = await households.create();
      const [a, b] = [await home.person("A"), await home.person("B", "parent")];
      const roomId = await home.room("Private", "private", [a]);
      const message = await postMessage(deps, a, roomId, say("Just us"));
      await expectShutOut(b, roomId, message.id);
      expect(ids(await listRooms(prisma, a))).toEqual([roomId]);
    });

    it("a person reads a public room without joining, but can't post until they join", async () => {
      const home = await households.create();
      const [a, b] = [await home.person("A"), await home.person("B")];
      const roomId = await home.room("Family", "public", [a]);
      const hello = await postMessage(deps, a, roomId, say("Hello"));

      expect((await olderEvents(deps, b, roomId, { before: new Date(Date.now() + 1) })).events).toEqual([hello]);
      expect((await syncRooms(deps, b, {})).rooms[0]?.page?.events).toEqual([hello]);

      const files = await stored();
      await expect(postMessage(deps, b, roomId, say("Hi"))).rejects.toMatchObject(notJoined);
      await expect(react(deps, b, roomId, hello.id, { emoji: "👍", on: true })).rejects.toMatchObject(notJoined);
      await expect(markRead(prisma, b, roomId, hello.id)).rejects.toMatchObject(notJoined);
      expect(await stored()).toEqual(files);

      await joinRoom(prisma, b, roomId);
      const hi = await postMessage(deps, b, roomId, say("  Hi  ", hello.id));
      expect(hi).toMatchObject({ roomid: roomId, principalid: b.id, householdid: home.id, data: { body: "Hi", parentId: hello.id } });
      const thumb = await react(deps, b, roomId, hello.id, { emoji: "👍", on: true });
      const { events } = await olderEvents(deps, a, roomId, { before: new Date(Date.now() + 1) });
      expect(new Set(ids(events))).toEqual(new Set([hello.id, hi.id, thumb.id]));
      expect(foldChatEvents(events)[0]?.reactions).toEqual([{ emoji: "👍", principalIds: [b.id] }]);
    });

    it("an agent can't read a public room it isn't in", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const agent = await home.agent("helper", a);
      const roomId = await home.room("Family", "public", [a]);
      const message = await postMessage(deps, a, roomId, say("Hello"));
      await expectShutOut(agent, roomId, message.id);
    });

    it("an agent can't join by itself", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const agent = await home.agent("helper", a);
      const outside = await home.room("Family", "public", [a]);
      const inside = await home.room("Garden", "public", [a, agent]);
      await expect(joinRoom(prisma, agent, outside)).rejects.toMatchObject(notFound);
      await expect(joinRoom(prisma, agent, inside)).rejects.toMatchObject(notFound);
      expect(await prisma.roomMember.count({ where: { roomId: outside } })).toBe(1);
    });

    it("an automation reads only a room it is in, and can't join by itself", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const [outside, inside] = [await home.room("Family", "public", [a]), await home.room("Garden", "public", [a])];
      const weather = await home.automation("Morning weather", a, [inside]);
      const message = await postMessage(deps, a, outside, say("Hello"));
      await expectShutOut(weather, outside, message.id);
      expect(ids(await listRooms(prisma, weather))).toEqual([inside]);
    });

    it("a removed person reads nothing, even in a room they had joined", async () => {
      const home = await households.create();
      const [a, b] = [await home.person("A"), await home.person("B")];
      const family = await home.room("Family", "public", [a, b]);
      const ours = await home.room("Private", "private", [a, b]);
      const [one, two] = [await postMessage(deps, a, family, say("One")), await postMessage(deps, a, ours, say("Two"))];
      await prisma.member.update({ where: { id: b.id }, data: { removedAt: new Date() } });
      await expectShutOut(b, family, one.id);
      await expectShutOut(b, ours, two.id);
      expect((await syncRooms(deps, b, {})).rooms).toEqual([]);
    });

    it("another household reads nothing, and neither does someone who claims to be in this one", async () => {
      const [home, next] = [await households.create(), await households.create()];
      const [a, stranger] = [await home.person("A"), await next.person("A")];
      const roomId = await home.room("Family", "public", [a]);
      const message = await postMessage(deps, a, roomId, say("Hello"));
      await expectShutOut(stranger, roomId, message.id);
      await expectShutOut({ ...stranger, householdId: home.id }, roomId, message.id);
      await expectShutOut({ ...a, id: randomUUID() }, roomId, message.id);
    });

    it("an agent that claims to be a person is still an agent", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const agent = await home.agent("helper", a);
      const roomId = await home.room("Family", "public", [a]);
      const message = await postMessage(deps, a, roomId, say("Hello"));
      await expectShutOut({ ...agent, kind: "member" }, roomId, message.id);
    });

    it("a room id that isn't a UUID, or is no room's, is not-found", async () => {
      const home = await households.create();
      const a = await home.person("A");
      for (const roomId of ["nope", "../x", "", randomUUID()]) {
        for (const [name, call] of Object.entries(everyWayIn(a, roomId, eventIdAt(new Date())))) {
          await expect(call(), `${name} ${roomId}`).rejects.toMatchObject(notFound);
        }
      }
    });

    it("a room id in capitals is the same room, with one folder", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a]);
      const first = await postMessage(deps, a, roomId.toUpperCase(), say("Hello"));
      const reply = await postMessage(deps, a, roomId.toUpperCase(), say("Again", first.id));
      expect(first.roomid).toBe(roomId);
      const { events } = await olderEvents(deps, a, roomId.toUpperCase(), { before: new Date(Date.now() + 1) });
      expect(new Set(ids(events))).toEqual(new Set([first.id, reply.id]));
      expect((await answerContext(deps, a, roomId.toUpperCase(), reply.id)).room.id).toBe(roomId);
    });

    it("joining twice changes nothing, and keeps the read marker", async () => {
      const home = await households.create();
      const [a, b] = [await home.person("A"), await home.person("B")];
      const family = await home.room("Family", "public", [a]);
      const ours = await home.room("Private", "private", [b]);
      const message = await postMessage(deps, a, family, say("Hello"));
      await joinRoom(prisma, b, family);
      const marker = await markRead(prisma, b, family, message.id);
      await joinRoom(prisma, b, family);
      await joinRoom(prisma, b, ours);
      expect(await prisma.roomMember.findMany({ where: { principalId: b.id, roomId: family } })).toMatchObject([{ lastReadAt: marker }]);
      expect(await prisma.roomMember.count({ where: { roomId: ours } })).toBe(1);
    });
  });

  describe("saving", () => {
    it("refuses a parent from another room, and one that doesn't exist", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const [family, garden] = [await home.room("Family", "public", [a]), await home.room("Garden", "public", [a])];
      const elsewhere = await postMessage(deps, a, garden, say("In the garden"));
      const here = await postMessage(deps, a, family, say("Here"));
      const reaction = await react(deps, a, family, here.id, { emoji: "🎉", on: true });
      const files = await stored();
      for (const parentId of [elsewhere.id, eventIdAt(new Date()), randomUUID(), "nope", reaction.id]) {
        await expect(postMessage(deps, a, family, say("Reply", parentId)), parentId).rejects.toMatchObject(notFound);
      }
      expect(await stored()).toEqual(files);
    });

    it("refuses a reaction to another room's message, and to a reaction", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const [family, garden] = [await home.room("Family", "public", [a]), await home.room("Garden", "public", [a])];
      const elsewhere = await postMessage(deps, a, garden, say("In the garden"));
      const here = await postMessage(deps, a, family, say("Here"));
      const reaction = await react(deps, a, family, here.id, { emoji: "🎉", on: true });
      const files = await stored();
      for (const target of [elsewhere.id, reaction.id, eventIdAt(new Date()), "nope"]) {
        await expect(react(deps, a, family, target, { emoji: "👍", on: true }), target).rejects.toMatchObject(notFound);
      }
      expect(await stored()).toEqual(files);
    });

    it("keeps an agent's version and cut-off mark, and drops them from a person's message", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const agent = await home.agent("helper", a);
      const roomId = await home.room("Family", "public", [a, agent]);
      const marks = { agentVersionId: randomUUID(), cutOff: true as const };
      const mine = { ...say("Hello"), ...marks };
      const { agentVersionId: _version, cutOff: _cutOff, ...plain } = mine;
      expect((await postMessage(deps, a, roomId, mine)).data).toEqual(plain);
      const answer = { ...say("Hi"), ...marks };
      expect((await postMessage(deps, agent, roomId, answer)).data).toEqual(answer);
    });

    it("keeps an agent's card, and drops it from a person's message", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const agent = await home.agent("helper", a);
      const roomId = await home.room("Family", "public", [a, agent]);
      const card = { v: 1 as const, blocks: [{ type: "heading" as const, text: "Today" }] };
      const mine = { ...say("Hello"), card };
      const { card: _card, ...plain } = mine;
      expect((await postMessage(deps, a, roomId, mine)).data).toEqual(plain);
      const answer = { ...say("Hi"), card };
      expect((await postMessage(deps, agent, roomId, answer)).data).toEqual(answer);
    });

    it("keeps an automation's card, and drops an agent's marks from its message", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a]);
      const weather = await home.automation("Morning weather", a, [roomId]);
      const card = { v: 1 as const, blocks: [{ type: "heading" as const, text: "Today" }] };
      const announcement = { ...say("Sunny"), card };
      const posted = await postMessage(deps, weather, roomId, { ...announcement, agentVersionId: randomUUID(), cutOff: true });
      expect(posted).toMatchObject({ principalid: weather.id, roomid: roomId });
      expect(posted.data).toEqual(announcement);
      const plain = say("No card");
      expect((await postMessage(deps, weather, roomId, plain)).data).toEqual(plain);
    });

    it("the read marker never goes back, and never past now", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a], ago(DAY));
      const [older, newer] = [eventIdAt(ago(2 * MINUTE)), eventIdAt(ago(MINUTE))];

      expect(await markRead(prisma, a, roomId, older)).toEqual(timeOfEventId(older));
      expect(await markRead(prisma, a, roomId, newer)).toEqual(timeOfEventId(newer));
      expect(await markRead(prisma, a, roomId, older)).toEqual(timeOfEventId(newer));

      const start = Date.now();
      const capped = await markRead(prisma, a, roomId, eventIdAt(new Date(start + DAY)));
      expect(capped.getTime()).toBeGreaterThanOrEqual(start);
      expect(capped.getTime()).toBeLessThanOrEqual(Date.now());
      expect((await listRooms(prisma, a))[0]?.members[0]?.lastReadAt).toBe(capped.toISOString());
    });

    it("moves only the caller's marker in that room, and refuses an id that isn't an event's", async () => {
      const home = await households.create();
      const [a, b] = [await home.person("A"), await home.person("B")];
      const [family, garden] = [await home.room("Family", "public", [a, b]), await home.room("Garden", "public", [a, b])];
      await expect(markRead(prisma, a, family, "nope")).rejects.toMatchObject(notFound);
      await markRead(prisma, a, family, eventIdAt(new Date()));
      const moved = await prisma.roomMember.findMany({ where: { roomId: { in: [family, garden] }, lastReadAt: { not: null } } });
      expect(moved).toMatchObject([{ roomId: family, principalId: a.id }]);
    });
  });

  describe("reading", () => {
    it("names every member of the room, agents and removed people included", async () => {
      const home = await households.create();
      const [kid, b] = [await home.person("Kid", "kid"), await home.person("B")];
      const agent = await home.agent("helper", b);
      const roomId = await home.room("Family", "public", [kid, b, agent]);
      await prisma.member.update({ where: { id: b.id }, data: { removedAt: new Date() } });

      const [room] = SyncResponseSchema.parse(await syncRooms(deps, kid, {})).rooms;
      expect(room).toMatchObject({ id: roomId, name: "Family", visibility: "public" });
      const byId = new Map(room?.members.map((m) => [m.principalId, m]));
      expect(byId.size).toBe(3);
      expect(byId.get(kid.id)).toMatchObject({ kind: "member", displayName: "Kid", handle: null, removed: false, lastReadAt: null });
      expect(byId.get(b.id)).toMatchObject({ kind: "member", displayName: "B", handle: null, removed: true });
      expect(byId.get(agent.id)).toMatchObject({ kind: "agent", displayName: "Agent helper", handle: "helper", removed: false });
    });

    it("the room's member list names a joined automation, by its current name", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a]);
      const weather = await home.automation("Morning weather", a, [roomId]);
      const listed = async () => {
        const [room] = SyncResponseSchema.parse(await syncRooms(deps, a, {})).rooms;
        return room?.members.find((m) => m.principalId === weather.id);
      };
      expect(await listed()).toMatchObject({ kind: "automation", displayName: "Morning weather", handle: null, removed: false });
      await prisma.automationDefinition.update({ where: { principalId: weather.id }, data: { name: "Daily weather" } });
      expect(await listed()).toMatchObject({ displayName: "Daily weather" });
    });

    it("lists rooms oldest first", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const newer = await home.room("Newer", "private", [a], ago(DAY));
      const family = await home.room("Family", "public", [], ago(2 * DAY));
      expect(ids(await listRooms(prisma, a))).toEqual([family, newer]);
    });

    it("sync returns history for a room it isn't told about, and only newer events for one it is", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const created = ago(30 * DAY);
      const [family, garden] = [await home.room("Family", "public", [a], created), await home.room("Garden", "public", [a], ago(29 * DAY))];
      const [old, held, fresh] = [await past(family, a, ago(3 * DAY)), await past(family, a, ago(2 * DAY)), await past(family, a, ago(DAY))];
      const planted = await past(garden, a, ago(DAY));

      const { rooms } = SyncResponseSchema.parse(await syncRooms(deps, a, { [family]: held.id }));
      expect(ids(rooms)).toEqual([family, garden]);
      expect(rooms[0]).toMatchObject({ page: null, more: false, threadStarts: [] });
      // The id it gave may come back too: readers merge by id.
      expect(ids(rooms[0]!.events)).toEqual([held.id, fresh.id]);
      expect(rooms[1]).toMatchObject({ events: [], threadStarts: [], more: false, page: { atStart: true } });
      expect(ids(rooms[1]!.page!.events)).toEqual([planted.id]);

      const { page } = (await syncRooms(deps, a, {})).rooms[0]!;
      expect(page).toMatchObject({ atStart: true, from: created.toISOString(), threadStarts: [] });
      expect(ids(page!.events)).toEqual([old.id, held.id, fresh.id]);
    });

    it("sync leaves out a room the actor can no longer read", async () => {
      const home = await households.create();
      const [a, b] = [await home.person("A"), await home.person("B")];
      const family = await home.room("Family", "public", [a, b]);
      const ours = await home.room("Private", "private", [a, b]);
      const held = await postMessage(deps, a, ours, say("Ours"));
      expect(ids((await syncRooms(deps, b, { [ours]: held.id })).rooms)).toEqual([family, ours]);

      await prisma.roomMember.delete({ where: { roomId_principalId: { roomId: ours, principalId: b.id } } });
      expect(ids((await syncRooms(deps, b, { [ours]: held.id })).rooms)).toEqual([family]);
    });

    it("leaves out the first messages that an answer has no room for, not the newest", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a], ago(400 * DAY));
      const starts = await Promise.all(Array.from({ length: 12 }, (_, i) => past(roomId, a, ago((300 - i) * DAY), { body: "字".repeat(16_000) })));
      const held = await past(roomId, a, ago(5 * DAY));
      for (const start of starts) await past(roomId, a, ago(DAY - starts.indexOf(start) * MINUTE), { parentId: start.id });
      const { events, threadStarts } = (await syncRooms(deps, a, { [roomId]: held.id })).rooms[0]!;
      expect(events.filter((event) => event.id > held.id)).toHaveLength(12);
      expect(Buffer.byteLength(JSON.stringify(threadStarts))).toBeLessThan(MAX_BYTES + 1000);
      expect(ids(threadStarts)).toEqual(ids(starts.slice(-threadStarts.length).reverse()));
    });

    it("sends the first message of an old thread with a new reply", async () => {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a], ago(400 * DAY));
      const start = await past(roomId, a, ago(300 * DAY));
      const filler = await Promise.all(Array.from({ length: 50 }, (_, i) => past(roomId, a, ago(5 * DAY - i * MINUTE))));
      const replies = [await postMessage(deps, a, roomId, say("Late", start.id)), await postMessage(deps, a, roomId, say("Later", start.id))];
      const near = await postMessage(deps, a, roomId, say("Near", replies[0]!.id));

      const held = (await syncRooms(deps, a, { [roomId]: filler.at(-1)!.id })).rooms[0]!;
      expect(ids(held.events)).toEqual(expect.arrayContaining(ids([...replies, near])));
      // Once, however many replies; and not the parent that is already among the events.
      expect(held.threadStarts).toEqual([start]);
      const recent = (await syncRooms(deps, a, {})).rooms[0]!;
      expect(recent.page).toMatchObject({ atStart: false, threadStarts: [start] });
      expect(recent.threadStarts).toEqual([]);
      const page = await olderEvents(deps, a, roomId, { before: new Date(Date.now() + 1) });
      expect(page.threadStarts).toEqual([start]);
      const back = await olderEvents(deps, a, roomId, { before: new Date(page.from), to: timeOfEventId(start.id) });
      expect(back).toMatchObject({ events: [start], threadStarts: [] });
    });
  });

  describe("a room whose newest event can't be read", () => {
    async function damagedRoom() {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a]);
      const garden = await home.room("Garden", "public", [a]);
      const held = await postMessage(deps, a, roomId, say("Held"));
      const planted = await postMessage(deps, a, garden, say("Planted"));
      const key = chatEventKey({ householdId: home.id, roomId }, held.id);
      return { a, roomId, garden, held, planted, key };
    }

    it("has nothing new, with a warning, and the other rooms are complete", async () => {
      const { a, roomId, garden, held, planted, key } = await damagedRoom();
      await deps.store.put(key, Buffer.from("junk with private words"));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const { rooms } = SyncResponseSchema.parse(await syncRooms(deps, a, { [roomId]: held.id }));
        expect(ids(rooms)).toEqual([roomId, garden]);
        expect(rooms[0]).toMatchObject({ name: "Family", page: null, events: [], threadStarts: [], more: false });
        expect(ids(rooms[1]!.page!.events)).toEqual([planted.id]);
        const warnings = warn.mock.calls.flat().join("\n");
        expect(warnings).toContain(`[chat] nothing new from room ${roomId}`);
        expect(warnings).not.toContain("private words");
      } finally {
        warn.mockRestore();
      }
    });

    it("doesn't look empty to someone who has none of it: there is older history to ask for", async () => {
      const { a, garden, planted, key } = await damagedRoom();
      await deps.store.put(key, Buffer.from("junk with private words"));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const asked = Date.now();
        const { rooms } = SyncResponseSchema.parse(await syncRooms(deps, a, {}));
        expect(rooms[0]).toMatchObject({ page: { events: [], threadStarts: [], atStart: false }, events: [], more: false });
        // It claims no history at all.
        expect(Date.parse(rooms[0]!.page!.from)).toBeGreaterThanOrEqual(asked);
        expect(rooms[1]).toMatchObject({ id: garden, page: { atStart: true } });
        expect(ids(rooms[1]!.page!.events)).toEqual([planted.id]);
      } finally {
        warn.mockRestore();
      }
    });

    it("a store that fails for it still fails the sync", async () => {
      const { a, roomId, held, key: damaged } = await damagedRoom();
      const denied = new Error("Access denied");
      const { store } = deps;
      const failing = { ...store, get: (key: string) => (key === damaged ? Promise.reject(denied) : store.get(key)) };
      await expect(syncRooms({ prisma, store: failing }, a, { [roomId]: held.id })).rejects.toBe(denied);
      await expect(syncRooms({ prisma, store: failing }, a, {})).rejects.toBe(denied);
    });
  });

  describe("a thread whose first message can't be had", () => {
    async function lateReply() {
      const home = await households.create();
      const a = await home.person("A");
      const roomId = await home.room("Family", "public", [a], ago(400 * DAY));
      const garden = await home.room("Garden", "public", [a]);
      const start = await past(roomId, a, ago(300 * DAY));
      const held = await past(roomId, a, ago(DAY));
      const reply = await postMessage(deps, a, roomId, say("Late", start.id));
      const planted = await postMessage(deps, a, garden, say("Planted"));
      return { a, roomId, held, reply, planted, start, startKey: chatEventKey({ householdId: home.id, roomId }, start.id) };
    }

    it("a damaged one is left out, with a warning, and every room still answers", async () => {
      const { a, roomId, held, reply, planted, start, startKey } = await lateReply();
      await deps.store.put(startKey, Buffer.from("junk with private words"));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const { rooms } = await syncRooms(deps, a, { [roomId]: held.id });
        expect(ids(rooms[0]!.events)).toEqual([held.id, reply.id]);
        expect(rooms[0]!.threadStarts).toEqual([]);
        expect(ids(rooms[1]!.page!.events)).toEqual([planted.id]);
        const warnings = warn.mock.calls.flat().join("\n");
        expect(warnings).toContain(`[chat] leaving out ${start.id}`);
        expect(warnings).not.toContain("private words");
      } finally {
        warn.mockRestore();
      }
    });

    it("a store that fails for it still fails the sync", async () => {
      const { a, roomId, held, startKey } = await lateReply();
      const denied = new Error("Access denied");
      const { store } = deps;
      const failing = { ...store, get: (key: string) => (key === startKey ? Promise.reject(denied) : store.get(key)) };
      await expect(syncRooms({ prisma, store: failing }, a, { [roomId]: held.id })).rejects.toBe(denied);
    });
  });

  describe("what an agent is given", () => {
    async function withAgent(createdAt?: Date) {
      const home = await households.create();
      const a = await home.person("A");
      const agent = await home.agent("helper", a);
      return { home, a, agent, roomId: await home.room("Family", "public", [a, agent], createdAt) };
    }

    it("an agent asked in a thread gets that thread; asked in the room, gets no replies", async () => {
      const { a, agent, roomId } = await withAgent(ago(400 * DAY));
      const start = await past(roomId, a, ago(300 * DAY), { body: "Old thread" });
      const other = await past(roomId, a, ago(20 * DAY), { body: "Other" });
      const reply = await past(roomId, a, ago(4 * MINUTE), { parentId: start.id });
      await past(roomId, a, ago(3 * MINUTE), { parentId: other.id });
      const asked = await past(roomId, a, ago(2 * MINUTE), { body: "@helper in the thread?", parentId: start.id });
      const inRoom = await past(roomId, a, ago(MINUTE), { body: "@helper in the room?" });
      await past(roomId, a, ago(MINUTE / 2), { parentId: start.id });
      await past(roomId, a, ago(MINUTE / 3));

      const thread = await answerContext(deps, agent, roomId, asked.id);
      expect(ids(thread.history)).toEqual([start.id, reply.id, asked.id]);
      expect(thread.message).toMatchObject({ id: asked.id, parentId: start.id, authorId: a.id, body: "@helper in the thread?" });
      expect(thread.room).toMatchObject({ id: roomId, name: "Family" });

      const room = await answerContext(deps, agent, roomId, inRoom.id);
      expect(ids(room.history)).toEqual([start.id, other.id, inRoom.id]);
      expect(room.message.id).toBe(inRoom.id);
    });

    it("gives the whole of a thread that takes more than one read", async () => {
      const { a, agent, roomId } = await withAgent(ago(400 * DAY));
      const start = await past(roomId, a, ago(2 * DAY));
      // A read holds 500 events, so the first one stops short of the thread's start.
      const replies = await Promise.all(Array.from({ length: 505 }, (_, i) => past(roomId, a, ago(DAY - i * 1000), { parentId: start.id })));
      const { history } = await answerContext(deps, agent, roomId, replies.at(-1)!.id);
      expect(ids(history)).toEqual(ids([start, ...replies]));
    }, 30_000); // It writes 506 files, which a busy CI machine takes seconds over.

    it("the room's history is its last 50 messages, however many replies came since", async () => {
      const { a, agent, roomId } = await withAgent(ago(400 * DAY));
      const roots = await Promise.all(Array.from({ length: 52 }, (_, i) => past(roomId, a, ago(100 * DAY - i * MINUTE))));
      await Promise.all(Array.from({ length: 55 }, (_, i) => past(roomId, a, ago(2 * DAY - i * MINUTE), { parentId: roots[0]!.id })));
      const asked = await past(roomId, a, ago(MINUTE));
      const { history } = await answerContext(deps, agent, roomId, asked.id);
      expect(ids(history)).toEqual(ids([...roots.slice(-49), asked]));
    });

    it("an agent's context never holds another room's messages", async () => {
      const { home, a, agent, roomId } = await withAgent(ago(DAY));
      const garden = await home.room("Garden", "private", [a, agent], ago(DAY));
      const elsewhere = await past(garden, a, ago(3 * MINUTE), { body: "Secret" });
      const here = await past(roomId, a, ago(2 * MINUTE));
      const asked = await past(roomId, a, ago(MINUTE));
      const context = await answerContext(deps, agent, roomId, asked.id);
      expect(ids(context.history)).toEqual([here.id, asked.id]);
      expect(JSON.stringify(context)).not.toContain("Secret");
      await expect(answerContext(deps, agent, roomId, elsewhere.id)).rejects.toMatchObject(notFound);
    });

    it("answers only a message: a reaction, or no such event, is not-found", async () => {
      const { a, agent, roomId } = await withAgent();
      const message = await postMessage(deps, a, roomId, say("Hello"));
      const reaction = await react(deps, a, roomId, message.id, { emoji: "👍", on: true });
      for (const id of [reaction.id, eventIdAt(new Date()), "nope"]) {
        await expect(answerContext(deps, agent, roomId, id), id).rejects.toMatchObject(notFound);
      }
    });

    it("a message sent twice can be asked about by its later id, in the room and in a thread", async () => {
      const { a, agent, roomId } = await withAgent(ago(DAY));
      const clientId = randomUUID();
      const start = await past(roomId, a, ago(9 * MINUTE), { body: "Sent twice", clientId });
      await past(roomId, a, ago(8 * MINUTE), { body: "In between" });
      const retry = await past(roomId, a, ago(7 * MINUTE), { body: "Sent twice", clientId });

      const room = await answerContext(deps, agent, roomId, retry.id);
      expect(room.message).toMatchObject({ id: retry.id, body: "Sent twice" });
      expect(ids(room.history)).toEqual([start.id]);

      // One reply points at each copy; both are in the one thread.
      const reply = await past(roomId, a, ago(6 * MINUTE), { parentId: start.id });
      const asked = await past(roomId, a, ago(5 * MINUTE), { parentId: retry.id });
      const thread = await answerContext(deps, agent, roomId, asked.id);
      expect(ids(thread.history)).toEqual([start.id, reply.id, asked.id]);
    });
  });
});
