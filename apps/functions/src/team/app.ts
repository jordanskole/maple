import {
  AssignRolesRequestSchema,
  CreateMemberRequestSchema,
  MANAGE_PERMISSIONS,
  PERMISSIONS,
  RenameMemberRequestSchema,
  SetUpSignInRequestSchema,
  SetUsernameRequestSchema,
  type CredentialsResponse,
  type Permission,
} from "@maple/schema";
import { Hono, type Context, type Handler } from "hono";
import { readBody } from "../shared/body.js";
import { requirePermission, signedInOnly, withCaller, type AppEnv } from "../shared/caller.js";
import { ApiError, toErrorResponse } from "../shared/errors.js";
import {
  addMember,
  assignRoles,
  listHouseholdRoles,
  listTeam,
  removeMember,
  renameMember,
  resetMemberPassword,
  restoreMember,
  setMemberUsername,
  setUpSignIn,
  type TeamDeps,
} from "./members.js";

type TeamRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** Every permission the caller needs, or "signed-in" for a route any member may call. */
  guard: readonly Permission[] | "signed-in";
  handler: (c: Context<AppEnv>, deps: TeamDeps) => Response | Promise<Response>;
};

/** The `:id` in the path, as sent. The logic answers 404 for one that isn't a member id. */
const targetId = (c: Context<AppEnv>) => c.req.param("id") ?? "";

/** A response that carries a password: nothing on the way may keep a copy. */
function credentials(c: Context<AppEnv>, body: CredentialsResponse, status: 200 | 201): Response {
  c.header("Cache-Control", "no-store");
  return c.json(body, status);
}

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
  {
    method: "POST",
    path: "/v1/members",
    guard: MANAGE_PERMISSIONS.add,
    handler: async (c, deps) => {
      const input = await readBody(c, CreateMemberRequestSchema);
      return credentials(c, await addMember(deps, c.get("caller"), input), 201);
    },
  },
  {
    method: "POST",
    path: "/v1/members/:id/account",
    guard: MANAGE_PERMISSIONS["set-up-sign-in"],
    handler: async (c, deps) => {
      const input = await readBody(c, SetUpSignInRequestSchema);
      return credentials(c, await setUpSignIn(deps, c.get("caller"), targetId(c), input), 201);
    },
  },
  {
    method: "PATCH",
    path: "/v1/members/:id",
    guard: MANAGE_PERMISSIONS.rename,
    handler: async (c, deps) => {
      const { displayName } = await readBody(c, RenameMemberRequestSchema);
      return c.json(await renameMember(deps, c.get("caller"), targetId(c), displayName));
    },
  },
  {
    method: "PUT",
    path: "/v1/members/:id/username",
    guard: MANAGE_PERMISSIONS["set-username"],
    handler: async (c, deps) => {
      const { username } = await readBody(c, SetUsernameRequestSchema);
      return c.json(await setMemberUsername(deps, c.get("caller"), targetId(c), username));
    },
  },
  {
    method: "PUT",
    path: "/v1/members/:id/roles",
    guard: MANAGE_PERMISSIONS["assign-roles"],
    handler: async (c, deps) => {
      const { roleIds } = await readBody(c, AssignRolesRequestSchema);
      return c.json(await assignRoles(deps, c.get("caller"), targetId(c), roleIds));
    },
  },
  {
    method: "POST",
    path: "/v1/members/:id/password",
    guard: MANAGE_PERMISSIONS["reset-password"],
    handler: async (c, deps) => credentials(c, await resetMemberPassword(deps, c.get("caller"), targetId(c)), 200),
  },
  {
    method: "DELETE",
    path: "/v1/members/:id",
    guard: MANAGE_PERMISSIONS.remove,
    handler: async (c, deps) => c.json(await removeMember(deps, c.get("caller"), targetId(c))),
  },
  {
    method: "POST",
    path: "/v1/members/:id/restore",
    guard: MANAGE_PERMISSIONS.restore,
    handler: async (c, deps) => c.json(await restoreMember(deps, c.get("caller"), targetId(c))),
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
