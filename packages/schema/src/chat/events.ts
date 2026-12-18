import { z } from "zod";
import { createEvent, type CloudEvent } from "../events/cloud-event.js";
import { eventIdAt } from "../events/ids.js";
import { CardSchema } from "./card.js";

// Chat is stored as events, kept for good, so fields are only ever added to their `data`.
export const MESSAGE_POSTED = "Chat.Message.Posted";
export const REACTION_ADDED = "Chat.Reaction.Added";
export const REACTION_REMOVED = "Chat.Reaction.Removed";

/** What the picker offers. */
export const REACTION_EMOJI = ["👍", "❤️", "😂", "🎉", "😮", "😢"] as const;

/** It may only grow: stored messages are read with it too, and a longer one would vanish from its room. */
export const MAX_BODY_LENGTH = 16_000;

/** Markdown source as typed, trimmed. Length is counted in string length (UTF-16 units). */
export const MessageBodySchema = z.string().trim().min(1).max(MAX_BODY_LENGTH);

export const MessagePostedDataSchema = z.object({
  body: MessageBodySchema,
  /** The first message of the thread this replies to; null for a message in the room itself. */
  parentId: z.uuid().nullable(),
  /** Chosen by the sender and reused on a retry, so a message sent twice is shown once. */
  clientId: z.uuid(),
  agentVersionId: z.uuid().optional(),
  /** An agent's answer that stopped early. */
  cutOff: z.literal(true).optional(),
  /** Set only by an agent or an automation: a card to show in place of `body`, which stays as the Markdown fallback. */
  card: CardSchema.optional(),
});
export type MessagePostedData = z.infer<typeof MessagePostedDataSchema>;

/**
 * How stored messages are read. A card this release can't read (a later block type or version)
 * is left off and the message kept with its `body`; writing stays strict with `MessagePostedDataSchema`.
 */
export const StoredMessageDataSchema = MessagePostedDataSchema.extend({ card: CardSchema.optional().catch(undefined) });

/** Wider than the picker, so an event stored when the picker held other emoji still parses. */
export const ReactionDataSchema = z.object({ emoji: z.string().min(1).max(32) });
export type ReactionData = z.infer<typeof ReactionDataSchema>;

/** Where and by whom an event happened. `at` is the one instant the id and `time` both come from. */
export type ChatEventRef = { householdId: string; roomId: string; principalId: string; at: Date };

type ChatEventType = typeof MESSAGE_POSTED | typeof REACTION_ADDED | typeof REACTION_REMOVED;

function chatEvent(ref: ChatEventRef, type: ChatEventType, subject: string | undefined, data: MessagePostedData | ReactionData): CloudEvent {
  const id = eventIdAt(ref.at);
  return createEvent({
    id,
    source: `/households/${ref.householdId}/rooms/${ref.roomId}`,
    type,
    subject: subject ?? id,
    time: ref.at.toISOString(),
    householdid: ref.householdId,
    roomid: ref.roomId,
    principalid: ref.principalId,
    data,
  });
}

/** A message was posted. Its subject is its own id. Throws if the data is not valid. */
export function createMessagePosted(ref: ChatEventRef, data: MessagePostedData): CloudEvent {
  return chatEvent(ref, MESSAGE_POSTED, undefined, MessagePostedDataSchema.parse(data));
}

/** A reaction to a message was added (`on`) or removed. Throws if the emoji is empty or too long. */
export function createReaction(ref: ChatEventRef, messageId: string, on: boolean, emoji: string): CloudEvent {
  return chatEvent(ref, on ? REACTION_ADDED : REACTION_REMOVED, messageId, ReactionDataSchema.parse({ emoji }));
}
