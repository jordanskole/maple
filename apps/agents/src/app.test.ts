import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { postMessage, type Actor, type ChatDeps } from "@maple/chat";
import { localFileStore } from "@maple/datasets";
import { createPrismaClient, ensureStarterRoles, upsertAgent, upsertMember, type PrismaClient } from "@maple/prisma";
import {
  HOUSE_AGENT,
  HOUSE_AGENT_CONFIG,
  PLACEHOLDER_HOUSEHOLD,
  PLACEHOLDER_MEMBERS,
  type StartRunRequest,
} from "@maple/schema";
import type { AgentStreamEvent } from "@strands-agents/sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { RunRegistry } from "./runs.js";

const textEvent = (text: string) =>
  ({
    type: "modelStreamUpdateEvent",
    event: { type: "modelContentBlockDeltaEvent", delta: { type: "textDelta", text } },
  }) as unknown as AgentStreamEvent;

const resultEvent = (text: string) =>
  ({
    type: "agentResultEvent",
    result: { stopReason: "endTurn", lastMessage: { content: [{ type: "textBlock", text }] } },
  }) as unknown as AgentStreamEvent;

async function* stubStream(): AsyncGenerator<AgentStreamEvent> {
  yield textEvent("Hi ");
  yield textEvent("there");
  yield resultEvent("Hi there");
}

/** Parse the `id:`/`data:` lines of an SSE body. */
function parseSse(body: string): { id: number; event: Record<string, unknown> }[] {
  return body
    .split("\n\n")
    .map((block) => block.split("\n"))
    .filter((lines) => lines.some((l) => l.startsWith("data: ")))
    .map((lines) => ({
      id: Number(lines.find((l) => l.startsWith("id: "))?.slice(4)),
      event: JSON.parse(lines.find((l) => l.startsWith("data: "))?.slice(6) ?? "null") as Record<string, unknown>,
    }));
}

