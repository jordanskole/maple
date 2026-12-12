import { findMember, type MemberWithRoles, type PrismaClient } from "@maple/prisma";
import { hasPermission, type Permission } from "@maple/schema";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import { ApiError } from "./errors.js";

/** The signed-in member, loaded from the database on every request. */
export type Caller = MemberWithRoles;

/** Tells Hono (and TypeScript) what `c.get("caller")` holds. */
export type AppEnv = { Variables: { caller: Caller } };

const unauthenticated = () => new ApiError("UNAUTHENTICATED", "Sign in to continue.");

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
    const member = await findMember(deps.prisma, memberId);
    if (!member || member.removedAt) throw unauthenticated();
    c.set("caller", member);
    await next();
  };
}

/** Middleware: the caller must hold every one of these permissions. Put it after `withCaller`. */
export function requirePermission(...permissions: Permission[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const caller = c.get("caller");
    for (const permission of permissions) {
      if (!hasPermission(caller.permissions, permission)) {
        throw new ApiError("FORBIDDEN", "You do not have permission to do that.");
      }
    }
    await next();
  };
}

/** The explicit mark for a route any signed-in member may call: it checks nothing beyond `withCaller`. */
export function signedInOnly(): MiddlewareHandler<AppEnv> {
  return async (_c, next) => {
    await next();
  };
}
