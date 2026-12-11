import { describe, expect, it } from "vitest";
import { PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import { createMessage, MessageSchema } from "./message.js";

const author = PLACEHOLDER_MEMBERS[0]!;
const sentAt = new Date("2026-12-08T12:00:00Z");

describe("createMessage", () => {
  it("trims the body and stamps the time as ISO", () => {
    const message = createMessage({ id: "m1", authorId: author.id, body: "  hi there \n", sentAt });
    expect(message).toEqual({
      id: "m1",
      authorId: author.id,
      body: "hi there",
      sentAt: "2026-12-08T12:00:00.000Z",
    });
    expect(MessageSchema.parse(message)).toEqual(message);
  });

  it("keeps agentVersionId when given", () => {
    const agentVersionId = "0190a000-0000-7000-8000-0000000000a1";
    const message = createMessage({ id: "m1", authorId: author.id, agentVersionId, body: "hi", sentAt });
    expect(message).toHaveProperty("agentVersionId", agentVersionId);
    expect(MessageSchema.parse(message)).toEqual(message);
  });

  it("omits agentVersionId when not given", () => {
    const message = createMessage({ id: "m1", authorId: author.id, body: "hi", sentAt });
    expect("agentVersionId" in message!).toBe(false);
  });

  it.each(["", "   \n"])("returns null for a blank body %j", (body) => {
    expect(createMessage({ id: "m1", authorId: author.id, body, sentAt })).toBeNull();
  });
});
