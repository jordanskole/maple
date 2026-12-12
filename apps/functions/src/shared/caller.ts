import { findMember, type MemberWithRoles, type Prisma, type PrismaClient } from "@maple/prisma";
import { hasPermission, type Permission } from "@maple/schema";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import { ApiError } from "./errors.js";

/** The signed-in member, loaded from the database on every request. */
export type Caller = MemberWithRoles;

/** Tells Hono (and TypeScript) what `c.get("caller")` holds. */
export type AppEnv = { Variables: { caller: Caller } };

const unauthenticated = () => new ApiError("UNAUTHENTICATED", "Sign in to continue.");

/** Load the caller, or refuse with a 401 when they are missing or removed. Writes call it again inside their transaction. */
export async function loadCaller(db: PrismaClient | Prisma.TransactionClient, memberId: string): Promise<Caller> {
  const member = await findMember(db, memberId);
  if (!member || member.removedAt) throw unauthenticated();
  return member;
}

/** Refuse with a 403 unless the caller holds every one of these permissions. */
export function assertHolds(caller: Caller, permissions: readonly Permission[]): void {
  if (!permissions.every((permission) => hasPermission(caller.permissions, permission))) {
    throw new ApiError("FORBIDDEN", "You do not have permission to do that.");
  }
}

/**
 * Middleware: find out who is calling and put them on the context as `caller`.
 * `memberIdOf` is how each entry point reads the id: from the verified token on AWS, from a dev header locally.
 * Permissions come from the database here, never from the token, so a role change applies on the next request.
 * Hono middleware runs before the route handler; throwing stops the request and goes to `app.onError`.
 */
export function withCaller(deps: { prisma: PrismaClient; memberIdOf: (c: Context) => string | null }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const memberId = deps.memberIdOf(c);
    // Not a UUID: refuse before asking the database.
    if (!memberId || !z.uuid().safeParse(memberId).success) throw unauthenticated();
    c.set("caller", await loadCaller(deps.prisma, memberId));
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

/** The explicit mark for a route any signed-in member may call: it checks nothing beyond `withCaller`. */
export function signedInOnly(): MiddlewareHandler<AppEnv> {
  return async (_c, next) => {
    await next();
  };
}
