import { z } from "zod";
import { PrincipalIdSchema } from "../identity/principal.js";

/**
 * A chat message. There is one conversation and no rooms yet; when rooms or
 * conversations arrive they add a field here rather than reshaping this.
 * The author is a principal (a member or an agent); agent messages also carry
 * the agent version that produced them.
 */
export const MessageSchema = z.object({
  id: z.string().min(1),
  authorId: PrincipalIdSchema,
  agentVersionId: z.uuid().optional(),
  body: z.string().min(1),
  sentAt: z.iso.datetime(),
});

export type Message = z.infer<typeof MessageSchema>;

/** Build a message with a trimmed body, or null when the body is blank. */
export function createMessage(input: {
  id: string;
  authorId: string;
  agentVersionId?: string;
  body: string;
  sentAt: Date;
}): Message | null {
  const body = input.body.trim();
  if (body === "") return null;
  return {
    id: input.id,
    authorId: input.authorId,
    ...(input.agentVersionId !== undefined ? { agentVersionId: input.agentVersionId } : {}),
    body,
    sentAt: input.sentAt.toISOString(),
  };
}
