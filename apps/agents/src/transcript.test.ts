import type { Message } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { buildTranscript } from "./transcript.js";

const MEMBER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const STRANGER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";

const message = (id: string, authorId: string, body: string): Message => ({
  id,
  authorId,
  body,
  sentAt: "2026-12-11T10:00:00.000Z",
});

describe("buildTranscript", () => {
  it("writes one line per message and ends with the reply instruction", () => {
    const transcript = buildTranscript(
      [message("1", MEMBER, "Hello @Jarvis"), message("2", STRANGER, "Who is this?")],
      new Map([[MEMBER, "Alex"]]),
      "Jarvis",
    );
    expect(transcript).toBe(
      "Alex: Hello @Jarvis\nSomeone: Who is this?\n\nReply as Jarvis to the latest message that mentions you.",
    );
  });
});
