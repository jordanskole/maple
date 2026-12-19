import type { TokenIdentity } from "@maple/identity/aws";
import { findGrant, findMember, touchGrant, type Grant, type MemberWithRoles, type Prisma, type PrismaClient } from "@maple/prisma";
import { appPermissions, hasPermission, type Permission } from "@maple/schema";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import { ApiError } from "./errors.js";

/**
 * The person calling, loaded from the database on every request. `app` is the connected app acting for them, or null
 * when they call for themselves. With an app, `permissions` are already only what that app may do for them now.
 * Their `roles` are not narrowed, so never check access with those.
 */
export type Caller = MemberWithRoles & { app: { id: string; name: string; clientId: string } | null };

/** Tells Hono (and TypeScript) what `c.get("caller")` holds. */
export type AppEnv = { Variables: { caller: Caller } };

const unauthenticated = () => new ApiError("UNAUTHENTICATED", "Sign in to continue.");

type Db = PrismaClient | Prisma.TransactionClient;

/** The caller, with the grant their app acts under. */
async function loadWithGrant(db: Db, { memberId, clientId }: TokenIdentity): Promise<{ caller: Caller; grant: Grant | null }> {
  const member = await findMember(db, memberId);
  if (!member || member.removedAt) throw unauthenticated();
  // Only null means "no app": any other client id, even an empty one, needs a grant.
  if (clientId === null) return { caller: { ...member, app: null }, grant: null };

  const grant = await findGrant(db, clientId, member.id);
  if (!grant) throw unauthenticated();
  return { caller: { ...member, app: grant.app, permissions: appPermissions(grant.scopes, member.permissions) }, grant };
}

/**
 * Load the caller, or refuse with a 401 when they are missing or removed, or when they have not allowed the app that
 * acts for them. A write calls it again inside its transaction, with `identityOfCaller`.
 */
export async function loadCaller(db: Db, identity: TokenIdentity): Promise<Caller> {
  return (await loadWithGrant(db, identity)).caller;
}

/** Who to load to get this caller again, as they are now. It keeps the app, so a write can't widen what an app may do. */
export const identityOfCaller = (caller: Caller): TokenIdentity => ({ memberId: caller.id, clientId: caller.app?.clientId ?? null });

/** Refuse with a 403 unless the caller holds every one of these permissions. */
export function assertHolds(caller: Caller, permissions: readonly Permission[]): void {
  if (!permissions.every((permission) => hasPermission(caller.permissions, permission))) {
    throw new ApiError("FORBIDDEN", "You do not have permission to do that.");
  }
}

/**
 * Middleware: find out who is calling and put them on the context as `caller`.
 * `identityOf` is how each entry point learns it: from a token it verified on AWS, from dev headers locally. Null is a
 * 401. It throws when it can't tell, such as when Cognito's keys can't be read, and that is a 500.
 * Permissions come from the database here, never from the token, so a role change applies on the next request.
 * Hono middleware runs before the route handler; throwing stops the request and goes to `app.onError`.
 */
export function withCaller(deps: { prisma: PrismaClient; identityOf: (c: Context) => Promise<TokenIdentity | null> }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const identity = await deps.identityOf(c);
    // Not a UUID: refuse before asking the database.
    if (!identity || !z.uuid().safeParse(identity.memberId).success) throw unauthenticated();
    const { caller, grant } = await loadWithGrant(deps.prisma, identity);
    if (grant) {
      // Only for the Apps screen, so failing to record it doesn't fail the request.
      await touchGrant(deps.prisma, grant, new Date()).catch((error: unknown) =>
        console.error(`The last use of app ${grant.app.id} was not recorded:`, error),
      );
    }
    c.set("caller", caller);
    await next();
  };
}

/** Middleware: the caller must hold every one of these permissions. Put it after `withCaller`. */
export function requirePermission(...permissions: Permission[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    assertHolds(c.get("caller"), permissions);
    await next();
  };
}

/** The explicit mark for a route any signed-in member may call. Connected apps are refused with a 403 unless `apps` is set. */
export function signedInOnly({ apps }: { apps: boolean }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.get("caller").app && !apps) throw new ApiError("FORBIDDEN", "Connected apps can't do that.");
    await next();
  };
}
