import { createApiClient } from "@maple/identity";
import { createMessagePosted } from "@maple/schema";
import { expect, it, vi } from "vitest";
import { chatApi } from "./client";

const ROOM = "0190a000-0000-7000-8000-00000000000a";
const event = createMessagePosted(
  { householdId: "0190a000-0000-7000-8000-0000000000ff", roomId: ROOM, principalId: "0190a000-0000-7000-8000-000000000001", at: new Date() },
  { body: "hi", parentId: null, clientId: crypto.randomUUID() },
);

function setup(answer: object) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(answer)));
  const asked = () => {
    const [url, init] = fetch.mock.calls[0]!;
    return { call: `${init!.method} ${String(url)}`, body: init!.body === undefined ? undefined : JSON.parse(String(init!.body)) };
  };
  return { api: chatApi(createApiClient({ baseUrl: "", authHeaders: async () => ({}), fetch })), asked };
}

it("calls the routes the API has", async () => {
  const message = { body: "hi", clientId: crypto.randomUUID(), parentId: null };
  const page = { events: [event], threadStarts: [], from: "2026-12-01T00:00:00.000Z", atStart: false };

  const sync = setup({ rooms: [] });
  await sync.api.sync({ [ROOM]: event.id });
  expect(sync.asked()).toEqual({ call: "POST /v1/chat/sync", body: { after: { [ROOM]: event.id } } });

  const older = setup(page);
  expect(await older.api.older(ROOM, { before: page.from, to: "2026-11-01T00:00:00.000Z" })).toEqual(page);
  expect(older.asked().call).toBe(`GET /v1/chat/rooms/${ROOM}/events?before=2026-12-01T00%3A00%3A00.000Z&to=2026-11-01T00%3A00%3A00.000Z`);

  const post = setup(event);
  expect(await post.api.post(ROOM, message)).toEqual(event);
  expect(post.asked()).toEqual({ call: `POST /v1/chat/rooms/${ROOM}/messages`, body: message });

  const react = setup(event);
  await react.api.react(ROOM, event.id, { emoji: "👍", on: true });
  expect(react.asked()).toEqual({ call: `POST /v1/chat/rooms/${ROOM}/messages/${event.id}/reactions`, body: { emoji: "👍", on: true } });

  const read = setup({ lastReadAt: event.time });
  expect(await read.api.markRead(ROOM, event.id)).toEqual({ lastReadAt: event.time });
  expect(read.asked()).toEqual({ call: `PUT /v1/chat/rooms/${ROOM}/read`, body: { eventId: event.id } });

  const join = setup({});
  await join.api.join(ROOM);
  expect(join.asked()).toEqual({ call: `POST /v1/chat/rooms/${ROOM}/join`, body: undefined });
});
