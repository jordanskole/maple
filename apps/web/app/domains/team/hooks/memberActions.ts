import {
  checkManage,
  effectivePermissions,
  hasPermission,
  MANAGE_PERMISSIONS,
  type ManageAction,
  type Session,
  type TeamMember,
} from "@maple/schema";

const MENU_ORDER: readonly ManageAction[] = [
  "set-up-sign-in",
  "rename",
  "set-username",
  "assign-roles",
  "reset-password",
  "remove",
  "restore",
];

/** Whether the action makes sense for someone in this state. The API refuses the rest. */
function fits(action: ManageAction, member: TeamMember): boolean {
  if (member.removedAt !== null) return action === "restore";
  switch (action) {
    case "restore":
      return false;
    case "set-up-sign-in":
      return member.account === null;
    case "set-username":
      return member.account !== null;
    case "reset-password":
      return typeof member.account?.username === "string";
    default:
      return true;
  }
}

/** What the signed-in person may do to this member, in menu order. The API checks all of it again. */
export function memberActions(session: Session, member: TeamMember): ManageAction[] {
  return MENU_ORDER.filter(
    (action) =>
      fits(action, member) &&
      MANAGE_PERMISSIONS[action].every((permission) => hasPermission(session.permissions, permission)) &&
      checkManage({
        callerId: session.memberId,
        callerPermissions: session.permissions,
        targetId: member.id,
        targetPermissions: effectivePermissions(member.roles),
        action,
      }).ok,
  );
}
