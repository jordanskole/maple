import { hasPermission } from "./scopes.js";
import { PERMISSIONS } from "./permissions.js";

/**
 * The only permissions an app may be given. Adding one means checking every route that
 * permission opens: an app that holds it reaches all of them, as the person who allowed it.
 */
export const APP_SCOPES = [PERMISSIONS.READ_CALENDAR_HOUSEHOLD, PERMISSIONS.UPDATE_CALENDAR_HOUSEHOLD] as const;
export type AppScope = (typeof APP_SCOPES)[number];

/** What an app may do for a person: in its scopes, in `APP_SCOPES`, and held by the person now. */
export function appPermissions(scopes: readonly string[], held: readonly string[]): AppScope[] {
  return APP_SCOPES.filter((scope) => scopes.includes(scope) && hasPermission(held, scope));
}
