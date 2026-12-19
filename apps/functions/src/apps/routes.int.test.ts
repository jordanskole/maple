import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { memoryAppClientStore } from "@maple/identity/aws";
import { allowApp, createApp, createPrismaClient, findGrant, removeApp, type PrismaClient } from "@maple/prisma";
import {
  ApiErrorBodySchema,
  AppIdResponseSchema,
  AppListResponseSchema,
  AppRequestResponseSchema,
  APP_SCOPES,
  ConnectedAppSchema,
  ConnectedAppsResponseSchema,
  PERMISSIONS,
  RegisterAppResponseSchema,
  type ApiErrorCode,
} from "@maple/schema";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { testHouseholds } from "../automations/test-household.js";
import { createApi } from "../shared/api.js";
import { loadCaller } from "../shared/caller.js";
import { testIdentityOf } from "../shared/test-identity.js";
import { allowForCaller, removeHouseholdApp } from "./apps.js";
import { APP_ROUTES } from "./routes.js";

const READ = PERMISSIONS.READ_CALENDAR_HOUSEHOLD;
const CALLBACK = "http://localhost:8976/callback";
const INPUT = { name: "Planner", redirectUrls: [CALLBACK], scopes: [...APP_SCOPES] };
const NO_SUCH_APP = "There is no such app.";
const NAME_IN_USE = "An app with that name is already registered.";
const NOT_FINISHED = "The app can't be used any more, but removing it didn't finish. Try again.";

