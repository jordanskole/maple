import { z } from "zod";
import { MemberIdSchema } from "../identity/member.js";

/**
 * A chat message. There is one conversation and no rooms yet; when rooms or
 * conversations arrive they add a field here rather than reshaping this.
 */
export const MessageSchema = z.object({
  id: z.string().min(1),
  authorMemberId: MemberIdSchema,
  body: z.string().min(1),
  sentAt: z.iso.datetime(),
});

export type Message = z.infer<typeof MessageSchema>;

/** Build a message with a trimmed body, or null when the body is blank. */
export function createMessage(input: {
  id: string;
  authorMemberId: string;
  body: string;
  sentAt: Date;
}): Message | null {
  const body = input.body.trim();
  if (body === "") return null;
  return {
    id: input.id,
    authorMemberId: input.authorMemberId,
    body,
    sentAt: input.sentAt.toISOString(),
  };
}
