import { PERMISSIONS, type Permission } from "./permissions.js";
import { hasPermission } from "./scopes.js";

export type ManageAction =
  | "rename"
  | "set-username"
  | "assign-roles"
  | "reset-password"
  | "remove"
  | "restore"
  | "set-up-sign-in";

/**
 * Every permission each action needs, and adding a person. The API's routes and writes use this list, and so does the
 * app to decide what to offer, so they cannot drift apart.
 */
export const MANAGE_PERMISSIONS = {
  add: [PERMISSIONS.CREATE_MEMBER_HOUSEHOLD, PERMISSIONS.ASSIGN_ROLE_HOUSEHOLD],
  "set-up-sign-in": [PERMISSIONS.CREATE_MEMBER_HOUSEHOLD],
  rename: [PERMISSIONS.UPDATE_MEMBER_HOUSEHOLD],
  "set-username": [PERMISSIONS.UPDATE_MEMBER_HOUSEHOLD],
  "assign-roles": [PERMISSIONS.ASSIGN_ROLE_HOUSEHOLD],
  "reset-password": [PERMISSIONS.UPDATE_MEMBER_HOUSEHOLD],
  remove: [PERMISSIONS.REMOVE_MEMBER_HOUSEHOLD],
  restore: [PERMISSIONS.REMOVE_MEMBER_HOUSEHOLD],
} as const satisfies Record<ManageAction | "add", readonly Permission[]>;

export type ManageResult = { ok: true } | { ok: false; reason: "self" | "target-holds-more" | "grant-not-held" };

/** Actions a caller may not take on themselves. */
const NOT_ON_SELF: readonly ManageAction[] = ["remove", "assign-roles", "reset-password"];

/** True when the caller holds every permission of every role being added. */
export function canAssign(
  callerPermissions: readonly string[],
  added: readonly { permissions: readonly string[] }[],
): boolean {
  return added.every((role) => role.permissions.every((permission) => hasPermission(callerPermissions, permission)));
}

/**
 * Whether the caller may take `action` on the target. Checked in order: not on
 * yourself, not on someone who holds more than you, not adding roles you could
 * not hold yourself. "Holds" always means `hasPermission`.
 */
export function checkManage(input: {
  callerId: string;
  callerPermissions: readonly string[];
  targetId: string;
  targetPermissions: readonly string[];
  action: ManageAction;
  addedRoles?: readonly { permissions: readonly string[] }[];
}): ManageResult {
  if (input.callerId === input.targetId && NOT_ON_SELF.includes(input.action)) {
    return { ok: false, reason: "self" };
  }
  if (!input.targetPermissions.every((permission) => hasPermission(input.callerPermissions, permission))) {
    return { ok: false, reason: "target-holds-more" };
  }
  if (input.addedRoles && !canAssign(input.callerPermissions, input.addedRoles)) {
    return { ok: false, reason: "grant-not-held" };
  }
  return { ok: true };
}
