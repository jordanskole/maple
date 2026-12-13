import { describe, expect, it } from "vitest";
import { RunEventSchema, StartRunRequestSchema } from "./runEvents.js";

const id = "0190a000-0000-7000-8000-000000000001";
const message = { id: "m1", authorId: id, body: "hi", sentAt: "2026-12-11T10:00:00.000Z" };

describe("RunEventSchema", () => {
  it.each([
    { v: 1, type: "text", text: "hi" },
    { v: 1, type: "tool", callId: 1, name: "search", status: "started" },
    { v: 1, type: "redact", text: "[removed]" },
    { v: 1, type: "final", status: "complete", text: "done", agentVersionId: id },
    { v: 1, type: "final", status: "cancelled", text: "" },
    { v: 1, type: "final", status: "complete", text: "done", agentVersionId: id, messageId: id },
  ])("parses %j", (event) => {
    expect(RunEventSchema.parse(event)).toEqual(event);
  });

  it("rejects v 2", () => {
    expect(RunEventSchema.safeParse({ v: 2, type: "text", text: "hi" }).success).toBe(false);
  });

  it("rejects a messageId that is not an id", () => {
    expect(RunEventSchema.safeParse({ v: 1, type: "final", status: "complete", text: "done", messageId: "m1" }).success).toBe(false);
  });

  it("rejects an unknown final status", () => {
    expect(RunEventSchema.safeParse({ v: 1, type: "final", status: "weird", text: "" }).success).toBe(false);
  });
});

describe("StartRunRequestSchema", () => {
  it("accepts which message to answer, and nothing that isn't an id", () => {
    const ask = { agentId: id, roomId: id, messageId: id };
    expect(StartRunRequestSchema.parse(ask)).toEqual(ask);
    for (const key of ["agentId", "roomId", "messageId"]) {
      expect(StartRunRequestSchema.safeParse({ ...ask, [key]: "m1" }).success, key).toBe(false);
      expect(StartRunRequestSchema.safeParse({ ...ask, [key]: undefined }).success, key).toBe(false);
    }
  });

  it("drops a history sent along with a stored message", () => {
    const ask = { agentId: id, roomId: id, messageId: id };
    expect(StartRunRequestSchema.parse({ ...ask, messages: [message] })).toEqual(ask);
  });

  it("rejects 0 and 51 messages, accepts 1", () => {
    const req = (n: number) => ({ agentId: id, messages: Array.from({ length: n }, () => message) });
    expect(StartRunRequestSchema.safeParse(req(0)).success).toBe(false);
    expect(StartRunRequestSchema.safeParse(req(51)).success).toBe(false);
    expect(StartRunRequestSchema.safeParse(req(1)).success).toBe(true);
  });
});
