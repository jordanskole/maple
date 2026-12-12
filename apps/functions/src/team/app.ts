import { PERMISSIONS, type Permission } from "@maple/schema";
import { Hono, type Context, type Handler } from "hono";
import { requirePermission, signedInOnly, withCaller, type AppEnv } from "../shared/caller.js";
import { ApiError, toErrorResponse } from "../shared/errors.js";
import { listHouseholdRoles, listTeam, type TeamDeps } from "./members.js";

type TeamRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** Every permission the caller needs, or "signed-in" for a route any member may call. */
  guard: Permission[] | "signed-in";
  handler: (c: Context<AppEnv>, deps: TeamDeps) => Response | Promise<Response>;
};

/**
 * Every route of the team API. Each one names its guard here, and `createTeamApp` is the only code that registers
 * routes, so a route cannot be added without saying who may call it.
 */
export const TEAM_ROUTES: TeamRoute[] = [
  {
    method: "GET",
    path: "/v1/me",
    guard: "signed-in",
    handler: (c) => {
      const caller = c.get("caller");
      return c.json({
        memberId: caller.id,
        householdId: caller.householdId,
        displayName: caller.displayName,
        roleNames: caller.roles.map((role) => role.name),
        permissions: caller.permissions,
      });
    },
  },
  {
    method: "GET",
    path: "/v1/members",
    guard: [PERMISSIONS.READ_MEMBER_HOUSEHOLD],
    handler: async (c, deps) => c.json(await listTeam(deps, c.get("caller"))),
  },
  {
    method: "GET",
    path: "/v1/roles",
    guard: [PERMISSIONS.READ_MEMBER_HOUSEHOLD],
    handler: async (c, deps) => c.json(await listHouseholdRoles(deps, c.get("caller"))),
  },
];

export function createTeamApp(deps: TeamDeps & { memberIdOf: (c: Context) => string | null }): Hono<AppEnv> {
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

  for (const route of TEAM_ROUTES) {
    const guard = route.guard === "signed-in" ? signedInOnly() : requirePermission(...route.guard);
    // Handlers listed after the path run in order; each guard must call next() for the handler to run.
    const handler: Handler<AppEnv> = (c) => route.handler(c, deps);
    app.on(route.method, route.path, guard, handler);
  }
  return app;
}
