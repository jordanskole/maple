import { describe, expect, it } from "vitest";
import { AUTOMATION_ROUTES } from "../automations/routes.js";
import { RUNS_ROUTES } from "../automations/runs-routes.js";
import { CALENDAR_ROUTES } from "../calendar/routes.js";
import { HOUSEHOLD_ROUTES } from "../household/routes.js";
import { TEAM_ROUTES } from "../team/app.js";
import { createApi } from "./api.js";

describe("createApi", () => {
  it("serves exactly the routes in its tables, each with a guard", () => {
    const routes = [...TEAM_ROUTES, ...AUTOMATION_ROUTES, ...RUNS_ROUTES, ...HOUSEHOLD_ROUTES, ...CALENDAR_ROUTES];
    const app = createApi(routes as never, { prisma: {} as never, memberIdOf: () => null });
    const registered = new Set(app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`));
    expect([...registered].sort()).toEqual(routes.map((r) => `${r.method} ${r.path}`).sort());
    // The only "ALL" entry is the withCaller middleware; an app.all(...) route would show up here.
    expect(app.routes.filter((r) => r.method === "ALL").map((r) => r.path)).toEqual(["/v1/*"]);
    for (const route of routes) expect(route.guard === "signed-in" || route.guard.length > 0, route.path).toBe(true);
  });
});
