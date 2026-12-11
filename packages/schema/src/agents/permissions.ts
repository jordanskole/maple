import { hasPermission } from "../identity/scopes.js";

const MESSAGE_SELF = "create:message@self";

/** A granter may only hand out what it holds itself (at the same or a higher scope). */
export function canGrant(granterPermissions: readonly string[], permission: string): boolean {
  return hasPermission(granterPermissions, permission);
}

/** A new agent gets the creator's permissions, with `@self` widened to `@owner` (except posting). */
export function permissionsForNewAgent(creatorPermissions: readonly string[]): string[] {
  return creatorPermissions.map((permission) =>
    permission.endsWith("@self") && permission !== MESSAGE_SELF
      ? `${permission.slice(0, -"@self".length)}@owner`
      : permission,
  );
}

/** Each `X@self` (other than posting) whose `X@owner` twin is not in the catalog. */
export function missingOwnerTwins(catalog: readonly string[]): string[] {
  const known = new Set(catalog);
  return catalog.filter(
    (permission) =>
      permission.endsWith("@self") &&
      permission !== MESSAGE_SELF &&
      !known.has(`${permission.slice(0, -"@self".length)}@owner`),
  );
}
