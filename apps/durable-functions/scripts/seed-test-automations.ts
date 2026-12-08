import { createPrismaClient, type Prisma } from "@maple/prisma";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { TEST_AUTOMATIONS } from "../test/fixtures.js";
import { arg, databaseUrl } from "./env.js";

/**
 * Upsert the placeholder household and the test automations (enabled, version 1)
 * by their fixed ids. Safe to run repeatedly. Usage: --target local|neon
 */
const prisma = createPrismaClient(databaseUrl());
try {
  await prisma.household.upsert({
    where: { id: PLACEHOLDER_HOUSEHOLD.id },
    create: PLACEHOLDER_HOUSEHOLD,
    update: {},
  });
  for (const member of PLACEHOLDER_MEMBERS) {
    await prisma.member.upsert({ where: { id: member.id }, create: member, update: {} });
  }
  const author = PLACEHOLDER_MEMBERS.find((member) => member.role === "parent");
  if (!author) throw new Error("The placeholder household has no parent");

  let created = 0;
  for (const automation of TEST_AUTOMATIONS) {
    const exists = await prisma.automationDefinition.findUnique({ where: { id: automation.definitionId } });
    if (exists) continue;
    await prisma.automationDefinition.create({
      data: {
        id: automation.definitionId,
        householdId: PLACEHOLDER_HOUSEHOLD.id,
        name: automation.name,
        enabled: true,
        enabledAt: new Date(),
        createdByMemberId: author.id,
        versions: { create: { id: automation.versionId, version: 1, config: automation.config as Prisma.InputJsonValue } },
      },
    });
    created += 1;
  }
  console.log(`Seeded the placeholder household on ${arg("target") ?? "local"}; ${created} test automations created.`);
} finally {
  await prisma.$disconnect();
}
