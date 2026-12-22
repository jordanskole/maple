import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { localFileStore } from "@maple/datasets";
import { memoryAccountStore, memoryLinkStore } from "@maple/identity/aws";
import { allowApp, createApp, createPrismaClient, disconnectApp, removeApp, serializable, type PrismaClient } from "@maple/prisma";
import { ApiErrorBodySchema, APP_SCOPES, MeSchema, PERMISSIONS } from "@maple/schema";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { testHouseholds } from "../automations/test-household.js";
import { CALENDAR_ROUTES, type CalendarDeps } from "../calendar/routes.js";
import { CHAT_ROUTES } from "../chat/routes.js";
import { HOUSEHOLD_ROUTES } from "../household/routes.js";
import { memorySecrets } from "../mailboxes/test-secrets.js";
import { TEAM_ROUTES } from "../team/app.js";
import { renameMember, type TeamDeps } from "../team/members.js";
import { createApi } from "./api.js";
import { identityOfCaller, loadCaller } from "./caller.js";
import { testIdentityOf } from "./test-identity.js";

const READ = PERMISSIONS.READ_CALENDAR_HOUSEHOLD;
const APPOINTMENTS = "/v1/calendar/appointments?from=2026-12-18&to=2026-12-18";
const DENTIST = {
  title: "Dentist",
  description: null,
  location: null,
  url: null,
  timing: { kind: "timed", start: "2026-12-18T15:30", end: "2026-12-18T16:30", timeZone: "America/Detroit" },
  status: "confirmed",
  memberIds: [],
  extensions: {},
};