describe.skipIf(!process.env.DATABASE_URL)("the apps API (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);

  /** A household, the routes on an app client store of their own, and calls to them. */
  async function setUp({ client = prisma }: { client?: PrismaClient } = {}) {
    const home = await households.create();
    const appClients = memoryAppClientStore();
    const deps = { prisma: client, appClients };
    const api = createApi(APP_ROUTES, { ...deps, identityOf: testIdentityOf });
    const call = (as: string, method: string, path: string, { body, clientId }: { body?: object; clientId?: string } = {}) =>
      api.request(path, {
        method,
        headers: { "x-test-member": as, "content-type": "application/json", ...(clientId === undefined ? {} : { "x-test-app": clientId }) },
        body: body && JSON.stringify(body),
      });
    const register = (body: object = INPUT, as = home.parentId) => call(as, "POST", "/v1/apps", { body });
    const registered = async (body: object = INPUT) => RegisterAppResponseSchema.parse(await (await register(body)).json()).app;
    const list = async () => AppListResponseSchema.parse(await (await call(home.parentId, "GET", "/v1/apps")).json()).apps;
    const connected = async (as: string) =>
      ConnectedAppsResponseSchema.parse(await (await call(as, "GET", "/v1/apps/connected")).json()).apps;
    const ask = (as: string, clientId: string, redirectUri = CALLBACK) =>
      call(as, "GET", `/v1/apps/request?${new URLSearchParams({ clientId, redirectUri })}`);
    const allow = (as: string, id: string) => call(as, "PUT", `/v1/apps/${id}/grant`);
    const disconnect = (as: string, id: string) => call(as, "DELETE", `/v1/apps/${id}/grant`);
    const remove = (id: string, as = home.parentId) => call(as, "DELETE", `/v1/apps/${id}`);
    const rows = () => prisma.app.count({ where: { householdId: home.id } });
    return { home, appClients, deps, call, register, registered, list, connected, ask, allow, disconnect, remove, rows };
  }

  async function expectError(res: Response, status: number, code: ApiErrorCode, message?: string) {
    const text = await res.text();
    expect(res.status, text).toBe(status);
    const { error } = ApiErrorBodySchema.parse(JSON.parse(text));
    expect(error.code).toBe(code);
    if (message !== undefined) expect(error.message).toBe(message);
  }

  /** Everything written to any console method from here on, as one string. */
  function captureLogs() {
    const spies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    return () => inspect(spies.map((spy) => spy.mock.calls), { depth: null });
  }

  /** A client on which saving an app fails. */
  const unsavable = () =>
    prisma.$extends({ query: { app: { create: () => Promise.reject(new Error("The disk is full")) } } }) as never as PrismaClient;

  afterEach(() => void vi.restoreAllMocks());
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  describe("registering", () => {
    it("registers an app and answers with its secret once", async () => {
      const t = await setUp();
      const logged = captureLogs();
      const res = await t.register();
      expect(res.status).toBe(201);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const { app, clientSecret } = RegisterAppResponseSchema.parse(await res.json());
      expect(app).toMatchObject({ ...INPUT, registeredBy: "parent", people: 0 });
      expect(t.appClients.clientIds()).toEqual([app.clientId]);
      expect(clientSecret).not.toBe("");

      // The answer is exactly what the list shows, and neither the list nor the row holds the secret.
      expect(await t.list()).toEqual([app]);
      const listed = await (await t.call(t.home.parentId, "GET", "/v1/apps")).text();
      const row = inspect(await prisma.app.findUniqueOrThrow({ where: { id: app.id } }));
      expect(listed + row + logged()).not.toContain(clientSecret);
    });

    it("refuses a scope the caller doesn't hold, before asking Cognito", async () => {
      const t = await setUp();
      const create = vi.spyOn(t.appClients, "create");
      await prisma.role.updateMany({
        where: { householdId: t.home.id, name: "parent" },
        data: { permissions: [PERMISSIONS.CREATE_APP_HOUSEHOLD, READ] },
      });
      await expectError(await t.register(), 403, "FORBIDDEN", "You can't give an app permissions you don't have.");
      expect(create).not.toHaveBeenCalled();
      expect((await t.register({ ...INPUT, scopes: [READ] })).status).toBe(201);
    });

    it("refuses a name in use in this household, before asking Cognito", async () => {
      const t = await setUp();
      const app = await t.registered();
      await expectError(await t.register({ ...INPUT, name: "pLANNER" }), 409, "CONFLICT", NAME_IN_USE);
      expect(t.appClients.clientIds()).toEqual([app.clientId]);

      expect((await (await setUp()).register()).status).toBe(201); // another household may use it
      expect((await t.remove(app.id)).status).toBe(200);
      expect((await t.register()).status).toBe(201); // and so may this one, once the app is removed
    });

    it("lets one of two people registering one name at once succeed, and keeps no client for the other", async () => {
      // Hold each first save until both transactions have found the name free, so only their isolation can refuse one.
      let saving = 0;
      let release!: () => void;
      const bothChecked = new Promise<void>((resolve) => (release = resolve));
      const held = prisma.$extends({
        query: {
          app: {
            create: async ({ args, query }) => {
              saving += 1;
              if (saving === 2) release();
              await bothChecked;
              return query(args);
            },
          },
        },
      });
      const t = await setUp({ client: held as never as PrismaClient });
      const results = await Promise.all([t.register(), t.register()]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      await expectError(results.find((res) => res.status === 409)!, 409, "CONFLICT", NAME_IN_USE);
      expect(t.appClients.clientIds()).toEqual((await t.list()).map((app) => app.clientId));
      expect(await t.rows()).toBe(1);
      expect(saving).toBeGreaterThanOrEqual(2);
    });

    it("checks the caller again when it saves the row, and deletes the client if they lost the permission", async () => {
      const t = await setUp();
      const create = t.appClients.create;
      vi.spyOn(t.appClients, "create").mockImplementation(async (input) => {
        await prisma.memberRole.deleteMany({ where: { memberId: t.home.parentId } });
        return create(input);
      });
      await expectError(await t.register(), 403, "FORBIDDEN");
      expect(t.appClients.clientIds()).toEqual([]);
      expect(await t.rows()).toBe(0);
    });

    it("deletes the Cognito client when the row can't be saved, and logs no secret", async () => {
      const t = await setUp({ client: unsavable() });
      const create = vi.spyOn(t.appClients, "create");
      const logged = captureLogs();
      const res = await t.register();
      const { clientSecret } = await create.mock.results[0]!.value;
      expect(await res.clone().text()).not.toContain(clientSecret);
      await expectError(res, 500, "INTERNAL_ERROR", "Something went wrong.");
      expect(t.appClients.clientIds()).toEqual([]);
      expect(await t.rows()).toBe(0);
      expect(logged()).toContain("The disk is full");
      expect(logged()).not.toContain(clientSecret);
    });

    it("answers with the first failure when deleting the client fails too, and logs which client is left", async () => {
      const t = await setUp();
      const create = t.appClients.create;
      let left = { clientId: "", clientSecret: "" };
      vi.spyOn(t.appClients, "create").mockImplementation(async (input) => {
        left = await create(input);
        // Someone else takes the name meanwhile.
        await createApp(prisma, { householdId: t.home.id, ...INPUT, clientId: randomUUID(), createdById: t.home.parentId });
        return left;
      });
      vi.spyOn(t.appClients, "delete").mockRejectedValue(new Error("Cognito is down"));
      const logged = captureLogs();
      await expectError(await t.register(), 409, "CONFLICT", NAME_IN_USE);
      expect(logged()).toContain(left.clientId);
      expect(logged()).toContain("Cognito is down");
      expect(logged()).not.toContain(left.clientSecret);
    });

    it("saves nothing when Cognito can't make the client", async () => {
      const t = await setUp();
      vi.spyOn(t.appClients, "create").mockRejectedValue(new Error("Cognito is down"));
      captureLogs();
      await expectError(await t.register(), 500, "INTERNAL_ERROR", "Something went wrong.");
      expect(await t.rows()).toBe(0);
    });

    it("is a 400 for a redirect URL or scope an app can't have", async () => {
      const t = await setUp();
      await expectError(await t.register({ ...INPUT, redirectUrls: ["http://app.example/callback"] }), 400, "VALIDATION_ERROR");
      await expectError(await t.register({ ...INPUT, scopes: [PERMISSIONS.CREATE_APP_HOUSEHOLD] }), 400, "VALIDATION_ERROR");
      expect(t.appClients.clientIds()).toEqual([]);
    });
  });

  it("refuses listing, registering and removing to a kid", async () => {
    const t = await setUp();
    const app = await t.registered();
    await expectError(await t.call(t.home.kidId, "GET", "/v1/apps"), 403, "FORBIDDEN");
    await expectError(await t.register({ ...INPUT, name: "Other" }, t.home.kidId), 403, "FORBIDDEN");
    await expectError(await t.remove(app.id, t.home.kidId), 403, "FORBIDDEN");
    expect(await t.list()).toEqual([app]);
  });

  describe("removing", () => {
    it("cuts an app off even when Cognito fails, and removing it again finishes", async () => {
      const t = await setUp();
      const app = await t.registered();
      await t.allow(t.home.kidId, app.id);
      expect(await findGrant(prisma, app.clientId, t.home.kidId)).not.toBeNull();

      const broken = vi.spyOn(t.appClients, "delete").mockRejectedValue(new Error("Cognito is down"));
      const logged = captureLogs();
      await expectError(await t.remove(app.id), 500, "INTERNAL_ERROR", NOT_FINISHED);
      expect(logged()).toContain("Cognito is down");
      expect(await findGrant(prisma, app.clientId, t.home.kidId)).toBeNull();
      expect(await prisma.appGrant.count({ where: { appId: app.id } })).toBe(0);
      expect(await t.list()).toEqual([]);
      expect(t.appClients.clientIds()).toEqual([app.clientId]);

      broken.mockRestore();
      const again = await t.remove(app.id);
      expect(again.status).toBe(200);
      expect(AppIdResponseSchema.parse(await again.json())).toEqual({ id: app.id });
      expect(t.appClients.clientIds()).toEqual([]);
    });

    it("is a 404 for an unknown id, a malformed one and another household's app, which is left alone", async () => {
      const t = await setUp();
      const other = await setUp();
      const theirs = await other.registered();
      const remove = vi.spyOn(t.appClients, "delete");
      for (const id of [randomUUID(), "connected", theirs.id]) await expectError(await t.remove(id), 404, "NOT_FOUND", NO_SUCH_APP);
      expect(remove).not.toHaveBeenCalled();
      expect(await other.list()).toEqual([theirs]);
    });

    it("checks the caller again when it writes", async () => {
      const t = await setUp();
      const app = await t.registered();
      const caller = await loadCaller(prisma, { memberId: t.home.parentId, clientId: null });
      await prisma.memberRole.deleteMany({ where: { memberId: t.home.parentId } });
      await expect(removeHouseholdApp(t.deps, caller, app.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(t.appClients.clientIds()).toEqual([app.clientId]);
      expect(await prisma.app.count({ where: { id: app.id, removedAt: null } })).toBe(1);
    });
  });

  describe("what an app asks for", () => {
    it("shows only the scopes the person holds", async () => {
      const t = await setUp();
      const app = await t.registered();
      const asked = async (as: string) => AppRequestResponseSchema.parse(await (await t.ask(as, app.clientId)).json());
      expect(await asked(t.home.kidId)).toEqual({ id: app.id, name: "Planner", scopes: [READ] });
      expect((await asked(t.home.parentId)).scopes).toEqual([...APP_SCOPES]);
      await prisma.memberRole.deleteMany({ where: { memberId: t.home.kidId } });
      expect((await asked(t.home.kidId)).scopes).toEqual([]);
    });

    it("is a 404 for an unknown, missing, removed or other household's app, whatever the address", async () => {
      const t = await setUp();
      const theirs = await (await setUp()).registered();
      const app = await t.registered();
      await t.remove(app.id);
      for (const clientId of ["nobody", "", theirs.clientId, app.clientId]) {
        for (const address of [CALLBACK, "https://elsewhere.example/"]) {
          await expectError(await t.ask(t.home.parentId, clientId, address), 404, "NOT_FOUND", NO_SUCH_APP);
        }
      }
      await expectError(await t.call(t.home.parentId, "GET", "/v1/apps/request"), 404, "NOT_FOUND", NO_SUCH_APP);
    });

    it("is a 400 unless the address is exactly one that is registered", async () => {
      const t = await setUp();
      const second = "https://app.example/back?from=maple&x=1";
      const app = await t.registered({ ...INPUT, redirectUrls: [CALLBACK, second] });
      expect((await t.ask(t.home.kidId, app.clientId, second)).status).toBe(200);
      const message = "This app didn't give an address it's registered with.";
      for (const address of ["", `${CALLBACK}/`, `${CALLBACK}?x=1`, CALLBACK.toUpperCase(), CALLBACK.slice(0, -1), "https://app.example/back"]) {
        await expectError(await t.ask(t.home.kidId, app.clientId, address), 400, "VALIDATION_ERROR", message);
      }
      await expectError(await t.call(t.home.kidId, "GET", `/v1/apps/request?clientId=${app.clientId}`), 400, "VALIDATION_ERROR", message);
    });
  });

  describe("allowing", () => {
    it("stores every registered scope in the grant", async () => {
      const t = await setUp();
      const app = await t.registered();
      const res = await t.allow(t.home.kidId, app.id); // a kid holds only one of the two
      expect(res.status).toBe(200);
      const allowed = ConnectedAppSchema.parse(await res.json());
      expect(allowed).toMatchObject({ id: app.id, name: "Planner", scopes: [READ], lastUsedAt: null });
      expect(await t.connected(t.home.kidId)).toEqual([allowed]);
      expect((await findGrant(prisma, app.clientId, t.home.kidId))?.scopes).toEqual([...APP_SCOPES]);
    });

    it("succeeds again, and twice at once, and keeps one grant", async () => {
      const t = await setUp();
      const app = await t.registered();
      const both = await Promise.all([t.allow(t.home.kidId, app.id), t.allow(t.home.kidId, app.id)]);
      expect(both.map((res) => res.status)).toEqual([200, 200]);
      expect((await t.allow(t.home.kidId, app.id)).status).toBe(200);
      expect((await t.list())[0]?.people).toBe(1);
    });

    it("is a 403 for someone with none of the app's scopes", async () => {
      const t = await setUp();
      const app = await t.registered({ ...INPUT, scopes: [PERMISSIONS.UPDATE_CALENDAR_HOUSEHOLD] });
      await expectError(await t.allow(t.home.kidId, app.id), 403, "FORBIDDEN", "You don't have any of the permissions this app asks for.");
      expect(await t.connected(t.home.kidId)).toEqual([]);
    });

    it("is a 404 for an unknown, malformed, removed or other household's app", async () => {
      const t = await setUp();
      const theirs = await (await setUp()).registered();
      const app = await t.registered();
      await t.remove(app.id);
      for (const id of [randomUUID(), "request", theirs.id, app.id]) {
        await expectError(await t.allow(t.home.parentId, id), 404, "NOT_FOUND", NO_SUCH_APP);
      }
      expect(await prisma.appGrant.count({ where: { memberId: t.home.parentId } })).toBe(0);
    });

    it("checks the caller again when it writes", async () => {
      const t = await setUp();
      const app = await t.registered();
      const caller = await loadCaller(prisma, { memberId: t.home.kidId, clientId: null });
      await prisma.member.update({ where: { id: t.home.kidId }, data: { removedAt: new Date() } });
      await expect(allowForCaller(t.deps, caller, app.id)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      expect(await prisma.appGrant.count({ where: { appId: app.id } })).toBe(0);
    });
  });

  it("lists a person's own connected apps and nobody else's", async () => {
    const t = await setUp();
    const planner = await t.registered();
    const other = await t.registered({ ...INPUT, name: "Other" });
    await t.allow(t.home.kidId, planner.id);
    await t.allow(t.home.parentId, other.id);
    expect((await t.connected(t.home.kidId)).map((app) => app.id)).toEqual([planner.id]);
    expect((await t.connected(t.home.parentId)).map((app) => app.id)).toEqual([other.id]);
  });

  it("shows what a connected app can do for this person now", async () => {
    const t = await setUp();
    const app = await t.registered();
    for (const id of [t.home.kidId, t.home.parentId]) await t.allow(id, app.id);
    const scopes = async (as: string) => (await t.connected(as)).map((connected) => connected.scopes);
    expect(await scopes(t.home.kidId)).toEqual([[READ]]);
    expect(await scopes(t.home.parentId)).toEqual([[...APP_SCOPES]]);
    // Still listed with nothing left to do, so it can be disconnected.
    await prisma.memberRole.deleteMany({ where: { memberId: t.home.kidId } });
    expect(await scopes(t.home.kidId)).toEqual([[]]);
  });

  describe("disconnecting", () => {
    it("ends the caller's own grant only, and is fine when there is none", async () => {
      const t = await setUp();
      const app = await t.registered();
      for (const id of [t.home.kidId, t.home.parentId]) await t.allow(id, app.id);
      for (let time = 0; time < 2; time += 1) {
        const res = await t.disconnect(t.home.kidId, app.id);
        expect(res.status).toBe(200);
        expect(AppIdResponseSchema.parse(await res.json())).toEqual({ id: app.id });
      }
      expect(await findGrant(prisma, app.clientId, t.home.kidId)).toBeNull();
      expect(await findGrant(prisma, app.clientId, t.home.parentId)).not.toBeNull();
    });

    it("works for a removed app, and is a 404 for an unknown or other household's one", async () => {
      const t = await setUp();
      const app = await t.registered();
      await prisma.$transaction((tx) => removeApp(tx, app.id));
      await allowApp(prisma, { appId: app.id, memberId: t.home.kidId, scopes: app.scopes }); // a grant left behind
      expect((await t.disconnect(t.home.kidId, app.id)).status).toBe(200);
      expect(await prisma.appGrant.count({ where: { appId: app.id } })).toBe(0);

      const theirs = await (await setUp()).registered();
      for (const id of [randomUUID(), "request", theirs.id]) {
        await expectError(await t.disconnect(t.home.kidId, id), 404, "NOT_FOUND", NO_SUCH_APP);
      }
    });
  });

  it("refuses every one of these routes to an app", async () => {
    const t = await setUp();
    const { id, clientId } = await t.registered();
    await t.allow(t.home.parentId, id);
    const calls: [method: string, path: string, body?: object][] = [
      ["GET", "/v1/apps"],
      ["POST", "/v1/apps", { ...INPUT, name: "Other" }],
      ["DELETE", `/v1/apps/${id}`],
      ["GET", "/v1/apps/connected"],
      ["GET", `/v1/apps/request?${new URLSearchParams({ clientId, redirectUri: CALLBACK })}`],
      ["PUT", `/v1/apps/${id}/grant`],
      ["DELETE", `/v1/apps/${id}/grant`],
    ];
    expect(calls).toHaveLength(APP_ROUTES.length);
    for (const [method, path, body] of calls) {
      await expectError(await t.call(t.home.parentId, method, path, { body, clientId }), 403, "FORBIDDEN");
    }
    // Nothing happened: the app is still registered and still allowed.
    expect((await t.list()).map((app) => [app.id, app.people])).toEqual([[id, 1]]);
  });
});
