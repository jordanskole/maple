import { z } from "zod";
import { timeOfEventId } from "../events/ids.js";
import { PrincipalIdSchema, PrincipalKindSchema, type PrincipalKind } from "../identity/principal.js";
import { AgentHandleSchema } from "../agents/agent.js";
import { findMentions } from "./mentions.js";
import type { ChatMessage } from "./messages.js";

export const RoomVisibilitySchema = z.enum(["public", "private"]);
export type RoomVisibility = z.infer<typeof RoomVisibilitySchema>;

/** Someone with a `RoomMember` row, so someone who has joined. */
export const RoomMemberSchema = z.object({
  principalId: PrincipalIdSchema,
  kind: PrincipalKindSchema,
  displayName: z.string(),
  /** An agent's handle; null for anyone else. */
  handle: AgentHandleSchema.nullable(),
  /** Removed from the household. Leaving a room deletes the row, so it never shows here. */
  removed: z.boolean(),
  joinedAt: z.iso.datetime(),
  /** The read marker; null until they have read something. */
  lastReadAt: z.iso.datetime().nullable(),
});
export type RoomMember = z.infer<typeof RoomMemberSchema>;

export const RoomSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  visibility: RoomVisibilitySchema,
  createdAt: z.iso.datetime(),
  members: z.array(RoomMemberSchema),
});
export type Room = z.infer<typeof RoomSchema>;

/**
 * Who may read a room. A private room: only those with a row. A public room: any
 * current person in the household, and an agent or an automation only with a row. Never across
 * households, never a removed principal. No permission or role overrides this.
 */
export function canReadRoom(
  room: { householdId: string; visibility: RoomVisibility; memberIds: readonly string[] },
  principal: { id: string; kind: PrincipalKind; householdId: string; removed: boolean },
): boolean {
  if (principal.removed || principal.householdId !== room.householdId) return false;
  if (room.memberIds.includes(principal.id)) return true;
  return room.visibility === "public" && principal.kind === "member";
}

/**
 * The agents that should answer a message: those it mentions by handle, or the
 * room's one agent when the room is one person and one agent. Only a current person
 * in the room can call an agent, and only a current agent answers.
 */
export function agentsToAnswer(message: { authorId: string; body: string }, members: readonly RoomMember[]): string[] {
  const current = members.filter((m) => !m.removed);
  const people = current.filter((m) => m.kind === "member");
  if (!people.some((m) => m.principalId === message.authorId)) return [];
  const agents = current.filter((m) => m.kind === "agent");
  if (people.length === 1 && agents.length === 1) return [agents[0]!.principalId];

  const byHandle = new Map<string, string>();
  for (const agent of agents) if (agent.handle !== null) byHandle.set(agent.handle.toLowerCase(), agent.principalId);
  return findMentions(message.body, [...byHandle.keys()]).map((handle) => byHandle.get(handle)!);
}

/** Milliseconds since the epoch of a message's id, or null for an id that is not a UUID v7. */
function postedAt(message: ChatMessage): number | null {
  try {
    return timeOfEventId(message.id).getTime();
  } catch {
    return null;
  }
}

/**
 * Messages and replies newer than my read marker (or than when I joined, with no
 * marker), not my own. Empty when I haven't joined.
 */
export function unreadMessages(messages: readonly ChatMessage[], me: RoomMember | undefined): ChatMessage[] {
  if (me === undefined) return [];
  const since = Date.parse(me.lastReadAt ?? me.joinedAt);
  return messages.filter((m) => {
    const at = postedAt(m);
    return m.authorId !== me.principalId && at !== null && at > since;
  });
}

/** The people whose read marker has reached the message: never the author, an agent or an automation. */
export function seenBy(message: ChatMessage, members: readonly RoomMember[]): RoomMember[] {
  const at = postedAt(message);
  if (at === null) return [];
  return members.filter(
    (m) => m.kind === "member" && m.principalId !== message.authorId && m.lastReadAt !== null && Date.parse(m.lastReadAt) >= at,
  );
}
