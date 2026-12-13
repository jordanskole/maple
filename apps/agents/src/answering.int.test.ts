import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { olderEvents, postMessage, type Actor, type ChatDeps } from "@maple/chat";
import { localFileStore } from "@maple/datasets";
import { createMember, createPrismaClient, ensureStarterRoles, upsertAgent } from "@maple/prisma";
import {
  HOUSE_AGENT_CONFIG,
  RunEventSchema,
  StartRunResponseSchema,
  foldChatEvents,
  type ChatMessage,
  type FinalRunEvent,
  type Permission,
  type RoomVisibility,
} from "@maple/schema";
import type { AgentStreamEvent } from "@strands-agents/sdk";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import type { LoadedAgent } from "./load.js";
import { RunRegistry } from "./runs.js";
import { scriptedRun } from "./test-model.js";

const textEvent = (text: string) =>
  ({
    type: "modelStreamUpdateEvent",
    event: { type: "modelContentBlockDeltaEvent", delta: { type: "textDelta", text } },
  }) as unknown as AgentStreamEvent;

const resultEvent = (text: string, stopReason = "endTurn") =>
  ({
    type: "agentResultEvent",
    result: { stopReason, lastMessage: { content: [{ type: "textBlock", text }] } },
  }) as unknown as AgentStreamEvent;

async function* stream(...events: AgentStreamEvent[]): AsyncGenerator<AgentStreamEvent> {
  yield* events;
}

const say = (body: string, parentId: string | null = null) => ({ body, parentId, clientId: randomUUID() });

