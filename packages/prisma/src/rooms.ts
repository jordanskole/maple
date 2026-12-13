import type { Prisma, PrismaClient } from "./generated/client.js";
import { serializable } from "./transactions.js";

type Db = PrismaClient | Prisma.TransactionClient;

/** The migration's SQL spells it out too. */
export const FAMILY_ROOM_NAME = "Family";

async function createFamilyRoom(tx: Prisma.TransactionClient, householdId: string): Promise<void> {
  // A household that has any room is left as it is: a person added later presses Join.
  if ((await tx.room.count({ where: { householdId } })) > 0) return;
  const [members, agents] = await Promise.all([
    tx.member.findMany({ where: { householdId, removedAt: null }, select: { id: true } }),
    tx.agent.findMany({ where: { householdId }, select: { id: true } }),
  ]);
  await tx.room.create({
    data: {
      householdId,
      name: FAMILY_ROOM_NAME,
      visibility: "public",
      members: { create: [...members, ...agents].map(({ id }) => ({ principalId: id })) },
    },
  });
}

/**
 * Give a household a public Family room holding every current person and every agent, unless it
 * already has any room. Run it after the first people exist. Given a PrismaClient it runs
 * serializable, so two calls at once make one room; given a transaction, the caller owns the isolation.
 */
export async function ensureFamilyRoom(db: Db, householdId: string): Promise<void> {
  // A transaction client has no $connect (Prisma removes it), so this tells the two apart.
  if ("$connect" in db) return serializable(db, (tx) => createFamilyRoom(tx, householdId));
  return createFamilyRoom(db, householdId);
}

/**
 * Insert or update a private room with a fixed id (fixtures). Run again, it sets the name and adds
 * any missing member; it removes nobody and keeps every read marker. Throws, writing nothing, when
 * a member is not a principal of the household or the id belongs to another household's or a public room.
 * It is not serializable: run it one at a time, never concurrently for one room.
 */
export async function upsertPrivateRoom(
  prisma: PrismaClient,
  room: { id: string; householdId: string; name: string; memberIds: readonly string[] },
): Promise<void> {
  const { id, householdId, name } = room;
  const memberIds = [...new Set(room.memberIds)];
  await prisma.$transaction(async (tx) => {
    const inHousehold = await tx.principal.count({ where: { id: { in: memberIds }, householdId } });
    if (inHousehold !== memberIds.length) throw new Error(`A member of room ${name} is not in household ${householdId}`);

    const existing = await tx.room.findUnique({ where: { id }, select: { householdId: true, visibility: true } });
    if (existing && (existing.householdId !== householdId || existing.visibility !== "private")) {
      throw new Error(`Room ${id} is not a private room of household ${householdId}`);
    }
    await tx.room.upsert({
      where: { id },
      create: { id, householdId, name, visibility: "private" },
      update: { name },
    });
    await tx.roomMember.createMany({ data: memberIds.map((principalId) => ({ roomId: id, principalId })), skipDuplicates: true });
  });
}
