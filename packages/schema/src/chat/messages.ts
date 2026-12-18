import type { CloudEvent } from "../events/cloud-event.js";
import type { Card } from "./card.js";
import { MESSAGE_POSTED, REACTION_ADDED, REACTION_REMOVED, ReactionDataSchema, StoredMessageDataSchema, type MessagePostedData } from "./events.js";

/** A message as the screen uses it, built from events. */
export type ChatMessage = Omit<MessagePostedData, "card"> & {
  /** The card it shows, or null for an ordinary message. */
  card: Card | null;
  /** The id of the event that posted it. */
  id: string;
  roomId: string;
  authorId: string;
  /** When it was posted, from the event's `time`. */
  sentAt: string;
  /** Who holds each emoji now, in the order the emoji and people first reacted. An emoji nobody holds is left out. */
  reactions: { emoji: string; principalIds: string[] }[];
};

/**
 * Fold chat events into messages, oldest first. Order does not matter: events are
 * sorted by id first. An event that can't be read is skipped. A message sent twice
 * (same room, author and `clientId`) is kept once, the earliest, and what pointed
 * at the discarded copy (replies, reactions) points at the kept one. A reply whose
 * parent isn't among the events is kept; a reaction to a message that isn't, or that is
 * in another room, is dropped.
 */
export function foldChatEvents(events: readonly CloudEvent[]): ChatMessage[] {
  const sorted = [...events].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const messages = new Map<string, ChatMessage>();
  const seen = new Set<string>();
  // Latest event per message, person and emoji decides; a Map keeps first-seen order.
  const held = new Map<string, Map<string, Map<string, boolean>>>();

  // A retry's id, to the earliest copy's id.
  const keptAs = new Map<string, string>();
  const keptByKey = new Map<string, string>();
  const unique = sorted.filter((event) => !seen.has(event.id) && seen.add(event.id));

  // Messages first: a reaction may sort before its message (clocks differ between machines).
  for (const event of unique) {
    const { roomid: roomId, principalid: principalId } = event;
    if (event.type !== MESSAGE_POSTED || roomId === undefined || principalId === undefined) continue;
    const data = StoredMessageDataSchema.safeParse(event.data);
    if (!data.success) continue;
    const key = `${roomId}\u0000${principalId}\u0000${data.data.clientId}`;
    const earlier = keptByKey.get(key);
    if (earlier !== undefined) {
      keptAs.set(event.id, earlier);
      continue;
    }
    keptByKey.set(key, event.id);
    const { body, parentId, clientId, agentVersionId, cutOff, card } = data.data;
    messages.set(event.id, {
      id: event.id,
      roomId,
      authorId: principalId,
      parentId,
      clientId,
      body,
      sentAt: event.time,
      card: card ?? null,
      ...(agentVersionId !== undefined ? { agentVersionId } : {}),
      ...(cutOff !== undefined ? { cutOff } : {}),
      reactions: [],
    });
  }
  for (const message of messages.values()) {
    if (message.parentId !== null) message.parentId = keptAs.get(message.parentId) ?? message.parentId;
  }

  for (const event of unique) {
    const { principalid: principalId } = event;
    if ((event.type !== REACTION_ADDED && event.type !== REACTION_REMOVED) || principalId === undefined) continue;
    const data = ReactionDataSchema.safeParse(event.data);
    if (!data.success || event.subject === undefined) continue;
    const subject = keptAs.get(event.subject) ?? event.subject;
    const message = messages.get(subject);
    if (message === undefined || message.roomId !== event.roomid) continue;
    const byEmoji = held.get(subject) ?? new Map<string, Map<string, boolean>>();
    const byPerson = byEmoji.get(data.data.emoji) ?? new Map<string, boolean>();
    byPerson.set(principalId, event.type === REACTION_ADDED);
    byEmoji.set(data.data.emoji, byPerson);
    held.set(subject, byEmoji);
  }

  return [...messages.values()].map((message) => ({
    ...message,
    reactions: [...(held.get(message.id) ?? [])]
      .map(([emoji, people]) => ({ emoji, principalIds: [...people].filter(([, on]) => on).map(([id]) => id) }))
      .filter((reaction) => reaction.principalIds.length > 0),
  }));
}
