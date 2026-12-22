import { APP_SCOPES, hasPermission } from "@maple/schema";
import { describe, expect, it } from "vitest";
import { APP_ROUTES } from "../apps/routes.js";
import { AUTOMATION_ROUTES } from "../automations/routes.js";
import { RUNS_ROUTES } from "../automations/runs-routes.js";
import { CALENDAR_ROUTES } from "../calendar/routes.js";
import { CHAT_ROUTES } from "../chat/routes.js";
import { HOUSEHOLD_ROUTES } from "../household/routes.js";
import { MAILBOX_ROUTES } from "../mailboxes/routes.js";
import { TEAM_ROUTES } from "../team/app.js";
import { createApi, type ApiRoute } from "./api.js";
import { testIdentityOf } from "./test-identity.js";

/** Every route table there is. */
const ROUTES = [...TEAM_ROUTES, ...AUTOMATION_ROUTES, ...RUNS_ROUTES, ...CHAT_ROUTES, ...HOUSEHOLD_ROUTES, ...CALENDAR_ROUTES, ...APP_ROUTES, ...MAILBOX_ROUTES];

describe("createApi", () => {
  it("serves exactly the routes in its tables, each with a guard", () => {
    const app = createApi(ROUTES as never, { prisma: {} as never, identityOf: async () => null });
    const registered = new Set(app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`));
    expect([...registered].sort()).toEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort());
    // The only "ALL" entry is the withCaller middleware; an app.all(...) route would show up here.
    expect(app.routes.filter((r) => r.method === "ALL").map((r) => r.path)).toEqual(["/v1/*"]);
    for (const route of ROUTES) expect(route.guard === "signed-in" || route.guard.length > 0, route.path).toBe(true);
  });

  // A new route that an app could reach fails here until someone decides that it should.
  it("lets an app with every scope reach only the calendar, /v1/me and the household", () => {
    const reachable = ROUTES.filter((route) =>
      route.guard === "signed-in" ? route.apps : route.guard.every((permission) => hasPermission([...APP_SCOPES], permission)),
    );
    expect(reachable.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      "GET /v1/calendar/appointments",
      "GET /v1/calendar/appointments/:id",
      "GET /v1/calendar/people",
      "GET /v1/household",
      "GET /v1/me",
      "POST /v1/calendar/appointments",
      "PUT /v1/calendar/appointments/:id",
    ]);
  });

  it("refuses an app on a signed-in route unless it is marked, and never a person", async () => {
    const memberId = "01890a5d-ac96-774b-bcce-b302099a8057";
    const householdId = "01890a5d-ac96-774b-bcce-b302099a8058";
    // The rows `withCaller` reads: a person, and their grant for the app.
    const prisma = {
      member: { findUnique: async () => ({ id: memberId, householdId, displayName: "Parent A", removedAt: null, roles: [] }) },
      appGrant: {
        findFirst: async () => ({ scopes: [], lastUsedAt: null, memberId, app: { id: "app", name: "App", clientId: "client", householdId }, member: { householdId } }),
        updateMany: async () => ({ count: 1 }),
      },
    };
    const route = { method: "GET", guard: "signed-in", handler: (c) => c.text("reached") } satisfies Omit<ApiRoute<object>, "path">;
    const app = createApi<object>([{ ...route, path: "/v1/unmarked" }, { ...route, path: "/v1/marked", apps: true }], {
      prisma: prisma as never,
      identityOf: testIdentityOf,
    });
    const asPerson = { "x-test-member": memberId };
    const asApp = { ...asPerson, "x-test-app": "client" };

    const refused = await app.request("/v1/unmarked", { headers: asApp });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: { code: "FORBIDDEN", message: "Connected apps can't do that." } });
    expect((await app.request("/v1/marked", { headers: asApp })).status).toBe(200);
    expect((await app.request("/v1/unmarked", { headers: asPerson })).status).toBe(200);
    expect((await app.request("/v1/marked", { headers: asPerson })).status).toBe(200);
  });
});
