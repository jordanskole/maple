import { createPrismaClient, upsertMember } from "@maple/prisma";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { afterAll, describe } from "vitest";
import { createPrismaInstanceStore } from "./prisma-store.js";
import { instanceStoreContract } from "./store-contract.js";

describe.skipIf(!process.env.DATABASE_URL)("Prisma InstanceStore (local Postgres)", () => {
  const prisma = createPrismaClient();
  const definitionIds: string[] = [];

  afterAll(async () => {
    await prisma.automationInstance.deleteMany({ where: { definitionId: { in: definitionIds } } });
    await prisma.automationVersion.deleteMany({ where: { definitionId: { in: definitionIds } } });
    await prisma.automationDefinition.deleteMany({ where: { id: { in: definitionIds } } });
    await prisma.$disconnect();
  });

  instanceStoreContract(async () => {
    const parent = PLACEHOLDER_MEMBERS.find((member) => member.starterRole === "parent");
    if (!parent) throw new Error("placeholder household has no parent");
    await upsertMember(prisma, parent);
    const definition = await prisma.automationDefinition.create({
      data: {
        householdId: PLACEHOLDER_HOUSEHOLD.id,
        name: "instance store test",
        createdById: parent.id,
        createdByMemberId: parent.id,
        versions: { create: [{ version: 1, config: {} }, { version: 2, config: {} }] },
      },
      include: { versions: true },
    });
    definitionIds.push(definition.id);
    return {
      store: createPrismaInstanceStore(prisma),
      definitionId: definition.id,
      versionId: definition.versions.find((v) => v.version === 1)!.id,
      nextVersionId: definition.versions.find((v) => v.version === 2)!.id,
      householdId: PLACEHOLDER_HOUSEHOLD.id,
    };
  });
});
