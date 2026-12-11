import { z } from "zod";
import { PERMISSIONS, type Permission } from "./permissions.js";

/** A role is a database row: a name and the permissions it grants. */
export const HouseholdRoleSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  permissions: z.array(z.string()),
});
export type HouseholdRole = z.infer<typeof HouseholdRoleSchema>;

export type StarterRoleName = "parent" | "kid";

/** The roles every household starts with. The seed writes these as rows. */
export const STARTER_ROLES: Record<StarterRoleName, readonly Permission[]> = {
  parent: Object.values(PERMISSIONS),
  kid: [PERMISSIONS.CREATE_MESSAGE_SELF],
};

/** Every permission granted by any of the roles, without repeats. */
export function effectivePermissions(roles: readonly { permissions: readonly string[] }[]): string[] {
  return [...new Set(roles.flatMap((role) => role.permissions))];
}

// The hard-coded role enum below stays until members hold roles from the database.
export const ROLES = ["parent", "kid"] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = STARTER_ROLES;

export function permissionsForRole(role: Role): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}
