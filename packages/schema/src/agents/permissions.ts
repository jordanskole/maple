import { hasPermission } from "../identity/scopes.js";

const MESSAGE_SELF = "create:message@self";

/**
 * A granter may only hand out what it holds itself (at the same or a higher scope).
 * This gates edits that add a permission to an existing agent. It does not gate
 * creating an agent: the copy rule widens `@self` to `@owner`, which ranks above
 * `@self`, so a per-permission `canGrant` would reject every copied agent. Use
 * `canCreateWith` on create.
 */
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

/**
 * The create gate: a new agent may start with only what the copy rule gives its
 * creator, that is every requested permission is satisfied by
 * `permissionsForNewAgent(creatorPermissions)` (the same or a lower scope).
 */
export function canCreateWith(creatorPermissions: readonly string[], requested: readonly string[]): boolean {
  const allowed = permissionsForNewAgent(creatorPermissions);
  return requested.every((permission) => hasPermission(allowed, permission));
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
