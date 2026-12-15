import path from "node:path";
import {
  HOUSE_AGENT,
  HOUSE_AGENT_CONFIG,
  PLACEHOLDER_HOUSEHOLD,
  PLACEHOLDER_MEMBERS,
  PLACEHOLDER_PARENT_AGENTS,
  PLACEHOLDER_PRIVATE_ROOMS,
} from "@maple/schema";
import { config } from "dotenv";
import { createPrismaClient } from "./index.js";
import { ensureStarterRoles } from "./members.js";
import { upsertAgent, upsertMember } from "./principals.js";
import { FAMILY_ROOM_NAME, ensureFamilyRoom, upsertPrivateRoom } from "./rooms.js";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

/** Insert the placeholder household, its members, agents and rooms by their fixture ids. Safe to run repeatedly. */
async function seed(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    await prisma.household.upsert({
      where: { id: PLACEHOLDER_HOUSEHOLD.id },
      create: PLACEHOLDER_HOUSEHOLD,
      update: { name: PLACEHOLDER_HOUSEHOLD.name, timeZone: PLACEHOLDER_HOUSEHOLD.timeZone },
    });
    await ensureStarterRoles(prisma, PLACEHOLDER_HOUSEHOLD.id);
    for (const member of PLACEHOLDER_MEMBERS) await upsertMember(prisma, member);
    await upsertAgent(prisma, HOUSE_AGENT, HOUSE_AGENT_CONFIG);
    for (const { agent, config } of PLACEHOLDER_PARENT_AGENTS) await upsertAgent(prisma, agent, config);
    // After the people and agents, so Family starts with all of them.
    await ensureFamilyRoom(prisma, PLACEHOLDER_HOUSEHOLD.id);
    // A database seeded before the rooms migration already has Family, without the agents: add them, and only them.
    const family = await prisma.room.findFirst({
      where: { householdId: PLACEHOLDER_HOUSEHOLD.id, visibility: "public", name: FAMILY_ROOM_NAME },
      orderBy: { createdAt: "asc" },
    });
    if (family) {
      const agentIds = [HOUSE_AGENT.id, ...PLACEHOLDER_PARENT_AGENTS.map(({ agent }) => agent.id)];
      await prisma.roomMember.createMany({
        data: agentIds.map((principalId) => ({ roomId: family.id, principalId })),
        skipDuplicates: true,
      });
    }
    for (const room of PLACEHOLDER_PRIVATE_ROOMS) await upsertPrivateRoom(prisma, room);
    console.log(
      `Seeded ${PLACEHOLDER_HOUSEHOLD.name} with ${PLACEHOLDER_MEMBERS.length} members, ${PLACEHOLDER_PARENT_AGENTS.length + 1} agents ` +
        `(the house agent @${HOUSE_AGENT.handle} and one for each parent), a Family room and ${PLACEHOLDER_PRIVATE_ROOMS.length} private rooms.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

await seed();
