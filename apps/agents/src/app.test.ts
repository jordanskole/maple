import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { localFileStore } from "@maple/datasets";
import { createPrismaClient, ensureStarterRoles, upsertAgent, upsertMember, type PrismaClient } from "@maple/prisma";
import {
  HOUSE_AGENT,
  HOUSE_AGENT_CONFIG,
  PLACEHOLDER_HOUSEHOLD,
  PLACEHOLDER_MEMBERS,
  type Message,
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

/** The earlier request shape never touches the store, so this folder is never made. */
const unusedStore = localFileStore("/nonexistent/chat-store");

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

/** Just enough of Prisma for `POST /api/runs` to load the house agent, without a database. */
const fakePrisma = {
  agent: {
    findUnique: async () => ({
      ...HOUSE_AGENT,
      owners: HOUSE_AGENT.ownerIds.map((ownerId) => ({ ownerId })),
      versions: [{ id: "01a252f3-3410-7c1e-9a2b-6d3f4e5a6b7d", version: 1, config: HOUSE_AGENT_CONFIG }],
    }),
    findMany: async () => [],
  },
  member: { findMany: async () => [] },
} as unknown as PrismaClient;

/** A stream that runs until it is cancelled. */
function hang(signal: AbortSignal): AsyncGenerator<AgentStreamEvent> {
  // eslint-disable-next-line require-yield
  return (async function* () {
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  })();
}

describe("agents HTTP app: open run cap", () => {
  let server: Server;
  let base: string;
  const registry = new RunRegistry({ maxOpenRuns: 1 });
  const streamFor = vi.fn((_loaded: unknown, _prompt: string, signal: AbortSignal) => hang(signal));

  const post = () =>
    fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        agentId: HOUSE_AGENT.id,
        messages: [{ id: "m1", authorId: PLACEHOLDER_MEMBERS[0]?.id, body: "@maple hi", sentAt: "2026-12-11T10:00:00.000Z" }],
      }),
    });

  beforeAll(async () => {
    const app = createApp({ prisma: fakePrisma, store: unusedStore, registry, streamFor });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("429s without calling the model while full, and accepts again once a run finishes", async () => {
    const first = await post();
    expect(first.status).toBe(201);
    const { runId } = (await first.json()) as { runId: string };
    expect(streamFor).toHaveBeenCalledTimes(1);

    const refused = await post();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "too_many_runs" });
    expect(streamFor).toHaveBeenCalledTimes(1);

    const run = registry.get(runId);
    if (!run) throw new Error("run not registered");
    run.cancel();
    await vi.waitFor(() => expect(run.finished).toBe(true));

    const again = await post();
    expect(again.status).toBe(201);
    expect(streamFor).toHaveBeenCalledTimes(2);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("agents HTTP app (local Postgres)", () => {
  const prisma = createPrismaClient();
  const principalIds: string[] = [];
  const author = PLACEHOLDER_MEMBERS[0];
  if (!author) throw new Error("no placeholder members");
  let server: Server;
  let base: string;
  let noPermissionAgentId = "";
  let noVersionAgentId = "";

  const message: Message = {
    id: "m1",
    authorId: author.id,
    body: "@maple hello",
    sentAt: "2026-12-11T10:00:00.000Z",
  };

  const post = (body: unknown) =>
    fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const request = (agentId: string): StartRunRequest => ({ agentId, messages: [message] });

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

    noPermissionAgentId = await freshId();
    await upsertAgent(
      prisma,
      { ...HOUSE_AGENT, id: noPermissionAgentId, handle: `noperm-${noPermissionAgentId.slice(-8)}`, permissions: [] },
      HOUSE_AGENT_CONFIG,
    );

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

    const app = createApp({ prisma, store: unusedStore, registry: new RunRegistry(), streamFor: () => stubStream() });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const where = { in: principalIds };
    await prisma.agentVersion.deleteMany({ where: { agentId: where } });
    await prisma.agentOwner.deleteMany({ where: { agentId: where } });
    await prisma.agent.deleteMany({ where: { id: where } });
    await prisma.principal.deleteMany({ where: { id: where } });
    await prisma.$disconnect();
  });

  it("lists agents and requires householdId", async () => {
    expect((await fetch(`${base}/api/agents`)).status).toBe(400);
    const bad = await fetch(`${base}/api/agents?householdId=abc`);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: expect.any(String) });
    const res = await fetch(`${base}/api/agents?householdId=${PLACEHOLDER_HOUSEHOLD.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toContainEqual({ id: HOUSE_AGENT.id, handle: "maple", displayName: "Maple" });
  });

  it("404s a run for an unknown agent", async () => {
    expect((await post(request("00000000-0000-7000-8000-000000000000"))).status).toBe(404);
  });

  it("400s a run with no messages", async () => {
    expect((await post({ agentId: HOUSE_AGENT.id, messages: [] })).status).toBe(400);
  });

  it("403s a run for an agent that may not post messages", async () => {
    expect((await post(request(noPermissionAgentId))).status).toBe(403);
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
      store: unusedStore,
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
