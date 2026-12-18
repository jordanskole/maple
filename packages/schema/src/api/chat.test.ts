import { describe, expect, it } from "vitest";
import { createMessagePosted } from "../chat/events.js";
import {
  ChatPageSchema,
  MarkReadRequestSchema,
  MarkReadResponseSchema,
  PostMessageRequestSchema,
  ReactRequestSchema,
  SyncRequestSchema,
  SyncResponseSchema,
} from "./chat.js";

const id = (n: number) => `0190a000-0000-7000-8000-00000000000${n}`;
const event = createMessagePosted(
  { householdId: id(1), roomId: id(2), principalId: id(3), at: new Date("2026-12-12T14:00:00.000Z") },
  { body: "hi", parentId: null, clientId: id(4) },
);
const room = { id: id(2), name: "Family", visibility: "public", createdAt: "2026-12-12T10:00:00.000Z", members: [] };

describe("the sync shapes", () => {
  it("takes the last event id held for each room", () => {
    expect(SyncRequestSchema.safeParse({ after: { [id(2)]: event.id } }).success).toBe(true);
    expect(SyncRequestSchema.safeParse({ after: {} }).success).toBe(true);
    expect(SyncRequestSchema.safeParse({ after: { [id(2)]: "nope" } }).success).toBe(false);
    expect(SyncRequestSchema.safeParse({ after: { room: event.id } }).success).toBe(false);
  });

  it("answers a new room with a page and a known room with events", () => {
    const page = { events: [event], threadStarts: [], from: "2026-12-12T00:00:00.000Z", atStart: true };
    expect(ChatPageSchema.parse(page)).toEqual(page);
    const response = {
      rooms: [
        { ...room, page, events: [], threadStarts: [], more: false },
        { ...room, id: id(5), page: null, events: [event], threadStarts: [], more: true },
      ],
    };
    expect(SyncResponseSchema.parse(response)).toEqual(response);
    expect(SyncResponseSchema.safeParse({ rooms: [{ ...room, events: [], threadStarts: [], more: false }] }).success).toBe(false);
  });
});

describe("the write requests", () => {
  it("trims a posted body and needs a client id and a parent or null", () => {
    expect(PostMessageRequestSchema.parse({ body: " hi ", clientId: id(4), parentId: null })).toEqual({ body: "hi", clientId: id(4), parentId: null });
    expect(PostMessageRequestSchema.safeParse({ body: "  ", clientId: id(4), parentId: null }).success).toBe(false);
    expect(PostMessageRequestSchema.safeParse({ body: "x".repeat(16_001), clientId: id(4), parentId: null }).success).toBe(false);
    expect(PostMessageRequestSchema.safeParse({ body: "hi", parentId: null }).success).toBe(false);
    expect(PostMessageRequestSchema.safeParse({ body: "hi", clientId: id(4) }).success).toBe(false);
  });

  it("does not let a person send a card", () => {
    const card = { v: 1, blocks: [{ type: "divider" }] };
    const parsed = PostMessageRequestSchema.parse({ body: "hi", clientId: id(4), parentId: null, card });
    expect(parsed).not.toHaveProperty("card");
  });

  it("accepts only the picker's emoji", () => {
    expect(ReactRequestSchema.safeParse({ emoji: "🎉", on: true }).success).toBe(true);
    expect(ReactRequestSchema.safeParse({ emoji: "🦄", on: true }).success).toBe(false);
    expect(ReactRequestSchema.safeParse({ emoji: "🎉" }).success).toBe(false);
  });

  it("marks read by event id", () => {
    expect(MarkReadRequestSchema.safeParse({ eventId: event.id }).success).toBe(true);
    expect(MarkReadRequestSchema.safeParse({ eventId: "x" }).success).toBe(false);
    expect(MarkReadResponseSchema.safeParse({ lastReadAt: event.time }).success).toBe(true);
  });

  it("refuses ids that are not UUID v7, which timeOfEventId could not read", () => {
    const v4 = crypto.randomUUID();
    expect(SyncRequestSchema.safeParse({ after: { [id(2)]: v4 } }).success).toBe(false);
    expect(MarkReadRequestSchema.safeParse({ eventId: v4 }).success).toBe(false);
    expect(PostMessageRequestSchema.safeParse({ body: "hi", clientId: id(4), parentId: v4 }).success).toBe(false);
    expect(PostMessageRequestSchema.safeParse({ body: "hi", clientId: id(4), parentId: event.id }).success).toBe(true);
  });
});
