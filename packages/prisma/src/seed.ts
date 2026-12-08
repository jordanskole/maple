import path from "node:path";
import { PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { config } from "dotenv";
import { createPrismaClient } from "./index.js";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

/** Insert the placeholder household and members by their fixture ids. Safe to run repeatedly. */
async function seed(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    await prisma.household.upsert({
      where: { id: PLACEHOLDER_HOUSEHOLD.id },
      create: PLACEHOLDER_HOUSEHOLD,
      update: { name: PLACEHOLDER_HOUSEHOLD.name },
    });
    for (const member of PLACEHOLDER_MEMBERS) {
      await prisma.member.upsert({
        where: { id: member.id },
        create: member,
        update: { displayName: member.displayName, role: member.role },
      });
    }
    console.log(`Seeded ${PLACEHOLDER_HOUSEHOLD.name} with ${PLACEHOLDER_MEMBERS.length} members.`);
  } finally {
    await prisma.$disconnect();
  }
}

await seed();
