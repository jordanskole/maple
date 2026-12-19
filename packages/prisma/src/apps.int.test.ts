import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  allowApp,
  appNameTaken,
  createApp,
  disconnectAllApps,
  disconnectApp,
  findApp,
  findAppByClientId,
  findGrant,
  listApps,
  listConnectedApps,
  removeApp,
  touchGrant,
} from "./apps.js";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles } from "./members.js";

describe.skipIf(!process.env.DATABASE_URL)("apps (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  type Household = { id: string; parentId: string; kidId: string };

  async function newHousehold(): Promise<Household> {
    const household = await prisma.household.create({ data: { name: `Test household ${randomUUID()}`, timeZone: "America/Detroit" } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    const roles = await prisma.role.findMany({ where: { householdId: household.id } });
    const roleId = (name: string) => roles.find((role) => role.name === name)!.id;
    const parent = await createMember(prisma, { householdId: household.id, displayName: "Parent A", roleIds: [roleId("parent")] });
    const kid = await createMember(prisma, { householdId: household.id, displayName: "Kid 1", roleIds: [roleId("kid")] });
    return { id: household.id, parentId: parent.id, kidId: kid.id };
  }

  const register = (h: Household, name = "Hearth") =>
    createApp(prisma, {
      householdId: h.id,
      name,
      clientId: `client-${randomUUID()}`,
      redirectUrls: ["https://hearth.example/callback"],
      scopes: ["read:calendar@household"],
      createdById: h.parentId,
    });

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.app.count();
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.appGrant.deleteMany({ where: { app: where } });
    await prisma.app.deleteMany({ where });
    await prisma.room.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("registers an app and finds it by id and by client id", async () => {
    const h = await newHousehold();
    const app = await register(h);
    expect(app).toEqual({
      id: expect.any(String),
      householdId: h.id,
      name: "Hearth",
      clientId: app.clientId,
      redirectUrls: ["https://hearth.example/callback"],
      scopes: ["read:calendar@household"],
      createdAt: expect.any(Date),
      removedAt: null,
    });
    expect(await findApp(prisma, h.id, app.id)).toEqual(app);
    expect(await findAppByClientId(prisma, app.clientId)).toEqual(app);
    expect(await findAppByClientId(prisma, "nobody")).toBeNull();
  });

  it("answers null, not a database error, for a malformed id or another household's app", async () => {
    const h = await newHousehold();
    const other = await newHousehold();
    const app = await register(h);
    expect(await findApp(prisma, h.id, "not-a-uuid")).toBeNull();
    expect(await findApp(prisma, other.id, app.id)).toBeNull();
  });

  it("finds a grant only while everything holds", async () => {
    const h = await newHousehold();
    const grantFor = async (setup: (appId: string) => Promise<void>) => {
      const app = await register(h, `App ${randomUUID()}`);
      expect(await findGrant(prisma, app.clientId, h.kidId)).toBeNull();
      await allowApp(prisma, { appId: app.id, memberId: h.kidId, scopes: app.scopes });
      expect(await findGrant(prisma, app.clientId, h.kidId)).toEqual({
        app: { id: app.id, name: app.name, clientId: app.clientId },
        memberId: h.kidId,
        scopes: ["read:calendar@household"],
        lastUsedAt: null,
      });
      await setup(app.id);
      return findGrant(prisma, app.clientId, h.kidId);
    };

    expect(await grantFor((appId) => disconnectApp(prisma, appId, h.kidId))).toBeNull();
    expect(await grantFor((appId) => prisma.$transaction((tx) => removeApp(tx, appId)))).toBeNull();
    expect(await grantFor(() => disconnectAllApps(prisma, h.kidId))).toBeNull();
    // Removed with the grant row still there: findGrant's own filter, not removeApp's cleanup.
    expect(
      await grantFor(async (appId) => {
        await prisma.app.update({ where: { id: appId }, data: { removedAt: new Date() } });
        expect(await prisma.appGrant.count({ where: { appId } })).toBe(1);
        expect(await listConnectedApps(prisma, h.kidId)).toEqual([]);
      }),
    ).toBeNull();
    // Last, because it removes the kid.
    expect(
      await grantFor(async () => {
        await prisma.member.update({ where: { id: h.kidId }, data: { removedAt: new Date() } });
      }),
    ).toBeNull();
  });

  it("never finds a grant across households", async () => {
    const h = await newHousehold();
    const other = await newHousehold();
    const app = await register(h);
    // Forced past the API's checks, which would refuse it.
    await allowApp(prisma, { appId: app.id, memberId: other.kidId, scopes: app.scopes });
    expect(await findGrant(prisma, app.clientId, other.kidId)).toBeNull();
  });

  it("allows twice and keeps one grant, with the latest scopes", async () => {
    const h = await newHousehold();
    const app = await register(h);
    await allowApp(prisma, { appId: app.id, memberId: h.kidId, scopes: ["read:calendar@household"] });
    await allowApp(prisma, { appId: app.id, memberId: h.kidId, scopes: ["read:calendar@household", "update:calendar@household"] });
    expect(await prisma.appGrant.count({ where: { appId: app.id } })).toBe(1);
    expect((await findGrant(prisma, app.clientId, h.kidId))?.scopes).toEqual(["read:calendar@household", "update:calendar@household"]);
  });

  it("disconnects without complaint when there is no grant", async () => {
    const h = await newHousehold();
    const app = await register(h);
    await expect(disconnectApp(prisma, app.id, h.kidId)).resolves.toBeUndefined();
    await expect(disconnectAllApps(prisma, h.kidId)).resolves.toBeUndefined();
  });

  it("keeps a removed app's row and first removal date, and drops its grants", async () => {
    const h = await newHousehold();
    const app = await register(h);
    await allowApp(prisma, { appId: app.id, memberId: h.kidId, scopes: app.scopes });
    await prisma.$transaction((tx) => removeApp(tx, app.id));
    const first = (await findApp(prisma, h.id, app.id))!;
    expect(first.removedAt).toBeInstanceOf(Date);
    expect(await prisma.appGrant.count({ where: { appId: app.id } })).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await prisma.$transaction((tx) => removeApp(tx, app.id));
    expect((await findApp(prisma, h.id, app.id))!.removedAt).toEqual(first.removedAt);
    expect((await findAppByClientId(prisma, app.clientId))!.removedAt).toEqual(first.removedAt);
  });

  it("sees a name as taken whatever its case, until the app is removed", async () => {
    const h = await newHousehold();
    const other = await newHousehold();
    const app = await register(h, "Hearth");
    expect(await appNameTaken(prisma, h.id, "hEARTH")).toBe(true);
    expect(await appNameTaken(prisma, h.id, "Other")).toBe(false);
    expect(await appNameTaken(prisma, other.id, "Hearth")).toBe(false);
    await prisma.$transaction((tx) => removeApp(tx, app.id));
    expect(await appNameTaken(prisma, h.id, "Hearth")).toBe(false);
  });

  it("compares names literally: a backslash, a percent sign and an underscore are ordinary characters", async () => {
    const h = await newHousehold();
    for (const name of ["a\\b", "aXb", "100%", "ends in \\"]) await register(h, name);
    for (const name of ["a\\b", "A\\B", "AxB", "100%", "Ends in \\"]) expect(await appNameTaken(prisma, h.id, name), name).toBe(true);
    for (const name of ["a_b", "a%", "%", "a\\\\b", "ab", "other \\"]) expect(await appNameTaken(prisma, h.id, name), name).toBe(false);
  });

  it("lists apps not removed, by name, with who registered them and how many people allowed them", async () => {
    const h = await newHousehold();
    const zed = await register(h, "Zed");
    const alpha = await register(h, "Alpha");
    const gone = await register(h, "Gone");
    await allowApp(prisma, { appId: alpha.id, memberId: h.kidId, scopes: alpha.scopes });
    await allowApp(prisma, { appId: alpha.id, memberId: h.parentId, scopes: alpha.scopes });
    await prisma.$transaction((tx) => removeApp(tx, gone.id));
    expect(await listApps(prisma, h.id)).toEqual([
      { ...alpha, registeredBy: "Parent A", people: 2 },
      { ...zed, registeredBy: "Parent A", people: 0 },
    ]);
  });

  it("lists a person's connected apps by name, leaving out removed apps", async () => {
    const h = await newHousehold();
    const b = await register(h, "B app");
    const a = await register(h, "A app");
    await allowApp(prisma, { appId: b.id, memberId: h.kidId, scopes: b.scopes });
    await allowApp(prisma, { appId: a.id, memberId: h.kidId, scopes: a.scopes });
    expect(await listConnectedApps(prisma, h.kidId)).toEqual([
      { id: a.id, name: "A app", scopes: a.scopes, grantedAt: expect.any(Date), lastUsedAt: null },
      { id: b.id, name: "B app", scopes: b.scopes, grantedAt: expect.any(Date), lastUsedAt: null },
    ]);
    expect(await listConnectedApps(prisma, h.parentId)).toEqual([]);
  });

  it("records use at most every 15 minutes", async () => {
    const h = await newHousehold();
    const app = await register(h);
    await allowApp(prisma, { appId: app.id, memberId: h.kidId, scopes: app.scopes });
    const lastUsed = async () => (await findGrant(prisma, app.clientId, h.kidId))!.lastUsedAt;
    const now = new Date("2026-12-18T12:00:00Z");
    const minutes = (n: number) => new Date(now.getTime() + n * 60_000);

    await touchGrant(prisma, (await findGrant(prisma, app.clientId, h.kidId))!, now);
    expect(await lastUsed()).toEqual(now);
    await touchGrant(prisma, (await findGrant(prisma, app.clientId, h.kidId))!, minutes(14));
    expect(await lastUsed()).toEqual(now);
    await touchGrant(prisma, (await findGrant(prisma, app.clientId, h.kidId))!, minutes(15));
    expect(await lastUsed()).toEqual(minutes(15));
  });
});
