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
  kid: [PERMISSIONS.CREATE_MESSAGE_SELF, PERMISSIONS.READ_CALENDAR_HOUSEHOLD],
};

/** Every permission granted by any of the roles, without repeats. */
export function effectivePermissions(roles: readonly { permissions: readonly string[] }[]): string[] {
  return [...new Set(roles.flatMap((role) => role.permissions))];
}
