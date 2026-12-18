import { randomUUID } from "node:crypto";
import { HOUSE_AGENT_CONFIG } from "@maple/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAutomation } from "./automations.js";
import { createPrismaClient } from "./index.js";
import { createMember, ensureStarterRoles } from "./members.js";
import { upsertAgent } from "./principals.js";

const config = { trigger: { eventType: "Maple.Test.Triggered" }, actions: [{ order: 0, action: { type: "logNote", text: "hi" } }] };

describe.skipIf(!process.env.DATABASE_URL)("automations (local Postgres)", () => {
  const prisma = createPrismaClient();
  const householdIds: string[] = [];

  async function newHousehold() {
    const { id } = await prisma.household.create({ data: { name: `Test household ${randomUUID()}` } });
    householdIds.push(id);
    await ensureStarterRoles(prisma, id);
    const role = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: id, name: "parent" } } });
    const parent = await createMember(prisma, { householdId: id, displayName: "Parent A", roleIds: [role.id] });
    const room = async (name: string) =>
      (await prisma.room.create({ data: { householdId: id, name, visibility: "private" } })).id;
    return { id, parentId: parent.id, room };
  }

  /** What a refused call must leave as it was. */
  const counts = async (householdId: string) => ({
    principals: await prisma.principal.count({ where: { householdId } }),
    definitions: await prisma.automationDefinition.count({ where: { householdId } }),
  });

  beforeAll(async () => {
    // Fail early when the migration has not been applied.
    await prisma.automationDefinition.findFirst({ select: { principalId: true } });
  });

  afterAll(async () => {
    const where = { householdId: { in: householdIds } };
    await prisma.automationVersion.deleteMany({ where: { definition: where } });
    await prisma.automationDefinition.deleteMany({ where });
    await prisma.room.deleteMany({ where }); // its members go with it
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

  it("createAutomation makes a principal, the definition, version 1 with its author, and joins the rooms", async () => {
    const home = await newHousehold();
    const [family, garage] = [await home.room("Family"), await home.room("Garage")];
    await home.room("Not asked for");
    const created = await createAutomation(prisma, {
      householdId: home.id,
      name: "Morning weather",
      createdById: home.parentId,
      config,
      roomIds: [family, garage, family],
    });

    expect(created).toMatchObject({
      householdId: home.id,
      name: "Morning weather",
      enabled: false,
      createdById: home.parentId,
      createdByMemberId: home.parentId,
      versions: [{ version: 1, config, createdById: home.parentId }],
    });
    const principal = await prisma.principal.findUniqueOrThrow({ where: { id: created.principalId! }, include: { rooms: true } });
    expect(principal).toMatchObject({ kind: "automation", householdId: home.id });
    expect(principal.rooms.map((row) => row.roomId).sort()).toEqual([family, garage].sort());
  });

  it("writes the legacy member column only when a member created it", async () => {
    const home = await newHousehold();
    const agentId = randomUUID();
    await upsertAgent(
      prisma,
      { id: agentId, householdId: home.id, handle: "helper", displayName: "Helper", permissions: [], ownerIds: [home.parentId] },
      HOUSE_AGENT_CONFIG,
    );
    const created = await createAutomation(prisma, { householdId: home.id, name: "x", createdById: agentId, config, roomIds: [] });
    expect(created).toMatchObject({ createdById: agentId, createdByMemberId: null });
  });

  it("refuses a creator or a room of another household, and writes nothing", async () => {
    const [home, next] = [await newHousehold(), await newHousehold()];
    const theirs = await next.room("Theirs");
    const input = { householdId: home.id, name: "x", createdById: home.parentId, config, roomIds: [] };
    const before = await counts(home.id);
    await expect(createAutomation(prisma, { ...input, createdById: next.parentId })).rejects.toThrow("not in household");
    await expect(createAutomation(prisma, { ...input, roomIds: [theirs] })).rejects.toThrow("not in household");
    expect(await counts(home.id)).toEqual(before);
  });

  it("joins the caller's transaction", async () => {
    const home = await newHousehold();
    const before = await counts(home.id);
    const input = { householdId: home.id, name: "x", createdById: home.parentId, config, roomIds: [] };
    await expect(
      prisma.$transaction(async (tx) => {
        await createAutomation(tx, input);
        throw new Error("changed my mind");
      }),
    ).rejects.toThrow("changed my mind");
    expect(await counts(home.id)).toEqual(before);
  });
});
