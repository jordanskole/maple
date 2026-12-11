/**
 * Permission scopes for household data.
 *
 * Grammar: `verb:resource@scope`, for example `read:automation@household`.
 * Scopes are ordered lowest to highest; a grant at a higher scope satisfies
 * a requirement at the same base permission and any lower scope:
 *
 *   self       only your own
 *   owner      your owners' things (only ever granted to agents; checks on a
 *              member's own things ask for `@self`, though `owner` ranks above it)
 *   kids       the kids' data (what a parent has over children)
 *   household  everything in the house
 *
 * An unscoped permission (`create:dashboard`) matches only itself.
 */
export const SCOPE_HIERARCHY = ["self", "owner", "kids", "household"] as const;

export type Scope = (typeof SCOPE_HIERARCHY)[number];

function isScope(value: string): value is Scope {
  return (SCOPE_HIERARCHY as readonly string[]).includes(value);
}

/** Split a permission into its base and scope. An unknown suffix stays in the base. */
export function parsePermission(permission: string): { base: string; scope: Scope | null } {
  const at = permission.lastIndexOf("@");
  if (at === -1) return { base: permission, scope: null };
  const suffix = permission.slice(at + 1);
  if (!isScope(suffix)) return { base: permission, scope: null };
  return { base: permission.slice(0, at), scope: suffix };
}

/** True when `granted` is the same as or higher than `required`. */
export function isScopeAllowed(granted: Scope, required: Scope): boolean {
  return SCOPE_HIERARCHY.indexOf(granted) >= SCOPE_HIERARCHY.indexOf(required);
}

/** A base is well formed when it is `verb:resource`, both parts non-empty, with no `@`. */
function isWellFormedBase(base: string): boolean {
  if (base.includes("@")) return false;
  const colon = base.indexOf(":");
  return colon > 0 && colon < base.length - 1;
}

/** True when any granted permission satisfies `required`. Malformed input is never satisfied. */
export function hasPermission(granted: readonly string[], required: string): boolean {
  const need = parsePermission(required);
  if (!isWellFormedBase(need.base)) return false;

  return granted.some((permission) => {
    const have = parsePermission(permission);
    if (have.base !== need.base) return false;
    if (need.scope === null) return have.scope === null;
    return have.scope !== null && isScopeAllowed(have.scope, need.scope);
  });
}
