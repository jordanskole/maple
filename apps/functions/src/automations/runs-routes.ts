import { PERMISSIONS } from "@maple/schema";
import { targetId, type ApiRoute } from "../shared/api.js";
import { listRuns, type RunsDeps } from "./runs.js";

/** Apart from `AUTOMATION_ROUTES`: reading the log takes DuckDB, so it has a Lambda of its own. */
export const RUNS_ROUTES: ApiRoute<RunsDeps>[] = [
  {
    method: "GET",
    path: "/v1/automations/:id/runs",
    guard: [PERMISSIONS.READ_AUTOMATION_HOUSEHOLD],
    handler: async (c, deps) => c.json(await listRuns(deps, c.get("caller"), targetId(c))),
  },
];
