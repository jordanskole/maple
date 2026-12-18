import { randomUUID } from "node:crypto";
import { createAutomation, createMember, ensureStarterRoles, upsertAgent, type PrismaClient } from "@maple/prisma";
import { HOUSE_AGENT_CONFIG, type RoomVisibility } from "@maple/schema";
import type { Actor } from "./rooms.js";

/** For tests: households of their own in local Postgres, deleted by `cleanUp`. */
export function testHouseholds(prisma: PrismaClient) {
  const ids: string[] = [];
  return {
    async create() {
      const { id: householdId } = await prisma.household.create({ data: { name: `Test household ${randomUUID()}` } });
      ids.push(householdId);
      await ensureStarterRoles(prisma, householdId);

      const person = async (displayName: string, role: "parent" | "kid" = "parent"): Promise<Actor> => {
        const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId, name: role } } });
        const { id } = await createMember(prisma, { householdId, displayName, roleIds: [roleId] });
        return { id, kind: "member", householdId };
      };
      const agent = async (handle: string, owner: Actor): Promise<Actor> => {
        const id = randomUUID();
        await upsertAgent(
          prisma,
          { id, householdId, handle, displayName: `Agent ${handle}`, permissions: [], ownerIds: [owner.id] },
          HOUSE_AGENT_CONFIG,
        );
        return { id, kind: "agent", householdId };
      };
      const automation = async (name: string, author: Actor, roomIds: string[] = []): Promise<Actor> => {
        const config = { trigger: { eventType: "Maple.Test.Triggered" }, actions: [{ order: 0, action: { type: "logNote" } }] };
        const { principalId } = await createAutomation(prisma, { householdId, name, createdById: author.id, config, roomIds });
        return { id: principalId!, kind: "automation", householdId };
      };
      const room = async (name: string, visibility: RoomVisibility, members: Actor[], createdAt = new Date()): Promise<string> => {
        const { id } = await prisma.room.create({
          data: { householdId, name, visibility, createdAt, members: { create: members.map((m) => ({ principalId: m.id })) } },
        });
        return id;
      };
      return { id: householdId, person, agent, automation, room };
    },
    async cleanUp() {
      const where = { householdId: { in: ids } };
      await prisma.room.deleteMany({ where }); // its members go with it
      await prisma.automationVersion.deleteMany({ where: { definition: where } });
      await prisma.automationDefinition.deleteMany({ where });
      await prisma.agentOwner.deleteMany({ where: { agent: where } });
      await prisma.agentVersion.deleteMany({ where: { agent: where } });
      await prisma.agent.deleteMany({ where });
      await prisma.memberRole.deleteMany({ where: { member: where } });
      await prisma.member.deleteMany({ where });
      await prisma.principal.deleteMany({ where });
      await prisma.role.deleteMany({ where });
      await prisma.household.deleteMany({ where: { id: { in: ids } } });
    },
  };
}
