import type { AutomationConfig } from "@maple/schema";
import type { Prisma, PrismaClient } from "./generated/client.js";

export type NewAutomation = {
  householdId: string;
  name: string;
  /** The principal saving it. */
  createdById: string;
  /** Already checked with `validateAutomationConfig`. */
  config: AutomationConfig;
  /** The rooms it joins, so it may post there. Whether the creator may put it in them is the caller's to check. */
  roomIds: string[];
  /** For fixtures; otherwise Postgres makes them. */
  ids?: { definition: string; version: string };
};

/** `principalId` is null only on a row from a release before automations had one, so never here. */
export type CreatedAutomation = Prisma.AutomationDefinitionGetPayload<{ include: { versions: true } }> & { principalId: string };

async function insertAutomation(tx: Prisma.TransactionClient, input: NewAutomation): Promise<CreatedAutomation> {
  const { householdId, name, createdById, config, ids } = input;
  const roomIds = [...new Set(input.roomIds)];
  const creator = await tx.principal.findFirst({ where: { id: createdById, householdId }, select: { kind: true } });
  if (creator === null) throw new Error(`Principal ${createdById} is not in household ${householdId}`);
  const inHousehold = await tx.room.count({ where: { id: { in: roomIds }, householdId } });
  if (inHousehold !== roomIds.length) throw new Error(`A room is not in household ${householdId}`);

  const { id: principalId } = await tx.principal.create({
    data: { kind: "automation", householdId, rooms: { create: roomIds.map((roomId) => ({ roomId })) } },
    select: { id: true },
  });
  const created = await tx.automationDefinition.create({
    data: {
      id: ids?.definition,
      householdId,
      name,
      principalId,
      createdById,
      createdByMemberId: creator.kind === "member" ? createdById : null, // legacy column, see schema.prisma
      versions: { create: { id: ids?.version, version: 1, config: config as Prisma.InputJsonObject, createdById } },
    },
    include: { versions: true },
  });
  return { ...created, principalId };
}

/**
 * Create an automation, switched off: its principal, the definition, version 1 and its rooms. Given a
 * PrismaClient it opens its own transaction; given a transaction it joins it. Throws, writing nothing,
 * when the creator or a room is not in the household.
 */
export async function createAutomation(db: PrismaClient | Prisma.TransactionClient, input: NewAutomation): Promise<CreatedAutomation> {
  // A transaction client has no $connect: see createMember.
  if ("$connect" in db) return db.$transaction((tx) => insertAutomation(tx, input));
  return insertAutomation(db, input);
}
