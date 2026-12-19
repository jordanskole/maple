import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { inspect } from "node:util";
import { tmpdir } from "node:os";
import path from "node:path";
import { localFileStore, type FileStore } from "@maple/datasets";
import { createMember, createPrismaClient } from "@maple/prisma";
import { ChatPageSchema, CloudEventSchema, MarkReadResponseSchema, SyncResponseSchema, eventIdAt, type CloudEvent } from "@maple/schema";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApi } from "../shared/api.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { testHouseholds } from "../automations/test-household.js";
import { CHAT_ROUTES } from "./routes.js";

const say = (body: string) => ({ body, parentId: null, clientId: randomUUID() });

describe.skipIf(!process.env.DATABASE_URL)("the chat routes (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  let dir: string;
  let store: FileStore;
  let app: ReturnType<typeof createApi>;
  let home: Awaited<ReturnType<typeof households.create>>;
  let otherParent: string;
  let readOnly: string;
  let family: string;
  let secret: string;

  beforeAll(async () => {
    home = await households.create();
    const parentRole = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: home.id, name: "parent" } } });
    const none = await prisma.role.create({ data: { householdId: home.id, name: "watcher", permissions: [] } });
    otherParent = (await createMember(prisma, { householdId: home.id, displayName: "Other parent", roleIds: [parentRole.id] })).id;
    readOnly = (await createMember(prisma, { householdId: home.id, displayName: "Watcher", roleIds: [none.id] })).id;
    const room = (name: string, visibility: "public" | "private", members: string[]) =>
      prisma.room.create({ data: { householdId: home.id, name, visibility, members: { create: members.map((principalId) => ({ principalId })) } } });
    family = (await room("Family", "public", [home.parentId, home.kidId, otherParent, readOnly])).id;
    secret = (await room("Secret", "private", [home.parentId, home.kidId])).id;
  });
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "chat-routes-test-"));
    store = localFileStore(dir);
    app = createApi(CHAT_ROUTES, { prisma, store, identityOf: testIdentityOf });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true });
  });
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  const call = (member: string | null, method: string, url: string, body?: object) =>
    app.request(url, {
      method,
      headers: { ...(member ? { "x-test-member": member } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const post = (member: string, room: string, body: object = say("Hello")) => call(member, "POST", `/v1/chat/rooms/${room}/messages`, body);
  const posted = async (member: string, room: string, body = "Hello"): Promise<CloudEvent> => CloudEventSchema.parse(await (await post(member, room, say(body))).json());

  it("every route refuses a caller it doesn't know", async () => {
    expect(CHAT_ROUTES.length).toBe(6);
    for (const route of CHAT_ROUTES) {
      const url = route.path.replace(":id", family).replace(":messageId", eventIdAt(new Date()));
      for (const member of [null, randomUUID()]) {
        const res = await call(member, route.method, url, route.method === "GET" ? undefined : {});
        expect([route.method, url, res.status]).toEqual([route.method, url, 401]);
      }
    }
  });

  it("someone without create:message@self can read but not post or react", async () => {
    const message = await posted(home.parentId, family);
    expect((await call(readOnly, "POST", "/v1/chat/sync", { after: {} })).status).toBe(200);
    expect((await call(readOnly, "GET", `/v1/chat/rooms/${family}/events?before=${new Date().toISOString()}`)).status).toBe(200);
    expect((await post(readOnly, family)).status).toBe(403);
    const react = await call(readOnly, "POST", `/v1/chat/rooms/${family}/messages/${message.id}/reactions`, { emoji: "👍", on: true });
    expect(react.status).toBe(403);
  });

  it("another parent gets 404 for a private room, on every room route", async () => {
    const message = await posted(home.parentId, secret);
    const asked = (room: string, messageId: string) =>
      [
        ["GET", `/v1/chat/rooms/${room}/events?before=${new Date().toISOString()}`, undefined],
        ["POST", `/v1/chat/rooms/${room}/messages`, say("Hello")],
        ["POST", `/v1/chat/rooms/${room}/messages/${messageId}/reactions`, { emoji: "👍", on: true }],
        ["PUT", `/v1/chat/rooms/${room}/read`, { eventId: messageId }],
        ["POST", `/v1/chat/rooms/${room}/join`, undefined],
      ] as const;
    const answers = async (room: string, messageId: string) =>
      Promise.all(
        asked(room, messageId).map(async ([method, url, body]) => {
          const res = await call(otherParent, method, url, body);
          return [res.status, await res.json()];
        }),
      );
    const missing = await answers(randomUUID(), message.id);
    const refused = await answers(secret, message.id);
    expect(refused.map(([status]) => status)).toEqual([404, 404, 404, 404, 404]);
    expect(refused).toEqual(missing);
  });

  it("a kid, who can't list members, gets the names of a room's members", async () => {
    const res = await call(home.kidId, "POST", "/v1/chat/sync", { after: {} });
    expect(res.status).toBe(200);
    const sync = SyncResponseSchema.parse(await res.json());
    const room = sync.rooms.find((r) => r.id === family)!;
    expect(room.members.map((m) => m.displayName).sort()).toEqual(["Other parent", "Watcher", "kid", "parent"]);
  });

  it("a message posted by one person is in the next person's sync", async () => {
    const res = await post(home.parentId, family, say("Pickup at 3"));
    expect(res.status).toBe(201);
    const event = CloudEventSchema.parse(await res.json());
    const sync = SyncResponseSchema.parse(await (await call(home.kidId, "POST", "/v1/chat/sync", { after: {} })).json());
    const page = sync.rooms.find((r) => r.id === family)!.page!;
    expect(page.events.map((e) => e.id)).toContain(event.id);
  });

  it("refuses a blank body and one of 16,001 characters", async () => {
    expect((await post(home.parentId, family, say("   "))).status).toBe(400);
    expect((await post(home.parentId, family, say("a".repeat(16_001)))).status).toBe(400);
    expect((await post(home.parentId, family, say("a".repeat(16_000)))).status).toBe(201);
  });

  it("answers sync, read, join, react and the older page as designed", async () => {
    const message = await posted(home.parentId, family);
    const reaction = await call(home.kidId, "POST", `/v1/chat/rooms/${family}/messages/${message.id}/reactions`, { emoji: "👍", on: true });
    expect(reaction.status).toBe(201);
    expect(CloudEventSchema.parse(await reaction.json()).type).toBe("Chat.Reaction.Added");

    const read = await call(home.kidId, "PUT", `/v1/chat/rooms/${family}/read`, { eventId: message.id });
    expect(read.status).toBe(200);
    expect(Date.parse(MarkReadResponseSchema.parse(await read.json()).lastReadAt)).toBe(Date.parse(message.time));

    const join = await call(home.parentId, "POST", `/v1/chat/rooms/${family}/join`);
    expect(join.status).toBe(200);
    expect(await join.json()).toEqual({});

    const future = new Date(Date.now() + 60_000).toISOString();
    const older = await call(home.kidId, "GET", `/v1/chat/rooms/${family}/events?before=${future}&to=2026-01-01T00:00:00.000Z`);
    expect(older.status).toBe(200);
    expect(ChatPageSchema.parse(await older.json()).events.map((e) => e.id)).toContain(message.id);
  });

  it("refuses a missing or bad before, a bad to, and dates before 1970", async () => {
    const now = new Date().toISOString();
    const url = (query: string) => `/v1/chat/rooms/${family}/events${query}`;
    for (const query of [
      "",
      "?before=yesterday",
      "?before=2026-12-12",
      "?before=2026-12-12T10:00:00%2B01:00",
      "?before=1969-12-31T23:59:59.999Z",
      `?before=${now}&to=soon`,
      `?before=${now}&to=1969-12-31T00:00:00.000Z`,
    ]) {
      const res = await call(home.kidId, "GET", url(query));
      expect([query, res.status]).toEqual([query, 400]);
    }
  });

  it("never writes a message's text to the log", async () => {
    const secretText = "my pin is 4821 and the dog's name is Biscuit";
    const logged: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: object[]) => void logged.push(args.map((a) => inspect(a, { depth: null })).join(" ")));
    }
    app = createApi(CHAT_ROUTES, {
      prisma,
      store: { ...store, put: () => Promise.reject(new Error("The disk is full", { cause: { key: "chat-events/x" } })), list: store.list, exists: store.exists, get: store.get },
      identityOf: testIdentityOf,
    });
    const res = await post(home.parentId, family, say(secretText));
    expect(res.status).toBe(500);
    expect(logged.length).toBeGreaterThan(0); // the failure is logged, just not the text
    for (const line of logged) {
      expect(line).not.toContain("4821");
      expect(line).not.toContain("Biscuit");
    }
    expect(JSON.stringify(await res.json())).not.toContain("Biscuit");
  });
});
