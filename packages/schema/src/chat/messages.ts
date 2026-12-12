import type { CloudEvent } from "../events/cloud-event.js";
import { MESSAGE_POSTED, MessagePostedDataSchema, REACTION_ADDED, REACTION_REMOVED, ReactionDataSchema } from "./events.js";

/** A message as the screen uses it, built from events. */
export type ChatMessage = {
  /** The id of the event that posted it. */
  id: string;
  roomId: string;
  authorId: string;
  parentId: string | null;
  clientId: string;
  body: string;
  /** When it was posted, from the event's `time`. */
  sentAt: string;
  agentVersionId?: string;
  cutOff?: true;
  /** Who holds each emoji now, in the order the emoji and people first reacted. An emoji nobody holds is left out. */
  reactions: { emoji: string; principalIds: string[] }[];
};

/**
 * Fold chat events into messages, oldest first. Order does not matter: events are
 * sorted by id first. An event that can't be read is skipped. A message sent twice
 * (same room, author and `clientId`) is kept once, the earliest. A reply whose
 * parent isn't among the events is kept; a reaction to a message that isn't is dropped.
 */
export function foldChatEvents(events: readonly CloudEvent[]): ChatMessage[] {
  const sorted = [...events].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const messages = new Map<string, ChatMessage>();
  const sent = new Set<string>();
  const seen = new Set<string>();
  // Latest event per message, person and emoji decides; a Map keeps first-seen order.
  const held = new Map<string, Map<string, Map<string, boolean>>>();

  for (const event of sorted) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const { roomid: roomId, principalid: principalId } = event;
    if (roomId === undefined || principalId === undefined) continue;

    if (event.type === MESSAGE_POSTED) {
      const data = MessagePostedDataSchema.safeParse(event.data);
      if (!data.success) continue;
      const key = `${roomId}\u0000${principalId}\u0000${data.data.clientId}`;
      if (sent.has(key)) continue;
      sent.add(key);
      const { body, parentId, clientId, agentVersionId, cutOff } = data.data;
      messages.set(event.id, {
        id: event.id,
        roomId,
        authorId: principalId,
        parentId,
        clientId,
        body,
        sentAt: event.time,
        ...(agentVersionId !== undefined ? { agentVersionId } : {}),
        ...(cutOff !== undefined ? { cutOff } : {}),
        reactions: [],
      });
    } else if (event.type === REACTION_ADDED || event.type === REACTION_REMOVED) {
      const data = ReactionDataSchema.safeParse(event.data);
      if (!data.success || event.subject === undefined || !messages.has(event.subject)) continue;
      const byEmoji = held.get(event.subject) ?? new Map<string, Map<string, boolean>>();
      const byPerson = byEmoji.get(data.data.emoji) ?? new Map<string, boolean>();
      byPerson.set(principalId, event.type === REACTION_ADDED);
      byEmoji.set(data.data.emoji, byPerson);
      held.set(event.subject, byEmoji);
    }
  }

  return [...messages.values()].map((message) => ({
    ...message,
    reactions: [...(held.get(message.id) ?? [])]
      .map(([emoji, people]) => ({ emoji, principalIds: [...people].filter(([, on]) => on).map(([id]) => id) }))
      .filter((reaction) => reaction.principalIds.length > 0),
  }));
}
