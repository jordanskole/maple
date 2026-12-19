import {
  AssignRolesRequestSchema,
  CreateMemberRequestSchema,
  MANAGE_PERMISSIONS,
  PERMISSIONS,
  RenameMemberRequestSchema,
  SetUpSignInRequestSchema,
  SetUsernameRequestSchema,
  type CredentialsResponse,
} from "@maple/schema";
import type { Context } from "hono";
import { targetId, type ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import type { AppEnv } from "../shared/caller.js";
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

/** A response that carries a password: nothing on the way may keep a copy. */
function credentials(c: Context<AppEnv>, body: CredentialsResponse, status: 200 | 201): Response {
  c.header("Cache-Control", "no-store");
  return c.json(body, status);
}

/** Every route of the team API, each with its guard. `createApi` serves them. */
export const TEAM_ROUTES: ApiRoute<TeamDeps>[] = [
  {
    method: "GET",
    path: "/v1/me",
    guard: "signed-in",
    apps: true,
    handler: (c) => {
      const caller = c.get("caller");
      return c.json({
        memberId: caller.id,
        householdId: caller.householdId,
        displayName: caller.displayName,
        // An app learns what it may do, not which roles the person has.
        roleNames: caller.app ? [] : caller.roles.map((role) => role.name),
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