describe("agents HTTP app: open run cap", () => {
  it("429s a full registry before loading any agent or calling the model", async () => {
    // A registry that allows no runs is always full; a database that is touched fails the request.
    const untouched = new Proxy(
      {},
      {
        get: () => {
          throw new Error("the database was used");
        },
      },
    ) as PrismaClient;
    const streamFor = vi.fn(() => stubStream());
    const registry = new RunRegistry({ maxOpenRuns: 0 });
    const app = createApp({ prisma: untouched, store: localFileStore("/nonexistent/chat-store"), registry, streamFor });
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentId: HOUSE_AGENT.id, roomId: randomUUID(), messageId: randomUUID() }),
      });
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: "too_many_runs" });
      expect(streamFor).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe.skipIf(!process.env.DATABASE_URL)("agents HTTP app (local Postgres)", () => {
  const prisma = createPrismaClient();
  const principalIds: string[] = [];
  const author = PLACEHOLDER_MEMBERS[0];
  if (!author) throw new Error("no placeholder members");
  let server: Server;
  let base: string;
  let noVersionAgentId = "";

  let dir = "";
  let roomId = "";
  let messageId = "";
  let store: ChatDeps["store"];

  const post = (body: unknown) =>
    fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const request = (agentId: string): StartRunRequest => ({ agentId, roomId, messageId });

  async function freshId(): Promise<string> {
    const [row] = await prisma.$queryRaw<[{ id: string }]>`SELECT uuidv7()::text AS id`;
    principalIds.push(row.id);
    return row.id;
  }

  async function startRun(): Promise<string> {
    const res = await post(request(HOUSE_AGENT.id));
    expect(res.status).toBe(201);
    return ((await res.json()) as { runId: string }).runId;
  }

  beforeAll(async () => {
    await prisma.household.upsert({ where: { id: PLACEHOLDER_HOUSEHOLD.id }, create: PLACEHOLDER_HOUSEHOLD, update: {} });
    await ensureStarterRoles(prisma, PLACEHOLDER_HOUSEHOLD.id);
    for (const member of PLACEHOLDER_MEMBERS) await upsertMember(prisma, member);
    await upsertAgent(prisma, HOUSE_AGENT, HOUSE_AGENT_CONFIG);

    // One person alone with the house agent, who answers without being mentioned.
    dir = await mkdtemp(path.join(tmpdir(), "agents-app-test-"));
    store = localFileStore(dir);
    const room = await prisma.room.create({
      data: {
        householdId: PLACEHOLDER_HOUSEHOLD.id,
        name: "App test",
        visibility: "private",
        members: { create: [{ principalId: author.id }, { principalId: HOUSE_AGENT.id }] },
      },
    });
    roomId = room.id;
    const asker: Actor = { id: author.id, kind: "member", householdId: PLACEHOLDER_HOUSEHOLD.id };
    messageId = (await postMessage({ prisma, store }, asker, roomId, { body: "Hello", parentId: null, clientId: randomUUID() })).id;

    noVersionAgentId = await freshId();
    await prisma.principal.create({
      data: { id: noVersionAgentId, kind: "agent", householdId: PLACEHOLDER_HOUSEHOLD.id },
    });
    await prisma.agent.create({
      data: {
        id: noVersionAgentId,
        householdId: PLACEHOLDER_HOUSEHOLD.id,
        handle: `nover-${noVersionAgentId.slice(-8)}`,
        displayName: "No version",
        permissions: ["create:message@self"],
      },
    });
    await prisma.agentOwner.createMany({
      data: HOUSE_AGENT.ownerIds.map((ownerId) => ({ agentId: noVersionAgentId, ownerId })),
    });

    const app = createApp({ prisma, store, registry: new RunRegistry(), streamFor: () => stubStream() });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.room.deleteMany({ where: { id: roomId } });
    await rm(dir, { recursive: true });
    const where = { in: principalIds };
    await prisma.agentVersion.deleteMany({ where: { agentId: where } });
    await prisma.agentOwner.deleteMany({ where: { agentId: where } });
    await prisma.agent.deleteMany({ where: { id: where } });
    await prisma.principal.deleteMany({ where: { id: where } });
    await prisma.$disconnect();
  });

  it("404s a run for an unknown agent", async () => {
    expect((await post(request("00000000-0000-7000-8000-000000000000"))).status).toBe(404);
  });

  it("400s the earlier request, which sent the history", async () => {
    const earlier = {
      agentId: HOUSE_AGENT.id,
      messages: [{ id: "m1", authorId: author.id, body: "@maple hi", sentAt: "2026-12-11T10:00:00.000Z" }],
    };
    const res = await post(earlier);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid run request" });
  });

  it("400s a request with ids that are not ids", async () => {
    expect((await post({ agentId: HOUSE_AGENT.id, roomId: "main", messageId })).status).toBe(400);
  });

  it("no longer lists agents", async () => {
    expect((await fetch(`${base}/api/agents?householdId=${PLACEHOLDER_HOUSEHOLD.id}`)).status).toBe(404);
  });

  it("500s a run for an agent with no version", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(request(noVersionAgentId))).status).toBe(500);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("400s malformed JSON with a JSON body", async () => {
    const res = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid JSON" });
  });

  it("413s an oversized body with a JSON body", async () => {
    const res = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pad: "x".repeat(300 * 1024) }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "request too large" });
  });

  it("ends at once for a finished run when Last-Event-ID is past the final", async () => {
    const runId = await startRun();
    await (await fetch(`${base}/api/runs/${runId}/events`)).text();
    const res = await fetch(`${base}/api/runs/${runId}/events`, {
      headers: { "Last-Event-ID": "3" },
      signal: AbortSignal.timeout(5000),
    });
    expect(parseSse(await res.text())).toEqual([]);
  });

  it("404s events for an unknown run", async () => {
    expect((await fetch(`${base}/api/runs/nope/events`)).status).toBe(404);
  });

  it("streams text then final for a good run", async () => {
    const runId = await startRun();
    const res = await fetch(`${base}/api/runs/${runId}/events`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("cache-control")).toBe("no-cache, no-transform");
    const events = parseSse(await res.text());
    expect(events.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(events.map((e) => e.event.type)).toEqual(["text", "text", "final"]);
    expect(events[2]?.event).toMatchObject({
      status: "complete",
      text: "Hi there",
      agentVersionId: expect.any(String),
    });
  });

  it("ends the stream with a single bare error final when the stream throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = createApp({
      prisma,
      store,
      registry: new RunRegistry(),
      // eslint-disable-next-line require-yield
      streamFor: async function* () {
        throw new Error("secret provider detail");
      },
    });
    const failServer = await new Promise<Server>((resolve) => {
      const s = failing.listen(0, () => resolve(s));
    });
    try {
      const failBase = `http://127.0.0.1:${(failServer.address() as AddressInfo).port}`;
      const res = await fetch(`${failBase}/api/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request(HOUSE_AGENT.id)),
      });
      const { runId } = (await res.json()) as { runId: string };
      const body = await (await fetch(`${failBase}/api/runs/${runId}/events`)).text();
      const events = parseSse(body);
      expect(events).toHaveLength(1);
      expect(events[0]?.event).toMatchObject({ type: "final", status: "error", text: "" });
      expect(body).not.toContain("secret provider detail");
      expect(log).toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => failServer.close(() => resolve()));
      log.mockRestore();
    }
  });

  it("resumes after Last-Event-ID", async () => {
    const runId = await startRun();
    await (await fetch(`${base}/api/runs/${runId}/events`)).text();
    const res = await fetch(`${base}/api/runs/${runId}/events`, { headers: { "Last-Event-ID": "1" } });
    const events = parseSse(await res.text());
    expect(events.map((e) => e.id)).toEqual([2, 3]);
  });
});
