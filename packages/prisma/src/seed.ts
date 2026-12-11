import path from "node:path";
import { HOUSE_AGENT, HOUSE_AGENT_CONFIG, PLACEHOLDER_HOUSEHOLD, PLACEHOLDER_MEMBERS } from "@maple/schema";
import { config } from "dotenv";
import { createPrismaClient } from "./index.js";
import { ensureStarterRoles } from "./members.js";
import { upsertAgent, upsertMember } from "./principals.js";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

/** Insert the placeholder household, its members and the house agent by their fixture ids. Safe to run repeatedly. */
async function seed(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    await prisma.household.upsert({
      where: { id: PLACEHOLDER_HOUSEHOLD.id },
      create: PLACEHOLDER_HOUSEHOLD,
      update: { name: PLACEHOLDER_HOUSEHOLD.name },
    });
    await ensureStarterRoles(prisma, PLACEHOLDER_HOUSEHOLD.id);
    for (const member of PLACEHOLDER_MEMBERS) await upsertMember(prisma, member);
    await upsertAgent(prisma, HOUSE_AGENT, HOUSE_AGENT_CONFIG);
    console.log(
      `Seeded ${PLACEHOLDER_HOUSEHOLD.name} with ${PLACEHOLDER_MEMBERS.length} members and the agent @${HOUSE_AGENT.handle}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

await seed();
