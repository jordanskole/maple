// @vitest-environment jsdom
import { createMessagePosted, type CloudEvent, type PostMessageRequest, type RunEvent } from "@maple/schema";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatApi } from "../api/client";
import { createChatStore } from "../store/chatStore";
import type { EventTable } from "../store/eventTable";
import { at, FAMILY, fakeStore, family, HOUSEHOLD, MAPLE, maple, member, PARENT_A, PARENT_B, renderChat, says } from "../ui/testChat";
import { createAnswers } from "./useAnswers";

/** The runner's stream, by run id. */
const streams = new Map<string, FakeEventSource>();
class FakeEventSource {
  static CLOSED = 2;
  readyState = 1;
  onmessage: ((message: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    streams.set(/runs\/(.+)\/events/.exec(url)![1]!, this);
  }
  close() {
    this.readyState = 2;
  }
  send(event: object) {
    act(() => this.onmessage?.({ data: JSON.stringify({ v: 1, ...event } as RunEvent) }));
  }
  lose() {
    this.readyState = 2;
    act(() => this.onerror?.());
  }
}

let asked: { agentId: string; roomId: string; messageId: string }[];
let start: (signal?: AbortSignal | null) => Response | Promise<Response>;
beforeEach(() => {
  asked = [];
  streams.clear();
  start = () => Response.json({ runId: `run${asked.length}` }, { status: 201 });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return start(init.signal);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Store = ReturnType<typeof fakeStore>;
type Message = ReturnType<typeof says>;
const ROOM = `/chat/${FAMILY}`;
const two = () => ({ members: [member(PARENT_A, "Parent A"), maple()] });

/** My message leaves: the store shows it as sending, then as stored. */
async function post(store: Store, message: Message) {
  const { clientId, roomId, parentId, body } = message;
  const room = store.getState().rooms[0]!;
  store.set({ sending: [...store.getState().sending, { clientId, roomId, parentId, body, failed: false }] });
  store.set({ rooms: [{ ...room, messages: [...room.messages, message] }], sending: store.getState().sending.filter((s) => s.clientId !== clientId) });
  await act(async () => {});
}
const arrives = (store: Store, message: Message) =>
  store.set({ rooms: store.getState().rooms.map((room) => ({ ...room, messages: [...room.messages, message] })) });
async function open(store: Store, path = ROOM) {
  renderChat(path, store);
  return within(await screen.findByRole("region", { name: "Messages in Family" }));
}

describe("who is asked", () => {
  it("asks the only agent in a room of two without a mention; asks nobody in Family without one", async () => {
    const store = fakeStore({ rooms: [family([], two())] });
    await open(store);
    const message = says(1, PARENT_A, "what's for dinner?");
    await post(store, message);
    expect(asked).toEqual([{ agentId: MAPLE, roomId: FAMILY, messageId: message.id }]);
    cleanup();

    const inFamily = fakeStore({ rooms: [family([])] });
    await open(inFamily);
    await post(inFamily, says(1, PARENT_A, "what's for dinner?"));
    expect(asked).toHaveLength(1);
    await post(inFamily, says(2, PARENT_A, "@maple what's for dinner?"));
    expect(asked).toHaveLength(2);
  });

  it("about messages typed quickly in that order, though the first takes longest", async () => {
    const members = two().members;
    const stored: CloudEvent[] = [];
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    // The real store over a server that dates each message as it arrives.
    const api = {
      sync: async () => ({
        rooms: [{ ...family([], { members }), page: { events: [...stored], threadStarts: [], from: at(-2000).toISOString(), atStart: true }, events: [], threadStarts: [], more: false }],
      }),
      post: async (roomId: string, data: PostMessageRequest) => {
        if (data.body === "one") await slow;
        const event = createMessagePosted({ householdId: HOUSEHOLD, roomId, principalId: PARENT_A, at: at(stored.length) }, data);
        stored.push(event);
        return event;
      },
    } as Partial<ChatApi> as ChatApi;
    const rows = new Map<string, CloudEvent>();
    const table: EventTable = {
      merge: async (events) => events.forEach((event) => rows.set(event.id, event)),
      ofRoom: async () => [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
      keepRooms: async () => {},
    };
    const store = createChatStore({ memberId: PARENT_A, api, openTable: async () => table, cache: { read: async () => null, write: async () => {} } });
    const runs = createAnswers(store, PARENT_A);
    runs.start();
    await store.start();
    const sent = ["one", "two", "three"].map((body) => store.post(FAMILY, body, null));
    await new Promise((resolve) => setTimeout(resolve));
    expect(asked).toEqual([]);
    release();
    const ids = (await Promise.all(sent)).map((message) => message?.id);
    expect(store.getState().rooms[0]!.messages.map(({ body }) => body)).toEqual(["one", "two", "three"]);
    expect(asked.map(({ messageId }) => messageId)).toEqual(ids);
    runs.stop();
    store.stop();
  });

  it("only for what this browser posted, and once", async () => {
    const store = fakeStore({ rooms: [family([], two())] });
    await open(store);
    arrives(store, says(1, PARENT_A, "from my phone"));
    expect(asked).toEqual([]);
    const message = says(2, PARENT_A, "from here");
    await post(store, message);
    const { clientId, roomId, parentId, body } = message;
    store.set({ sending: [{ clientId, roomId, parentId, body, failed: true }] });
    store.set({ sending: [] });
    expect(asked).toHaveLength(1);
  });

  it("after a message that failed is stored in the end, by a retry or because it had been all along", async () => {
    const store = fakeStore({ rooms: [family([], two())] });
    await open(store);
    const message = says(1, PARENT_A, "hi");
    const { clientId, roomId, parentId, body } = message;
    store.set({ sending: [{ clientId, roomId, parentId, body, failed: true }] });
    expect(asked).toEqual([]);
    store.set({ rooms: [family([message], two())], sending: [] });
    expect(asked).toHaveLength(1);
  });

  it("nobody for a message that was discarded", async () => {
    const store = fakeStore({ rooms: [family([], two())] });
    await open(store);
    store.set({ sending: [{ clientId: "c", roomId: FAMILY, parentId: null, body: "hi", failed: true }] });
    store.set({ sending: [] });
    expect(asked).toEqual([]);
  });
});

describe("an answer", () => {
  async function answering(question = says(1, PARENT_A, "@maple dinner?"), earlier: Message[] = [], path = ROOM) {
    const store = fakeStore({ rooms: [family(earlier)] });
    const room = await open(store, path);
    await post(store, question);
    await waitFor(() => expect(streams.size).toBe(1));
    return { store, room, run: streams.get("run1")! };
  }

  it("a streamed answer and its saved message never show together", async () => {
    const { store, room, run } = await answering();
    run.send({ type: "text", text: "How about " });
    expect(room.getByText("How about")).toBeTruthy();
    run.send({ type: "text", text: "tacos?" });
    const saved = says(2, MAPLE, "How about tacos?", { clientId: "run1" });
    run.send({ type: "final", status: "complete", text: "How about tacos?", messageId: saved.id });
    // It stays until the saved one is here.
    expect(room.getAllByText("How about tacos?")).toHaveLength(1);
    expect(room.queryByText("Maple is answering")).toBeNull();
    arrives(store, saved);
    expect(room.getAllByText("How about tacos?")).toHaveLength(1);
  });

  it("nor when the saved message arrives before the stream ends", async () => {
    const { store, room, run } = await answering();
    run.send({ type: "text", text: "How about" });
    const saved = says(2, MAPLE, "How about tacos?", { clientId: "run1" });
    arrives(store, saved);
    expect(room.getAllByText(/How about/)).toHaveLength(1);
    run.send({ type: "text", text: " tacos?" });
    run.send({ type: "final", status: "complete", text: "How about tacos?", messageId: saved.id });
    expect(room.getAllByText(/How about/)).toHaveLength(1);
  });

  it("isn't taken for the agent's answer to someone else, even with the same first words", async () => {
    const { store, room, run } = await answering();
    run.send({ type: "text", text: "Tacos" });
    arrives(store, says(2, MAPLE, "Tacos are on Tuesday."));
    expect(room.getByText("Maple is answering")).toBeTruthy();
    expect(room.getByText("Tacos")).toBeTruthy();
    expect(room.getByText("Tacos are on Tuesday.")).toBeTruthy();
  });

  it("that was saved goes even if the run then says that it failed, or was too long to be saved whole", async () => {
    const { store, room, run } = await answering();
    run.send({ type: "text", text: "Tacos, and a great deal more" });
    run.send({ type: "final", status: "error", text: "" });
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
    arrives(store, says(2, MAPLE, "Tacos", { clientId: "run1", cutOff: true }));
    expect(room.queryByText("Maple couldn't answer.")).toBeNull();
    expect(room.getAllByText(/Tacos/)).toHaveLength(1);
  });

  it.each([
    ["the first is saved first", ["run1", "run2"]],
    ["the second is saved first", ["run2", "run1"]],
  ])("of two that lose their streams, each goes when its own arrives: %s", async (_, order) => {
    const { store, room, run } = await answering();
    await post(store, says(2, PARENT_A, "@maple and lunch?"));
    await waitFor(() => expect(streams.size).toBe(2));
    // One had begun, the other had said nothing yet.
    streams.get("run2")!.send({ type: "text", text: "Soup" });
    run.lose();
    streams.get("run2")!.lose();
    expect(room.getAllByText("Maple couldn't answer.")).toHaveLength(2);
    const bodies: Record<string, string> = { run1: "Tacos", run2: "Soup and bread" };
    order.forEach((clientId, i) => {
      arrives(store, says(3 + i, MAPLE, bodies[clientId]!, { clientId }));
      expect(room.getAllByText(bodies[clientId]!)).toHaveLength(1);
      expect(room.queryAllByText("Maple couldn't answer.")).toHaveLength(1 - i);
    });
    expect(room.queryByText("Soup")).toBeNull();
  });

  it("that was refused stays refused when the agent answers somebody else", async () => {
    start = () => Response.json({ error: "too_many_runs" }, { status: 429 });
    const store = fakeStore({ rooms: [family([])] });
    const room = await open(store);
    await post(store, says(1, PARENT_A, "@maple dinner?"));
    await room.findByText("Maple couldn't answer.");
    arrives(store, says(2, MAPLE, "It's sunny."));
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
  });

  it.each([
    ["the request was lost", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the server broke", () => Response.json({}, { status: 502 })],
  ])("that may have begun, though %s, goes with the agent's next message there", async (_, reply) => {
    start = reply;
    const store = fakeStore({ rooms: [family([])] });
    const room = await open(store);
    await post(store, says(1, PARENT_A, "@maple dinner?"));
    await room.findByText("Maple couldn't answer.");
    arrives(store, says(2, MAPLE, "Tacos"));
    expect(room.queryByText("Maple couldn't answer.")).toBeNull();
  });

  it("that the runner never takes up is given up, and goes with the agent's next message there", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    start = (signal) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
    const store = fakeStore({ rooms: [family([])] });
    const room = await open(store);
    await post(store, says(1, PARENT_A, "@maple dinner?"));
    expect(room.getByText("Maple is answering")).toBeTruthy();
    expect(timeout).toHaveBeenCalledWith(35_000);
    await act(async () => limit.abort());
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
    arrives(store, says(2, MAPLE, "Tacos"));
    expect(room.queryByText("Maple couldn't answer.")).toBeNull();
    timeout.mockRestore();
  });

  it("two that may have begun go one at a time, the older first", async () => {
    const ended: (() => void)[] = [];
    start = () => new Promise((resolve) => ended.push(() => resolve(Response.json({}, { status: 502 }))));
    const store = fakeStore({ rooms: [family([])] });
    const room = await open(store);
    const lunch = says(3, PARENT_A, "@maple and lunch?");
    await post(store, says(1, PARENT_A, "@maple dinner?"));
    await post(store, lunch);
    await act(async () => ended.forEach((end) => end()));
    expect(room.getAllByText("Maple couldn't answer.")).toHaveLength(2);
    arrives(store, says(4, MAPLE, "Tacos"));
    expect(room.getAllByText("Maple couldn't answer.")).toHaveLength(1);
    // The same message doesn't clear the other one later.
    store.set({ rooms: [...store.getState().rooms] });
    expect(room.getAllByText("Maple couldn't answer.")).toHaveLength(1);
    arrives(store, says(5, MAPLE, "Soup"));
    expect(room.queryByText("Maple couldn't answer.")).toBeNull();
  });

  it("that may have begun isn't taken to be another question's answer", async () => {
    const { store, room } = await answering();
    start = () => Response.json({}, { status: 502 });
    await post(store, says(2, PARENT_A, "@maple and lunch?"));
    await room.findByText("Maple couldn't answer.");
    arrives(store, says(3, MAPLE, "Tacos", { clientId: "run1" }));
    expect(room.queryByText("Maple is answering")).toBeNull();
    store.set({ rooms: [...store.getState().rooms] });
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
  });

  it("to a reply is in the thread, not the room", async () => {
    const first = says(0, PARENT_B, "Dinner?");
    const { room, run } = await answering(says(1, PARENT_A, "@maple?", { parentId: first.id }), [first], `${ROOM}?thread=${first.id}`);
    run.send({ type: "text", text: "Tacos" });
    expect(room.queryByText("Tacos")).toBeNull();
    expect(within(screen.getByRole("complementary")).getByText("Tacos")).toBeTruthy();
  });

  it("says the agent couldn't answer when the runner can't be reached", async () => {
    start = () => Promise.reject(new TypeError("Failed to fetch"));
    const store = fakeStore({ rooms: [family([])] });
    const room = await open(store);
    await post(store, says(1, PARENT_A, "@maple dinner?"));
    expect(await room.findByText("Maple couldn't answer.")).toBeTruthy();
    expect(room.getByText("@maple dinner?")).toBeTruthy();
    // Only until the next message here.
    start = () => Response.json({ error: "too_many_runs" }, { status: 429 });
    await post(store, says(2, PARENT_A, "never mind"));
    expect(room.queryByText("Maple couldn't answer.")).toBeNull();
    await post(store, says(3, PARENT_A, "@maple?"));
    expect(await room.findByText("Maple couldn't answer.")).toBeTruthy();
  });

  it("says so too when the run ends with nothing saved", async () => {
    const { room, run } = await answering();
    run.send({ type: "text", text: "Hmm" });
    run.send({ type: "final", status: "error", text: "" });
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
    expect(room.queryByText("Maple is answering")).toBeNull();
  });

  it("that was saved before the connection was lost doesn't say that it failed", async () => {
    const { store, room, run } = await answering();
    run.send({ type: "text", text: "Tac" });
    run.lose();
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
    arrives(store, says(2, MAPLE, "Tacos?", { clientId: "run1" }));
    expect(room.queryByText("Maple couldn't answer.")).toBeNull();
    expect(room.getAllByText(/Tac/)).toHaveLength(1);
  });

  it("of two to the same agent, each goes when its own arrives", async () => {
    const { store, room, run } = await answering();
    await post(store, says(2, PARENT_A, "@maple and lunch?"));
    await waitFor(() => expect(streams.size).toBe(2));
    const dinner = says(3, MAPLE, "Tacos", { clientId: "run1" });
    run.send({ type: "final", status: "complete", text: "Tacos", messageId: dinner.id });
    arrives(store, dinner);
    expect(room.getAllByText("Tacos")).toHaveLength(1);
    expect(room.getByText("Maple is answering")).toBeTruthy();
    streams.get("run2")!.lose();
    expect(room.getByText("Maple couldn't answer.")).toBeTruthy();
  });

  it("its stream is closed when the member leaves", async () => {
    const { run } = await answering();
    cleanup();
    expect(run.readyState).toBe(FakeEventSource.CLOSED);
  });
});
