import { describe, expect, it } from "vitest";
import { timeOfEventId } from "../events/ids.js";
import {
  MAX_BODY_LENGTH,
  MESSAGE_POSTED,
  MessageBodySchema,
  MessagePostedDataSchema,
  REACTION_ADDED,
  REACTION_EMOJI,
  REACTION_REMOVED,
  ReactionDataSchema,
  createMessagePosted,
  createReaction,
} from "./events.js";

const ref = {
  householdId: "0190a000-0000-7000-8000-000000000001",
  roomId: "0190a000-0000-7000-8000-000000000002",
  principalId: "0190a000-0000-7000-8000-000000000003",
  at: new Date("2026-12-12T14:00:00.123Z"),
};
const data = { body: "hi", parentId: null, clientId: "0190a000-0000-7000-8000-000000000004" };

describe("createMessagePosted", () => {
  it("makes the id and the time from the same instant, and the subject is the id", () => {
    const event = createMessagePosted(ref, data);
    expect(timeOfEventId(event.id)).toEqual(ref.at);
    expect(event).toMatchObject({
      type: MESSAGE_POSTED,
      subject: event.id,
      time: "2026-12-12T14:00:00.123Z",
      source: `/households/${ref.householdId}/rooms/${ref.roomId}`,
      householdid: ref.householdId,
      roomid: ref.roomId,
      principalid: ref.principalId,
      data,
    });
  });

  it("refuses a blank body", () => expect(() => createMessagePosted(ref, { ...data, body: "  " })).toThrow());
});

describe("createReaction", () => {
  const messageId = "0190a000-0000-7000-8000-000000000005";

  it.each([
    [true, REACTION_ADDED],
    [false, REACTION_REMOVED],
  ])("on %s is %s, about the message", (on, type) => {
    expect(createReaction(ref, messageId, on, "👍")).toMatchObject({ type, subject: messageId, data: { emoji: "👍" } });
  });

  it("refuses an empty or very long emoji", () => {
    expect(() => createReaction(ref, messageId, true, "")).toThrow();
    expect(() => createReaction(ref, messageId, true, "x".repeat(33))).toThrow();
  });
});

describe("the data schemas", () => {
  it("trims the body and limits it to 16,000 characters", () => {
    expect(MessageBodySchema.parse("  hi \n")).toBe("hi");
    expect(MessageBodySchema.safeParse("x".repeat(MAX_BODY_LENGTH)).success).toBe(true);
    expect(MessageBodySchema.safeParse("x".repeat(MAX_BODY_LENGTH + 1)).success).toBe(false);
    expect(MessageBodySchema.safeParse(`${"x".repeat(MAX_BODY_LENGTH)}   `).success).toBe(true);
    expect(MessageBodySchema.safeParse("").success).toBe(false);
  });

  it.each(["parentId", "clientId", "agentVersionId"])("refuses a %s that is not an id", (field) => {
    expect(MessagePostedDataSchema.safeParse({ ...data, [field]: "x" }).success).toBe(false);
  });

  it("allows only cutOff: true", () => {
    expect(MessagePostedDataSchema.safeParse({ ...data, cutOff: true }).success).toBe(true);
    expect(MessagePostedDataSchema.safeParse({ ...data, cutOff: false }).success).toBe(false);
  });

  it("parses a stored reaction whose emoji the picker no longer offers", () => {
    expect(REACTION_EMOJI).not.toContain("🦄");
    expect(ReactionDataSchema.safeParse({ emoji: "🦄" }).success).toBe(true);
  });
});
