import { randomUUID } from "node:crypto";
import { HOUSE_AGENT_CONFIG } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles } from "./members.js";
import { upsertAgent } from "./principals.js";
import { ensureFamilyRoom, upsertPrivateRoom } from "./rooms.js";

describe.skipIf(!process.env.DATABASE_URL)("rooms (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  async function newHousehold(): Promise<{ id: string; roleId: string }> {
    const household = await prisma.household.create({ data: { name: `Test household ${randomUUID()}` } });
    householdIds.push(household.id);
    await ensureStarterRoles(prisma, household.id);
    const role = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: household.id, name: "parent" } } });
    return { id: household.id, roleId: role.id };
  }

  async function addMember(household: { id: string; roleId: string }, displayName: string): Promise<string> {
    return (await createMember(prisma, { householdId: household.id, displayName, roleIds: [household.roleId] })).id;
  }

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.room.count();
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.room.deleteMany({ where });
    await prisma.agentOwner.deleteMany({ where: { agent: where } });
    await prisma.agentVersion.deleteMany({ where: { agent: where } });
    await prisma.agent.deleteMany({ where });
    await prisma.memberRole.deleteMany({ where: { member: where } });
    await prisma.member.deleteMany({ where });
    await prisma.principal.deleteMany({ where });
    await prisma.role.deleteMany({ where });
    await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
    await prisma.$disconnect();
  });

  it("ensureFamilyRoom joins everyone there now, and running it again changes nothing", async () => {
    const household = await newHousehold();
    const a = await addMember(household, "A");
    const b = await addMember(household, "B");
    const removed = await addMember(household, "Gone");
    await prisma.member.update({ where: { id: removed }, data: { removedAt: new Date() } });
    const agentId = randomUUID();
    await upsertAgent(
      prisma,
      { id: agentId, householdId: household.id, handle: "helper", displayName: "Helper", permissions: [], ownerIds: [a] },
      HOUSE_AGENT_CONFIG,
    );

    await Promise.all([ensureFamilyRoom(prisma, household.id), ensureFamilyRoom(prisma, household.id)]);
    await ensureFamilyRoom(prisma, household.id);

    const rooms = await prisma.room.findMany({ where: { householdId: household.id }, include: { members: true } });
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ name: "Family", visibility: "public" });
    expect(rooms[0]?.members.map((m) => m.principalId).sort()).toEqual([a, b, agentId].sort());
  });

  it("ensureFamilyRoom does nothing in a household that has any room", async () => {
    const household = await newHousehold();
    await addMember(household, "A");
    await prisma.room.create({ data: { householdId: household.id, name: "Garage", visibility: "private" } });

    await ensureFamilyRoom(prisma, household.id);

    const rooms = await prisma.room.findMany({ where: { householdId: household.id }, include: { members: true } });
    expect(rooms.map((r) => r.name)).toEqual(["Garage"]);
    expect(rooms[0]?.members).toEqual([]);
  });

  it("ensureFamilyRoom in a transaction belongs to it: the room is gone when it rolls back", async () => {
    const household = await newHousehold();
    await addMember(household, "A");

    await expect(
      prisma.$transaction(async (tx) => {
        await ensureFamilyRoom(tx, household.id);
        expect(await tx.room.count({ where: { householdId: household.id } })).toBe(1);
        throw new Error("roll back");
      }),
    ).rejects.toThrow("roll back");

    expect(await prisma.room.count({ where: { householdId: household.id } })).toBe(0);
  });

  it("upsertPrivateRoom refuses a member of another household", async () => {
    const mine = await newHousehold();
    const other = await newHousehold();
    const stranger = await addMember(other, "Stranger");
    const id = randomUUID();

    await expect(upsertPrivateRoom(prisma, { id, householdId: mine.id, name: "Secret", memberIds: [stranger] })).rejects.toThrow(
      /household/,
    );
    expect(await prisma.room.count({ where: { id } })).toBe(0);
  });

  it("upsertPrivateRoom run again keeps the name, the members and their read markers", async () => {
    const household = await newHousehold();
    const a = await addMember(household, "A");
    const b = await addMember(household, "B");
    const id = randomUUID();
    await upsertPrivateRoom(prisma, { id, householdId: household.id, name: "Old", memberIds: [a] });
    const readAt = new Date("2026-12-01T10:00:00Z");
    await prisma.roomMember.update({ where: { roomId_principalId: { roomId: id, principalId: a } }, data: { lastReadAt: readAt } });

    await upsertPrivateRoom(prisma, { id, householdId: household.id, name: "New", memberIds: [a, b] });

    const room = await prisma.room.findUniqueOrThrow({ where: { id }, include: { members: true } });
    expect(room).toMatchObject({ name: "New", visibility: "private" });
    expect(room.members.map((m) => m.principalId).sort()).toEqual([a, b].sort());
    expect(room.members.find((m) => m.principalId === a)?.lastReadAt).toEqual(readAt);
  });
});
