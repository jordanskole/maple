import { PERMISSIONS, RegisterAppRequestSchema } from "@maple/schema";
import { targetId, type ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import {
  allowForCaller,
  disconnectForCaller,
  listCallersApps,
  listHouseholdApps,
  readAppRequest,
  registerApp,
  removeHouseholdApp,
  type AppsDeps,
} from "./apps.js";

/** Connected apps. No app may call any of these, so the `"signed-in"` ones have no `apps` mark. */
export const APP_ROUTES: ApiRoute<AppsDeps>[] = [
  {
    method: "GET",
    path: "/v1/apps",
    guard: [PERMISSIONS.READ_APP_HOUSEHOLD],
    handler: async (c, deps) => c.json(await listHouseholdApps(deps, c.get("caller"))),
  },
  {
    method: "POST",
    path: "/v1/apps",
    guard: [PERMISSIONS.CREATE_APP_HOUSEHOLD],
    handler: async (c, deps) => {
      const input = await readBody(c, RegisterAppRequestSchema);
      const registered = await registerApp(deps, c.get("caller"), input);
      // It carries the client secret: nothing on the way may keep a copy.
      c.header("Cache-Control", "no-store");
      return c.json(registered, 201);
    },
  },
  {
    method: "DELETE",
    path: "/v1/apps/:id",
    guard: [PERMISSIONS.REMOVE_APP_HOUSEHOLD],
    handler: async (c, deps) => c.json(await removeHouseholdApp(deps, c.get("caller"), targetId(c))),
  },
  {
    method: "GET",
    path: "/v1/apps/connected",
    guard: "signed-in",
    handler: async (c, deps) => c.json(await listCallersApps(deps, c.get("caller"))),
  },
  {
    method: "GET",
    path: "/v1/apps/request",
    guard: "signed-in",
    handler: async (c, deps) => {
      // A missing one matches no app, or no registered address.
      const asked = { clientId: c.req.query("clientId") ?? "", redirectUri: c.req.query("redirectUri") ?? "" };
      return c.json(await readAppRequest(deps, c.get("caller"), asked));
    },
  },
  {
    method: "PUT",
    path: "/v1/apps/:id/grant",
    guard: "signed-in",
    handler: async (c, deps) => c.json(await allowForCaller(deps, c.get("caller"), targetId(c))),
  },
  {
    method: "DELETE",
    path: "/v1/apps/:id/grant",
    guard: "signed-in",
    handler: async (c, deps) => c.json(await disconnectForCaller(deps, c.get("caller"), targetId(c))),
  },
];
