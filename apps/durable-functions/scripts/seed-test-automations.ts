import { createAutomation, createPrismaClient, ensureStarterRoles, upsertMember } from "@maple/prisma";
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
    // Fixture data, like the name in seed.ts: a re-run puts the zone back, including on a household from before calendars.
    update: { timeZone: PLACEHOLDER_HOUSEHOLD.timeZone },
  });
  await ensureStarterRoles(prisma, PLACEHOLDER_HOUSEHOLD.id);
  for (const member of PLACEHOLDER_MEMBERS) await upsertMember(prisma, member);
  const author = PLACEHOLDER_MEMBERS.find((member) => member.starterRole === "parent");
  if (!author) throw new Error("The placeholder household has no parent");

  let created = 0;
  for (const automation of TEST_AUTOMATIONS) {
    const exists = await prisma.automationDefinition.findUnique({ where: { id: automation.definitionId } });
    if (exists) continue;
    await prisma.$transaction(async (tx) => {
      const { id } = await createAutomation(tx, {
        householdId: PLACEHOLDER_HOUSEHOLD.id,
        name: automation.name,
        createdById: author.id,
        config: automation.config,
        roomIds: [],
        ids: { definition: automation.definitionId, version: automation.versionId },
      });
      await tx.automationDefinition.update({ where: { id }, data: { enabled: true, enabledAt: new Date() } });
    });
    created += 1;
  }
  console.log(`Seeded the placeholder household on ${arg("target") ?? "local"}; ${created} test automations created.`);
} finally {
  await prisma.$disconnect();
}
