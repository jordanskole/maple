import { PERMISSIONS, STARTER_ROLES } from "@maple/schema";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles, findMember, listMembers, listRoles } from "./members.js";

describe.skipIf(!process.env.DATABASE_URL)("members and roles (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  async function newHousehold(): Promise<string> {
    const household = await prisma.household.create({ data: { name: `Test household ${Date.now()}` } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    return household.id;
  }

  async function roleId(householdId: string, name: string): Promise<string> {
    const role = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId, name } } });
    return role.id;
  }

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.role.count();
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("a member with two roles holds the union of their permissions", async () => {
    const householdId = await newHousehold();
    const extra = await prisma.role.create({
      data: { householdId, name: "helper", permissions: [PERMISSIONS.READ_MEMBER_HOUSEHOLD, PERMISSIONS.CREATE_MESSAGE_SELF] },
    });
    const { id } = await createMember(prisma, {
      householdId,
      displayName: "Two roles",
      roleIds: [await roleId(householdId, "kid"), extra.id],
    });

    const member = await findMember(prisma, id);
    expect(member?.roles.map((r) => r.name).sort()).toEqual(["helper", "kid"]);
    expect([...member!.permissions].sort()).toEqual(
      [PERMISSIONS.CREATE_MESSAGE_SELF, PERMISSIONS.READ_CALENDAR_HOUSEHOLD, PERMISSIONS.READ_MEMBER_HOUSEHOLD].sort(),
    );
  });

  it("createMember refuses a role from another household", async () => {
    const householdId = await newHousehold();
    const otherHouseholdId = await newHousehold();
    const foreignRoleId = await roleId(otherHouseholdId, "parent");

    await expect(createMember(prisma, { householdId, displayName: "Nobody", roleIds: [foreignRoleId] })).rejects.toThrow(
      /another household|not in this household/,
    );
    expect(await prisma.principal.count({ where: { householdId } })).toBe(0);
  });

  it("ensureStarterRoles keeps an edited role as it is", async () => {
    const householdId = await newHousehold();
    await prisma.role.update({
      where: { householdId_name: { householdId, name: "kid" } },
      data: { permissions: [PERMISSIONS.READ_MEMBER_HOUSEHOLD] },
    });
    await prisma.role.delete({ where: { householdId_name: { householdId, name: "parent" } } });

    await ensureStarterRoles(prisma, householdId);

    const roles = await listRoles(prisma, householdId);
    expect(roles.map((r) => r.name)).toEqual(["kid", "parent"]);
    expect(roles.find((r) => r.name === "kid")?.permissions).toEqual([PERMISSIONS.READ_MEMBER_HOUSEHOLD]);
    expect([...roles.find((r) => r.name === "parent")!.permissions].sort()).toEqual([...STARTER_ROLES.parent].sort());
  });

  it("createMember given a transaction joins it: a later throw writes nothing", async () => {
    const householdId = await newHousehold();
    const kid = await roleId(householdId, "kid");
    await expect(
      prisma.$transaction(async (tx) => {
        await createMember(tx, { householdId, displayName: "Rolled back", roleIds: [kid] });
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(await prisma.member.count({ where: { householdId } })).toBe(0);
    expect(await prisma.principal.count({ where: { householdId } })).toBe(0);
  });

  it("createMember given a transaction does not open a nested one", async () => {
    const householdId = await newHousehold();
    const kid = await roleId(householdId, "kid");
    // Overlapping nested transactions are rejected by Prisma; joining the outer one is not.
    const ids = await prisma.$transaction(async (tx) =>
      Promise.all([
        createMember(tx, { householdId, displayName: "One", roleIds: [kid] }),
        createMember(tx, { householdId, displayName: "Two", roleIds: [kid] }),
      ]),
    );
    expect(ids).toHaveLength(2);
    expect(await prisma.member.count({ where: { householdId } })).toBe(2);
  });

  it("listMembers sorts by name and findMember includes removed members", async () => {
    const householdId = await newHousehold();
    const kid = await roleId(householdId, "kid");
    const { id: zed } = await createMember(prisma, { householdId, displayName: "Zed", roleIds: [kid] });
    await createMember(prisma, { householdId, displayName: "Amy", roleIds: [kid] });
    await prisma.member.update({ where: { id: zed }, data: { removedAt: new Date() } });

    expect((await listMembers(prisma, householdId)).map((m) => m.displayName)).toEqual(["Amy", "Zed"]);
    expect((await findMember(prisma, zed))?.removedAt).toBeInstanceOf(Date);
    expect(await findMember(prisma, "01a252f3-0000-7000-8000-000000000000")).toBeNull();
  });

  it("never names the legacy Member.role column in SQL, so the next release can drop it under this one", async () => {
    const householdId = await newHousehold();
    const roleIds = [await roleId(householdId, "kid")];
    const query = vi.spyOn(pg.Client.prototype, "query");
    try {
      const { id } = await createMember(prisma, { householdId, displayName: "Kid", roleIds });
      const found = await findMember(prisma, id);
      await listMembers(prisma, householdId);
      const updated = await prisma.member.update({ where: { id }, data: { displayName: "Renamed" } });
      const upserted = await prisma.member.upsert({ where: { id }, create: { id, householdId, displayName: "x" }, update: {} });
      const nested = await prisma.principal.findUniqueOrThrow({ where: { id }, include: { member: true } });

      for (const row of [found, updated, upserted, nested.member]) expect(row).not.toHaveProperty("role");
      const sql = query.mock.calls.map(([first]) => (typeof first === "string" ? first : (first as { text: string }).text));
      expect(sql.filter((text) => text.includes('"Member"')).length).toBeGreaterThan(5);
      expect(sql.filter((text) => text.includes('"Member"."role"'))).toEqual([]);
    } finally {
      query.mockRestore();
    }
  });
});
