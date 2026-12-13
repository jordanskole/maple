import { appendChatEvent } from "@maple/datasets";
import { createMessagePosted, createReaction, type ChatEventRef, type CloudEvent, type MessagePostedData } from "@maple/schema";
import { findMessage } from "./read.js";
import { ChatRefusal } from "./refusal.js";
import { joinedRoom, type Actor, type ChatDeps, type ReadableRoom } from "./rooms.js";

/** The one way out: every chat event is saved here, so this is where push will go. */
async function saveEvent({ store }: ChatDeps, event: CloudEvent): Promise<CloudEvent> {
  await appendChatEvent(store, event);
  return event;
}

const refNow = ({ ref }: ReadableRoom, actor: Actor): ChatEventRef => ({ ...ref, principalId: actor.id, at: new Date() });

/** Post a message, or a reply to a message in the same room. Throws if the body is blank or too long. */
export async function postMessage(deps: ChatDeps, actor: Actor, roomId: string, message: MessagePostedData): Promise<CloudEvent> {
  const room = await joinedRoom(deps.prisma, actor, roomId);
  if (message.parentId !== null && (await findMessage(deps.store, room.ref, message.parentId)) === null) {
    throw new ChatRefusal("not-found");
  }
  const { body, parentId, clientId } = message;
  // Only an agent's answer has a version, or can be cut off.
  const data = actor.kind === "agent" ? message : { body, parentId, clientId };
  return saveEvent(deps, createMessagePosted(refNow(room, actor), data));
}

/** Add a reaction to a message in the room, or take it away. */
export async function react(
  deps: ChatDeps,
  actor: Actor,
  roomId: string,
  messageId: string,
  { emoji, on }: { emoji: string; on: boolean },
): Promise<CloudEvent> {
  const room = await joinedRoom(deps.prisma, actor, roomId);
  const message = await findMessage(deps.store, room.ref, messageId);
  if (message === null) throw new ChatRefusal("not-found");
  return saveEvent(deps, createReaction(refNow(room, actor), message.id, on, emoji));
}
