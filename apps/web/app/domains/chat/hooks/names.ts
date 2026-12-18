import type { RoomMember } from "@maple/schema";

/** What to call someone in a room. Names come from its members. */
export function nameOf(members: readonly RoomMember[], principalId: string): string {
  const member = members.find((each) => each.principalId === principalId);
  if (!member) return "Someone";
  return member.removed ? `${member.displayName} (removed)` : member.displayName;
}

/** Whether someone in a room is an automation, which shows as one wherever it is named. */
export function isAutomation(members: readonly RoomMember[], principalId: string): boolean {
  return members.some((each) => each.principalId === principalId && each.kind === "automation");
}