describe.skipIf(!process.env.DATABASE_URL)("answering from the room (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];
  const streamFor = vi.fn<(loaded: LoadedAgent, prompt: string, signal: AbortSignal) => AsyncIterable<AgentStreamEvent>>();
  let registry: RunRegistry;
  let dir: string;
  let deps: ChatDeps;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "agents-test-"));
    deps = { prisma, store: localFileStore(dir) };
    registry = new RunRegistry();
    streamFor.mockReset().mockImplementation(() => stream(textEvent("Hi "), textEvent("there"), resultEvent("Hi there")));
    const app = createApp({ ...deps, registry, streamFor });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true });
  });
  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.room.deleteMany({ where }); // its members go with it
    await prisma.agentOwner.deleteMany({ where: { agent: where } });
    await prisma.agentVersion.deleteMany({ where: { agent: where } });
    await prisma.agent.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  async function home() {
    const { id: householdId } = await prisma.household.create({ data: { name: `Test household ${randomUUID()}` } });
    householdIds.push(householdId);
    await ensureStarterRoles(prisma, householdId);
    const role = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId, name: "parent" } } });
    const person = async (displayName: string): Promise<Actor> => {
      const { id } = await createMember(prisma, { householdId, displayName, roleIds: [role.id] });
      return { id, kind: "member", householdId };
    };
    const agent = async (handle: string, owner: Actor, permissions: Permission[] = ["create:message@self"]): Promise<Actor> => {
      const id = randomUUID();
      const definition = { id, householdId, handle, displayName: `Agent ${handle}`, permissions, ownerIds: [owner.id] };
      await upsertAgent(prisma, definition, HOUSE_AGENT_CONFIG);
      return { id, kind: "agent", householdId };
    };
    const room = async (visibility: RoomVisibility, members: Actor[]): Promise<string> => {
      const data = { householdId, name: "Room", visibility, members: { create: members.map((m) => ({ principalId: m.id })) } };
      return (await prisma.room.create({ data })).id;
    };
    return { person, agent, room };
  }

  /** One person alone with one agent, who answers without being mentioned. */
  async function pair() {
    const { person, agent, room } = await home();
    const a = await person("Parent A");
    const helper = await agent("helper", a);
    return { a, helper, roomId: await room("private", [a, helper]) };
  }

  const ask = (agentId: string, roomId: string, messageId: string) =>
    fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ agentId, roomId, messageId }),
    });

  async function start(agentId: string, roomId: string, messageId: string): Promise<string> {
    const res = await ask(agentId, roomId, messageId);
    expect(res.status).toBe(201);
    return StartRunResponseSchema.parse(await res.json()).runId;
  }

  /** The run's final event, as a browser gets it. */
  async function finalOf(runId: string): Promise<FinalRunEvent> {
    const body = await (await fetch(`${base}/api/runs/${runId}/events`)).text();
    const events = [...body.matchAll(/^data: (.*)$/gm)].map(([, data]) => RunEventSchema.parse(JSON.parse(data ?? "")));
    const final = events.at(-1);
    if (final?.type !== "final") throw new Error("no final event");
    return final;
  }

  async function messagesIn(reader: Actor, roomId: string): Promise<ChatMessage[]> {
    return foldChatEvents((await olderEvents(deps, reader, roomId, { before: new Date(Date.now() + 1_000) })).events);
  }

  async function expectRefused(res: Response, status: number, error: string): Promise<void> {
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
    expect(streamFor).not.toHaveBeenCalled();
  }

  async function expectRefused429(res: Response): Promise<void> {
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_runs" });
  }

  it("saves the answer as the agent, in the room, and names it in the final event", async () => {
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const final = await finalOf(await start(helper.id, roomId, question.id));

    const messages = await messagesIn(a, roomId);
    expect(messages).toHaveLength(2);
    const { id: versionId } = await prisma.agentVersion.findFirstOrThrow({ where: { agentId: helper.id } });
    expect(messages[1]).toMatchObject({ authorId: helper.id, roomId, parentId: null, body: "Hi there", agentVersionId: versionId });
    expect(messages[1]).not.toHaveProperty("cutOff");
    expect(final).toEqual({ v: 1, type: "final", status: "complete", text: "Hi there", agentVersionId: versionId, messageId: messages[1]?.id });
  });

  it("gives the agent the room's own history, and nothing from another room", async () => {
    const { person, agent, room } = await home();
    const [a, b] = [await person("Parent A"), await person("Parent B")];
    const helper = await agent("helper", a);
    const roomId = await room("public", [a, b, helper]);
    await postMessage(deps, a, await room("private", [a, helper]), say("Elsewhere"));
    await postMessage(deps, b, roomId, say("Dinner is at six"));
    const question = await postMessage(deps, a, roomId, say("@helper when is dinner?"));
    await postMessage(deps, b, roomId, say("Said later"));

    await finalOf(await start(helper.id, roomId, question.id));
    const prompt = streamFor.mock.calls[0]?.[1] ?? "";
    expect(JSON.parse(prompt.split("\n")[1] ?? "")).toEqual([
      { from: "Parent B", kind: "member", text: "Dinner is at six" },
      { from: "Parent A", kind: "member", text: "@helper when is dinner?" },
    ]);
    expect(prompt).toContain("Reply as Agent helper to the last message in the history.");
  });

  it("answers in the thread it was asked in", async () => {
    const { a, helper, roomId } = await pair();
    const first = await postMessage(deps, a, roomId, say("A thread"));
    const reply = await postMessage(deps, a, roomId, say("And you?", first.id));
    const { messageId } = await finalOf(await start(helper.id, roomId, reply.id));
    expect((await messagesIn(a, roomId)).find((m) => m.id === messageId)).toMatchObject({ authorId: helper.id, parentId: first.id });
  });

  it("saves the answer when nobody ever listens", async () => {
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const run = registry.get(await start(helper.id, roomId, question.id));
    await vi.waitFor(() => expect(run?.finished).toBe(true));
    expect((await messagesIn(a, roomId)).map((m) => m.body)).toEqual(["Hello", "Hi there"]);
  });

  it("saves a cut-off answer from what was streamed, marked cut off", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    streamFor.mockImplementation((_loaded, _prompt, signal) => scriptedRun(["It is ", "at"], "maxTokens")(signal));
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const final = await finalOf(await start(helper.id, roomId, question.id));
    expect(final.status).toBe("incomplete");
    expect((await messagesIn(a, roomId)).at(-1)).toMatchObject({ id: final.messageId, body: "It is at", cutOff: true });
  });

  it("saves an answer under its run's id, complete or cut off", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    for (const stopReason of ["endTurn", "maxTokens"]) {
      streamFor.mockImplementation((_loaded, _prompt, signal) => scriptedRun(["Hi ", "there"], stopReason)(signal));
      const runId = await start(helper.id, roomId, question.id);
      const { messageId } = await finalOf(runId);
      const saved = (await messagesIn(a, roomId)).find((m) => m.id === messageId);
      expect(saved, stopReason).toMatchObject({ clientId: runId, body: "Hi there" });
      expect(saved?.cutOff, stopReason).toBe(stopReason === "maxTokens" ? true : undefined);
    }
  });

  it("saves two runs about the same message under two ids", async () => {
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const runIds = await Promise.all([1, 2].map(() => start(helper.id, roomId, question.id)));
    await Promise.all(runIds.map(finalOf));
    const answers = (await messagesIn(a, roomId)).filter((m) => m.authorId === helper.id);
    expect(new Set(runIds).size).toBe(2);
    expect(answers.map((m) => m.clientId).sort()).toEqual([...runIds].sort());
  });

  it("saves nothing for a blocked, cancelled or failed run", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const runs = {
      blocked: () => stream(textEvent("Some"), resultEvent("Some", "guardrailIntervened")),
      cancelled: () => stream(textEvent("Some"), resultEvent("Some", "cancelled")),
      error: async function* () {
        yield textEvent("Some");
        throw new Error("no model");
      },
    };
    for (const [status, produce] of Object.entries(runs)) {
      streamFor.mockImplementation(produce);
      const final = await finalOf(await start(helper.id, roomId, question.id));
      expect(final.status).toBe(status);
      expect(final).not.toHaveProperty("messageId");
    }
    expect(log).toHaveBeenCalledOnce();
    expect(await messagesIn(a, roomId)).toHaveLength(1);
  });

  it("sends an error final, and saves nothing, when the agent leaves the room before it finishes", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { a, helper, roomId } = await pair();
    streamFor.mockImplementation(async function* () {
      yield textEvent("Private answer");
      await prisma.roomMember.delete({ where: { roomId_principalId: { roomId, principalId: helper.id } } });
      yield resultEvent("Private answer");
    });
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const runId = await start(helper.id, roomId, question.id);
    expect(await finalOf(runId)).toMatchObject({ status: "error", text: "" });
    expect(await messagesIn(a, roomId)).toHaveLength(1);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]?.[0])).toContain(runId);
    expect(log.mock.calls.flat().map(String).join()).not.toContain("Private answer");
  });

  it("404s for an agent that isn't in the room; 409s for a message it shouldn't answer", async () => {
    const { person, agent, room } = await home();
    const [a, b] = [await person("Parent A"), await person("Parent B")];
    const [helper, outsider] = [await agent("helper", a), await agent("outsider", a)];
    const roomId = await room("public", [a, b, helper]);
    const mention = await postMessage(deps, a, roomId, say("@helper @outsider hello"));
    const chatter = await postMessage(deps, a, roomId, say("Just us"));
    const byAgent = await postMessage(deps, helper, roomId, say("@helper talking to myself"));
    const elsewhere = await postMessage(deps, a, await room("private", [a, helper]), say("Hello"));

    const missing = "message not found";
    await expectRefused(await ask(outsider.id, roomId, mention.id), 404, missing);
    await expectRefused(await ask(helper.id, roomId, elsewhere.id), 404, missing);
    await expectRefused(await ask(helper.id, randomUUID(), mention.id), 404, missing);
    const silent = "agent does not answer this message";
    await expectRefused(await ask(helper.id, roomId, chatter.id), 409, silent);
    await expectRefused(await ask(helper.id, roomId, byAgent.id), 409, silent);
  });

  it("429s without calling the model while full, and accepts again once a run finishes", async () => {
    // eslint-disable-next-line require-yield
    streamFor.mockImplementation((_loaded, _prompt, signal) => (async function* () {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    })());
    const { a, helper, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    const runs = await Promise.all([1, 2, 3, 4].map(() => start(helper.id, roomId, question.id)));
    expect(registry.full).toBe(true);
    expect(streamFor).toHaveBeenCalledTimes(4);

    await expectRefused429(await ask(helper.id, roomId, question.id));
    expect(streamFor).toHaveBeenCalledTimes(4);

    const first = registry.get(runs[0] ?? "");
    first?.cancel();
    await vi.waitFor(() => expect(first?.finished).toBe(true));
    await start(helper.id, roomId, question.id);
    expect(streamFor).toHaveBeenCalledTimes(5);
    for (const id of runs) registry.get(id)?.cancel();
  });

  it("404s a run for an unknown agent", async () => {
    const { a, roomId } = await pair();
    const question = await postMessage(deps, a, roomId, say("Hello"));
    await expectRefused(await ask(randomUUID(), roomId, question.id), 404, "agent not found");
  });

  it("404s for an agent of another household", async () => {
    const { a, roomId } = await pair();
    const other = await pair();
    const question = await postMessage(deps, a, roomId, say("@helper hello"));
    await expectRefused(await ask(other.helper.id, roomId, question.id), 404, "message not found");
  });

  it("403s an agent that may not post, only once it is known to be the one asked", async () => {
    const { person, agent, room } = await home();
    const [a, b] = [await person("Parent A"), await person("Parent B")];
    const mute = await agent("mute", a, []);
    const roomId = await room("public", [a, b, mute]);
    const asked = await postMessage(deps, a, roomId, say("@mute hello"));
    const chatter = await postMessage(deps, a, roomId, say("Just us"));
    await expectRefused(await ask(mute.id, roomId, randomUUID()), 404, "message not found");
    await expectRefused(await ask(mute.id, roomId, chatter.id), 409, "agent does not answer this message");
    await expectRefused(await ask(mute.id, roomId, asked.id), 403, "agent may not post messages");
  });
});
