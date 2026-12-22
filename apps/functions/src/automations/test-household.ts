import { randomUUID } from "node:crypto";
import { createMember, ensureStarterRoles, type PrismaClient } from "@maple/prisma";

/**
 * For tests: households of their own in local Postgres, each with a parent and a kid, deleted by `cleanUp`.
 * Each is in Detroit's zone unless `timeZone` says otherwise (null: not chosen yet).
 */
export function testHouseholds(prisma: PrismaClient) {
  const ids: string[] = [];
  return {
    async create({ timeZone = "America/Detroit" }: { timeZone?: string | null } = {}) {
      const { id } = await prisma.household.create({ data: { name: `Test household ${randomUUID()}`, timeZone } });
      ids.push(id);
      await ensureStarterRoles(prisma, id);
      const add = async (name: string) => {
        const role = await prisma.role.findUniqueOrThrow({ where: { householdId_name: { householdId: id, name } } });
        return (await createMember(prisma, { householdId: id, displayName: name, roleIds: [role.id] })).id;
      };
      return { id, parentId: await add("parent"), kidId: await add("kid") };
    },
    async cleanUp() {
      const where = { householdId: { in: ids } };
      await prisma.appointmentVersionMember.deleteMany({ where: { version: { appointment: where } } });
      await prisma.appointmentVersion.deleteMany({ where: { appointment: where } });
      await prisma.appointment.deleteMany({ where });
      await prisma.appGrant.deleteMany({ where: { app: where } });
      await prisma.app.deleteMany({ where });
      await prisma.automationInstance.deleteMany({ where });
      await prisma.automationVersion.deleteMany({ where: { definition: where } });
      await prisma.automationDefinition.deleteMany({ where });
      await prisma.room.deleteMany({ where }); // its members go with it
      await prisma.mailboxConnectAttempt.deleteMany({ where: { member: where } });
      await prisma.mailbox.deleteMany({ where: { member: where } });
      await prisma.memberRole.deleteMany({ where: { member: where } });
      await prisma.member.deleteMany({ where });
      await prisma.principal.deleteMany({ where });
      await prisma.role.deleteMany({ where });
      await prisma.household.deleteMany({ where: { id: { in: ids } } });
    },
  };
}
