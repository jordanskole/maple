import type { TokenIdentity } from "@maple/identity/aws";
import type { PrismaClient } from "@maple/prisma";
import type { Permission } from "@maple/schema";
import { Hono, type Context, type Handler } from "hono";
import { requirePermission, signedInOnly, withCaller, type AppEnv } from "./caller.js";
import { ApiError, toErrorResponse } from "./errors.js";

/** One route, and who may call it. `D` is what its handler needs. */
export type ApiRoute<D> = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  handler: (c: Context<AppEnv>, deps: D) => Response | Promise<Response>;
} & RouteGuard;

type RouteGuard =
  /** Every permission the caller needs. A connected app is held to the same list, so it has no mark. */
  | { guard: readonly Permission[]; apps?: never }
  /** Any member may call it. Connected apps are refused unless `apps` is set. */
  | { guard: "signed-in"; apps?: true };

/** The `:id` in the path, as sent. The logic answers 404 for one that isn't an id. */
export const targetId = (c: Context<AppEnv>) => c.req.param("id") ?? "";

/**
 * An app serving these routes. It is the only code that registers routes, so a route cannot be added without
 * saying who may call it. `identityOf` is how the entry point learns who is calling.
 */
export function createApi<D>(
  routes: readonly ApiRoute<D>[],
  deps: D & { prisma: PrismaClient; identityOf: (c: Context) => Promise<TokenIdentity | null> },
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Any error thrown by a middleware or handler lands here and leaves in the one error shape.
  app.onError((error, c) => {
    const { status, body } = toErrorResponse(error, { method: c.req.method, path: c.req.path });
    return c.json(body, status);
  });
  // A path no route matches.
  app.notFound((c) => {
    const { status, body } = toErrorResponse(new ApiError("NOT_FOUND", "There is nothing at that address."));
    return c.json(body, status);
  });

  // Runs first for every /v1 request: sets `caller`, or answers 401.
  app.use("/v1/*", withCaller(deps));

  for (const route of routes) {
    const guard = route.guard === "signed-in" ? signedInOnly({ apps: route.apps === true }) : requirePermission(...route.guard);
    // Handlers listed after the path run in order; each guard must call next() for the handler to run.
    const handler: Handler<AppEnv> = (c) => route.handler(c, deps);
    app.on(route.method, route.path, guard, handler);
  }
  return app;
}
