import { PERMISSIONS, SaveAutomationRequestSchema, SetAutomationEnabledRequestSchema } from "@maple/schema";
import { targetId, type ApiRoute } from "../shared/api.js";
import { readBody } from "../shared/body.js";
import { findAutomation, listAutomations, runNow, saveAutomation, setEnabled, type AutomationDeps } from "./automations.js";

const READ = [PERMISSIONS.READ_AUTOMATION_HOUSEHOLD] as const;
const CREATE = [PERMISSIONS.CREATE_AUTOMATION_HOUSEHOLD] as const;

/** Every automations route but the run log's, which has its own Lambda (`runs-routes.ts`). */
export const AUTOMATION_ROUTES: ApiRoute<AutomationDeps>[] = [
  {
    method: "GET",
    path: "/v1/automations",
    guard: READ,
    handler: async (c, deps) => c.json(await listAutomations(deps, c.get("caller"))),
  },
  {
    method: "POST",
    path: "/v1/automations",
    guard: CREATE,
    handler: async (c, deps) => {
      const input = await readBody(c, SaveAutomationRequestSchema);
      return c.json(await saveAutomation(deps, c.get("caller"), input), 201);
    },
  },
  {
    method: "GET",
    path: "/v1/automations/:id",
    guard: READ,
    handler: async (c, deps) => c.json(await findAutomation(deps.prisma, c.get("caller"), targetId(c))),
  },
  {
    method: "PATCH",
    path: "/v1/automations/:id",
    guard: CREATE,
    handler: async (c, deps) => {
      const { enabled } = await readBody(c, SetAutomationEnabledRequestSchema);
      return c.json(await setEnabled(deps, c.get("caller"), targetId(c), enabled));
    },
  },
  {
    method: "POST",
    path: "/v1/automations/:id/runs",
    guard: CREATE,
    handler: async (c, deps) => {
      await runNow(deps, c.get("caller"), targetId(c));
      return c.json({}, 202);
    },
  },
];
