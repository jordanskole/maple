import { PERMISSIONS, type Permission } from "./permissions.js";

export const ROLES = ["parent", "kid"] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  parent: [
    PERMISSIONS.CREATE_MESSAGE_SELF,
    PERMISSIONS.READ_AUTOMATION_HOUSEHOLD,
    PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD,
  ],
  kid: [PERMISSIONS.CREATE_MESSAGE_SELF],
};

export function permissionsForRole(role: Role): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}
