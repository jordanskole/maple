import type { FileStore, RoomRef } from "@maple/datasets";
import type { Prisma, PrismaClient } from "@maple/prisma";
import { EventIdSchema, RoomSchema, canReadRoom, timeOfEventId, type PrincipalKind, type Room } from "@maple/schema";
import { ChatRefusal } from "./refusal.js";

export type ChatDeps = { prisma: PrismaClient; store: FileStore };

/** Who is asking: a person, an agent or an automation the caller has already identified. */
export type Actor = { id: string; kind: PrincipalKind; householdId: string };

/** A room the actor may read. `ref` holds the ids of its row, never the caller's text: they become folder names. */
export type ReadableRoom = { room: Room; ref: RoomRef; createdAt: Date; joined: boolean };

const withMembers = {
  members: {
    orderBy: [{ createdAt: "asc" }, { principalId: "asc" }],
    include: {
      principal: {
        select: {
          kind: true,
          member: { select: { displayName: true, removedAt: true } },
          agent: { select: { displayName: true, handle: true } },
          automation: { select: { name: true } },
        },
      },
    },
  },
} as const satisfies Prisma.RoomInclude;

type RoomRow = Prisma.RoomGetPayload<{ include: typeof withMembers }>;

function toRoom(row: RoomRow): Room {
  return {
    id: row.id,
    name: row.name,
    visibility: row.visibility,
    createdAt: row.createdAt.toISOString(),
    members: row.members.map(({ principalId, principal: { kind, member, agent, automation }, createdAt, lastReadAt }) => ({
      principalId,
      kind,
      displayName: member?.displayName ?? agent?.displayName ?? automation?.name ?? "",
      handle: agent?.handle ?? null,
      removed: member != null && member.removedAt !== null,
      joinedAt: createdAt.toISOString(),
      lastReadAt: lastReadAt?.toISOString() ?? null,
    })),
  };
}

/** The one access check: of these rooms, those the actor may read, oldest first. */
export async function readableRooms(prisma: PrismaClient, actor: Actor, where: Prisma.RoomWhereInput = {}): Promise<ReadableRoom[]> {
  const [principal, rows] = await Promise.all([
    // `Actor` doesn't say whether the person was removed. One that doesn't match its row reads nothing.
    prisma.principal.findFirst({
      where: { id: actor.id, kind: actor.kind, householdId: actor.householdId },
      select: { id: true, kind: true, householdId: true, member: { select: { removedAt: true } } },
    }),
    prisma.room.findMany({
      where: { ...where, householdId: actor.householdId },
      include: withMembers,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  if (principal === null) return [];
  const reader = { ...principal, removed: principal.kind === "member" && principal.member?.removedAt !== null };
  return rows.flatMap((row) => {
    const memberIds = row.members.map((m) => m.principalId);
    if (!canReadRoom({ householdId: row.householdId, visibility: row.visibility, memberIds }, reader)) return [];
    return [
      {
        room: toRoom(row),
        ref: { householdId: row.householdId, roomId: row.id },
        createdAt: row.createdAt,
        joined: memberIds.includes(reader.id),
      },
    ];
  });
}

/** One room, if the actor may read it; otherwise "not-found", whether or not it exists. */
export async function readableRoom(prisma: PrismaClient, actor: Actor, roomId: string): Promise<ReadableRoom> {
  // Ids come from URLs, and Postgres throws on one that isn't a UUID.
  if (!RoomSchema.shape.id.safeParse(roomId).success) throw new ChatRefusal("not-found");
  const [room] = await readableRooms(prisma, actor, { id: roomId });
  if (room === undefined) throw new ChatRefusal("not-found");
  return room;
}

/** One room the actor is in. "not-joined" only once they are known to be able to read it. */
export async function joinedRoom(prisma: PrismaClient, actor: Actor, roomId: string): Promise<ReadableRoom> {
  const room = await readableRoom(prisma, actor, roomId);
  if (!room.joined) throw new ChatRefusal("not-joined");
  return room;
}

/** Every room the actor may read, oldest first, so Family leads. */
export async function listRooms(prisma: PrismaClient, actor: Actor): Promise<Room[]> {
  return (await readableRooms(prisma, actor)).map(({ room }) => room);
}

/** Join a public room. Joining again changes nothing. An agent or an automation can't: someone has to put it in a room. */
export async function joinRoom(prisma: PrismaClient, actor: Actor, roomId: string): Promise<void> {
  const { ref, joined } = await readableRoom(prisma, actor, roomId);
  if (actor.kind !== "member") throw new ChatRefusal("not-found");
  // So only a public room gets past here: a private one is readable only to those in it.
  if (joined) return;
  // Two presses of Join at once make one row.
  await prisma.roomMember.createMany({ data: { roomId: ref.roomId, principalId: actor.id }, skipDuplicates: true });
}

/**
 * Move the actor's read marker up to an event, never back and never past now. Returns the
 * marker as it is afterwards, moved or not. The time comes from the id; the event isn't looked up.
 */
export async function markRead(prisma: PrismaClient, actor: Actor, roomId: string, eventId: string): Promise<Date> {
  const { ref } = await joinedRoom(prisma, actor, roomId);
  if (!EventIdSchema.safeParse(eventId).success) throw new ChatRefusal("not-found");
  const at = new Date(Math.min(timeOfEventId(eventId).getTime(), Date.now()));
  const key = { roomId: ref.roomId, principalId: actor.id };
  // One UPDATE with the check in its WHERE, so two devices at once can't move it back.
  await prisma.roomMember.updateMany({
    where: { ...key, OR: [{ lastReadAt: null }, { lastReadAt: { lt: at } }] },
    data: { lastReadAt: at },
  });
  const row = await prisma.roomMember.findUnique({ where: { roomId_principalId: key }, select: { lastReadAt: true } });
  // Taken out of the room since the check above.
  if (!row?.lastReadAt) throw new ChatRefusal("not-joined");
  return row.lastReadAt;
}
