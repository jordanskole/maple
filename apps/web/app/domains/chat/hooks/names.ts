import type { RoomMember } from "@maple/schema";

/** What to call someone in a room. Names come from its members. */
export function nameOf(members: readonly RoomMember[], principalId: string): string {
  const member = members.find((each) => each.principalId === principalId);
  if (!member) return "Someone";
  return member.removed ? `${member.displayName} (removed)` : member.displayName;
}
