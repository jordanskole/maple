import { describe, expect, it } from "vitest";
import { PLACEHOLDER_MEMBERS } from "../identity/fixtures.js";
import { createMessage, MessageSchema } from "./message.js";

const author = PLACEHOLDER_MEMBERS[0]!;
const sentAt = new Date("2026-12-08T12:00:00Z");

describe("createMessage", () => {
  it("trims the body and stamps the time as ISO", () => {
    const message = createMessage({ id: "m1", authorMemberId: author.id, body: "  hi there \n", sentAt });
    expect(message).toEqual({
      id: "m1",
      authorMemberId: author.id,
      body: "hi there",
      sentAt: "2026-12-08T12:00:00.000Z",
    });
    expect(MessageSchema.parse(message)).toEqual(message);
  });

  it.each(["", "   \n"])("returns null for a blank body %j", (body) => {
    expect(createMessage({ id: "m1", authorMemberId: author.id, body, sentAt })).toBeNull();
  });
});