describe.skipIf(!process.env.DATABASE_URL)("a caller that is an app (local Postgres)", () => {
  const prisma = createPrismaClient();
  const households = testHouseholds(prisma);
  const accounts = { store: memoryAccountStore(), links: memoryLinkStore(), generatePassword: () => "Pw-for-tests-1" };

  const apiOn = (client: PrismaClient) =>
    createApi<TeamDeps & CalendarDeps & Parameters<(typeof CHAT_ROUTES)[number]["handler"]>[1]>(
      [...TEAM_ROUTES, ...HOUSEHOLD_ROUTES, ...CALENDAR_ROUTES, ...CHAT_ROUTES],
      // Nothing here may reach the store, so it points nowhere.
      { prisma: client, accounts, secrets: memorySecrets().store, store: localFileStore("/nowhere"), identityOf: testIdentityOf },
    );
  const api = apiOn(prisma);

  /** A household whose parent and kid have both allowed an app with every scope. */
  async function connected() {
    const home = await households.create();
    const clientId = `client-${randomUUID()}`;
    const app = await createApp(prisma, {
      householdId: home.id,
      name: "Biscuit's calendar",
      clientId,
      redirectUrls: ["https://app.example/callback"],
      scopes: [...APP_SCOPES],
      createdById: home.parentId,
    });
    for (const memberId of [home.parentId, home.kidId]) await allowApp(prisma, { appId: app.id, memberId, scopes: app.scopes });

    const call = (memberId: string, path: string, { method = "GET", body, on = api }: { method?: string; body?: object; on?: typeof api } = {}) =>
      on.request(path, {
        method,
        headers: { "x-test-member": memberId, "x-test-app": clientId, "content-type": "application/json" },
        body: body && JSON.stringify(body),
      });
    const lastUsed = async () =>
      (await prisma.appGrant.findUniqueOrThrow({ where: { appId_memberId: { appId: app.id, memberId: home.parentId } } })).lastUsedAt;
    return { home, app, clientId, call, lastUsed };
  }

  const errorOf = async (res: Response) => ApiErrorBodySchema.parse(await res.json()).error;
  const status = async (res: Response | Promise<Response>) => (await res).status;

  afterEach(() => void vi.restoreAllMocks());
  afterAll(async () => {
    await households.cleanUp();
    await prisma.$disconnect();
  });

  it("acts for a kid with only what the kid holds", async () => {
    const { home, call } = await connected();
    expect(await status(call(home.kidId, APPOINTMENTS))).toBe(200);
    expect(await status(call(home.kidId, "/v1/calendar/appointments", { method: "POST", body: DENTIST }))).toBe(403);
    expect(await status(call(home.parentId, "/v1/calendar/appointments", { method: "POST", body: DENTIST }))).toBe(201);
  });

  it("gets only the scopes the person allowed, whatever the person holds", async () => {
    const { home, app, call } = await connected();
    await allowApp(prisma, { appId: app.id, memberId: home.parentId, scopes: [READ] });
    expect(await status(call(home.parentId, APPOINTMENTS))).toBe(200);
    expect(await status(call(home.parentId, "/v1/calendar/appointments", { method: "POST", body: DENTIST }))).toBe(403);
    expect(await status(call(home.parentId, "/v1/members"))).toBe(403);
  });

  it("loses a permission on the next request when the person does", async () => {
    const { home, call } = await connected();
    expect(await status(call(home.parentId, APPOINTMENTS))).toBe(200);
    await prisma.memberRole.deleteMany({ where: { memberId: home.parentId } });
    expect(await status(call(home.parentId, APPOINTMENTS))).toBe(403);
  });

  it("is a 401 once disconnected, once the app is removed, and once the person is", async () => {
    const { home, app, call } = await connected();
    await disconnectApp(prisma, app.id, home.kidId);
    expect(await status(call(home.kidId, "/v1/me"))).toBe(401);
    expect(await status(call(home.parentId, "/v1/me"))).toBe(200);

    await prisma.member.update({ where: { id: home.parentId }, data: { removedAt: new Date() } });
    expect(await status(call(home.parentId, "/v1/me"))).toBe(401);
    await prisma.member.update({ where: { id: home.parentId }, data: { removedAt: null } });
    expect(await status(call(home.parentId, "/v1/me"))).toBe(200);

    await prisma.$transaction((tx) => removeApp(tx, app.id));
    expect(await status(call(home.parentId, "/v1/me"))).toBe(401);
  });

  it("is a 401 with an empty client id: that is not the web app", async () => {
    const { home } = await connected();
    expect(await status(api.request("/v1/me", { headers: { "x-test-member": home.parentId, "x-test-app": "" } }))).toBe(401);
  });

  it("is refused a signed-in route that isn't marked for apps", async () => {
    const { home, call } = await connected();
    const res = await call(home.parentId, "/v1/chat/sync", { method: "POST", body: { after: null } });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toEqual({ code: "FORBIDDEN", message: "Connected apps can't do that." });
    expect(await status(call(home.parentId, "/v1/household"))).toBe(200);
  });

  it("gets its narrowed permissions from /v1/me, and not the person's roles", async () => {
    const { home, call } = await connected();
    const me = async (memberId: string) => MeSchema.parse(await (await call(memberId, "/v1/me")).json());
    expect(await me(home.kidId)).toMatchObject({ permissions: [READ], roleNames: [] });
    expect(await me(home.parentId)).toMatchObject({ permissions: [...APP_SCOPES], roleNames: [] });
  });

  it("keeps the app when a write loads the caller again", async () => {
    const { home, app, clientId } = await connected();
    const caller = await loadCaller(prisma, { memberId: home.parentId, clientId });
    const again = () => serializable(prisma, (tx) => loadCaller(tx, identityOfCaller(caller)));
    expect(await again()).toMatchObject({ app: { id: app.id, name: app.name, clientId }, permissions: [...APP_SCOPES] });
    // The parent may rename the kid; the app acting for them may not, though only the write's own check says so here.
    await expect(renameMember({ prisma, accounts, secrets: memorySecrets().store }, caller, home.kidId, "New name")).rejects.toMatchObject({ code: "FORBIDDEN" });

    await disconnectApp(prisma, app.id, home.parentId);
    await expect(again()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("leaves a person calling for themselves as they were", async () => {
    const { home } = await connected();
    const caller = await loadCaller(prisma, { memberId: home.parentId, clientId: null });
    expect(caller.app).toBeNull();
    expect(caller.permissions).toContain(PERMISSIONS.UPDATE_MEMBER_HOUSEHOLD);
    expect(identityOfCaller(caller)).toEqual({ memberId: home.parentId, clientId: null });
  });

  it("records when it was last used, and still answers if that write fails", async () => {
    const { home, app, call, lastUsed } = await connected();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = prisma.$extends({ query: { appGrant: { updateMany: () => Promise.reject(new Error("The disk is full")) } } });
    expect(await status(call(home.parentId, "/v1/me", { on: apiOn(broken as never) }))).toBe(200);
    expect(await lastUsed()).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    const line = inspect(log.mock.calls[0], { depth: null });
    expect(line).toContain(app.id);
    expect(line).toContain("The disk is full");
    expect(line).not.toContain(app.name);

    const before = Date.now();
    expect(await status(call(home.parentId, "/v1/me"))).toBe(200);
    expect((await lastUsed())!.getTime()).toBeGreaterThanOrEqual(before);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
